// Assemblage « sans compilation » : on patche dans le navigateur un runner Tauri précompilé (voir /runner et la CI).
import { makeTar, makeAr, gzip, concat } from './archive.js';
import { makeZip } from './zip.js';
import { buildInjectJs } from './generator.js';
import { noticesMarkdown } from './licenses.js';
import { buildIconSet } from './icons.js';

export const RUNTIME_API = 1;
const enc = new TextEncoder();

export const TARGETS = [
  { id: 'deb-amd64', label: 'Linux · .deb (x86_64)', rt: 'linux-x86_64', kind: 'deb', arch: 'amd64' },
  { id: 'deb-arm64', label: 'Linux · .deb (ARM64)', rt: 'linux-aarch64', kind: 'deb', arch: 'arm64' },
  { id: 'appimage-x86_64', label: 'Linux · AppImage (x86_64)', rt: 'linux-x86_64', kind: 'appimage', arch: 'x86_64' },
  { id: 'appimage-aarch64', label: 'Linux · AppImage (ARM64)', rt: 'linux-aarch64', kind: 'appimage', arch: 'aarch64' },
  { id: 'win-x64', label: 'Windows · .exe portable (x64)', rt: 'windows-x86_64', kind: 'win', arch: 'x64' },
  { id: 'mac-arm64', label: 'macOS · .app (Apple Silicon)', rt: 'macos-aarch64', kind: 'mac', arch: 'arm64' },
  { id: 'mac-x64', label: 'macOS · .app (Intel)', rt: 'macos-x86_64', kind: 'mac', arch: 'x64' },
];
const keyOf = (t) => (t.kind === 'appimage' ? 'appimage' : 'binary');

export async function loadManifest(base = 'runtimes/') {
  try {
    const url = new URL(base.replace(/\/?$/, '/') + 'manifest.json', location.href);
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) return null;
    const j = await r.json();
    if (j.api !== RUNTIME_API) return null;
    j.url = url.href;
    return j;
  } catch { return null; }
}
export const isAvailable = (m, t) => !!m?.runtimes?.[t.rt]?.[keyOf(t)];

const cache = new Map();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function fetchRuntime(m, t, onProgress) {
  const ent = m.runtimes[t.rt][keyOf(t)];
  const url = new URL(ent.path, m.url).href;
  if (cache.has(url)) return cache.get(url);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Téléchargement du runtime impossible (${r.status}) : ${ent.path}`);
  const total = Number(r.headers.get('content-length')) || ent.size || 0;
  const reader = r.body.getReader(); const parts = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onProgress?.(total ? got / total : 0); }
  const buf = concat(parts);
  if (ent.sha256 && hex(await crypto.subtle.digest('SHA-256', buf)) !== ent.sha256) throw new Error('Empreinte SHA-256 invalide pour ' + ent.path);
  cache.set(url, buf);
  return buf;
}

/** Charge utile .tpk : "TPK1" | u32 manifeste | manifeste JSON | fichiers */
export async function buildTpk(S, { files, entry, iconPng, injectJs }) {
  const items = [];
  if (S.mode !== 'online') for (const [p, f] of files) items.push({ p, data: new Uint8Array(await f.arrayBuffer()) });
  items.push({ p: '__icon.png', data: iconPng });
  const config = {
    title: S.windowTitle || S.name, mode: S.mode, url: S.mode === 'offline' ? '' : S.url, entry: entry || 'index.html',
    probeTimeoutMs: S.probeTimeoutMs, width: S.width, height: S.height, minWidth: S.minWidth, minHeight: S.minHeight,
    resizable: S.resizable, maximized: S.maximized, fullscreen: S.fullscreen, alwaysOnTop: S.alwaysOnTop, center: S.center,
    transparent: S.transparent, decorations: S.frameType === 'native', theme: S.theme, bg: S.useBackgroundColor ? S.backgroundColor : '',
    userAgent: S.userAgent, devtools: S.devtools, zoomHotkeys: S.zoomHotkeys, inject: injectJs,
  };
  const manifest = enc.encode(JSON.stringify({ config, files: items.map((x) => ({ p: x.p, s: x.data.length })) }));
  const head = new Uint8Array(8); head.set(enc.encode('TPK1')); new DataView(head.buffer).setUint32(4, manifest.length, true);
  return concat([head, manifest, ...items.map((x) => x.data)]);
}
const trailer = (n) => { const t = new Uint8Array(16); new DataView(t.buffer).setBigUint64(0, BigInt(n), true); t.set(enc.encode('TPKTRAIL'), 8); return t; };
const withTail = (bin, tpk) => concat([bin, tpk, trailer(tpk.length)]);

const FD_CAT = { Utility: 'Utility', Productivity: 'Office', Business: 'Office', Finance: 'Office', Game: 'Game', DeveloperTool: 'Development', Education: 'Education', Reference: 'Education',
  GraphicsAndDesign: 'Graphics', Photography: 'Graphics', Music: 'AudioVideo', Video: 'AudioVideo', Entertainment: 'AudioVideo', News: 'Network', SocialNetworking: 'Network', Sports: 'Game' };
const xml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const icon = (set, n) => set.files.find((f) => f.path.endsWith('/' + n)).data;

async function buildDeb(S, t, bin, tpk, icons, notices) {
  const pkg = S.packageName, lib = `usr/lib/${pkg}`;
  const dirs = ['', 'usr', 'usr/bin', 'usr/lib', lib, 'usr/share', 'usr/share/applications', 'usr/share/doc', `usr/share/doc/${pkg}`, 'usr/share/icons', 'usr/share/icons/hicolor',
    ...[32, 128, 256, 512].flatMap((n) => [`usr/share/icons/hicolor/${n}x${n}`, `usr/share/icons/hicolor/${n}x${n}/apps`])];
  const desktop = `[Desktop Entry]\nType=Application\nName=${S.name}\nComment=${S.description || S.name}\nExec=${pkg}\nIcon=${pkg}\nTerminal=false\nCategories=${FD_CAT[S.category] || 'Utility'};\nStartupWMClass=${pkg}\n`;
  const files = [
    { path: `${lib}/${pkg}`, data: bin, mode: 0o755 }, { path: `${lib}/payload.tpk`, data: tpk },
    { path: `usr/bin/${pkg}`, link: `../lib/${pkg}/${pkg}`, mode: 0o777 },
    { path: `usr/share/applications/${pkg}.desktop`, data: desktop },
    { path: `usr/share/icons/hicolor/32x32/apps/${pkg}.png`, data: icon(icons, '32x32.png') },
    { path: `usr/share/icons/hicolor/128x128/apps/${pkg}.png`, data: icon(icons, '128x128.png') },
    { path: `usr/share/icons/hicolor/256x256/apps/${pkg}.png`, data: icon(icons, '128x128@2x.png') },
    { path: `usr/share/icons/hicolor/512x512/apps/${pkg}.png`, data: icon(icons, 'icon.png') },
    { path: `usr/share/doc/${pkg}/copyright`, data: `${S.name} — ${S.copyright || ''}\nLicence : ${S.license || 'non précisée'}\n\nComposants tiers (Tauri, WebKitGTK…) : voir THIRD_PARTY_NOTICES.md\n` },
    { path: `usr/share/doc/${pkg}/THIRD_PARTY_NOTICES.md`, data: notices },
  ];
  const size = Math.ceil(files.reduce((a, f) => a + (f.data?.length ?? 0), 0) / 1024);
  const maint = S.author ? (/<.+>/.test(S.author) ? S.author : `${S.author} <noreply@example.com>`) : `${S.name} <noreply@example.com>`;
  const deps = ['libwebkit2gtk-4.1-0', 'libgtk-3-0', ...(S.debDepends || '').split('\n').map((x) => x.trim()).filter(Boolean)];
  const long = (S.description || S.name).split('\n').map((l) => ' ' + (l.trim() || '.')).join('\n');
  const control = `Package: ${pkg}\nVersion: ${S.version}\nArchitecture: ${t.arch}\nMaintainer: ${maint}\nInstalled-Size: ${size}\nDepends: ${deps.join(', ')}\nSection: utils\nPriority: optional\n${S.homepage ? `Homepage: ${S.homepage}\n` : ''}Description: ${S.name}\n${long}\n`;
  const dataGz = await gzip(makeTar([...dirs.map((d) => ({ path: './' + d + (d ? '/' : ''), dir: true })), ...files.map((f) => ({ ...f, path: './' + f.path }))]));
  const ctrlGz = await gzip(makeTar([{ path: './control', data: control }]));
  return new Blob([makeAr([{ name: 'debian-binary', data: '2.0\n' }, { name: 'control.tar.gz', data: ctrlGz }, { name: 'data.tar.gz', data: dataGz }])], { type: 'application/vnd.debian.binary-package' });
}

async function buildMac(S, bin, tpk, icons, notices) {
  const app = `${S.name.replace(/[\/:]/g, '-')}.app/Contents`;
  const plist = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>
<key>CFBundleName</key><string>${xml(S.name)}</string><key>CFBundleDisplayName</key><string>${xml(S.name)}</string>
<key>CFBundleIdentifier</key><string>${xml(S.identifier)}</string><key>CFBundleExecutable</key><string>${xml(S.packageName)}</string>
<key>CFBundleIconFile</key><string>icon</string><key>CFBundleVersion</key><string>${xml(S.version)}</string><key>CFBundleShortVersionString</key><string>${xml(S.version)}</string>
<key>CFBundlePackageType</key><string>APPL</string><key>LSMinimumSystemVersion</key><string>${xml(S.macMinVersion || '10.13')}</string>
<key>NSHighResolutionCapable</key><true/><key>NSHumanReadableCopyright</key><string>${xml(S.copyright)}</string></dict></plist>\n`;
  return makeZip([
    { path: `${app}/MacOS/${S.packageName}`, data: bin, mode: 0o755 }, { path: `${app}/Info.plist`, data: plist },
    { path: `${app}/Resources/icon.icns`, data: icon(icons, 'icon.icns') }, { path: `${app}/Resources/payload.tpk`, data: tpk },
    { path: 'THIRD_PARTY_NOTICES.md', data: notices },
    { path: 'LISEZMOI.txt', data: `Application non signée : au premier lancement, clic droit → Ouvrir, ou « xattr -cr "${S.name}.app" » dans le Terminal.\n` },
  ]);
}

/** Construit un paquet pour une cible. Retourne {name, blob}. */
export async function buildTarget(S, t, m, ctx, onProgress) {
  const bin = await fetchRuntime(m, t, onProgress);
  const { tpk, icons, notices } = ctx;
  const pkg = S.packageName;
  if (t.kind === 'deb') return { name: `${pkg}_${S.version}_${t.arch}.deb`, blob: await buildDeb(S, t, bin, tpk, icons, notices) };
  if (t.kind === 'appimage') return { name: `${pkg}-${S.version}-${t.arch}.AppImage`, blob: new Blob([withTail(bin, tpk)], { type: 'application/octet-stream' }) };
  if (t.kind === 'win') return { name: `${pkg}-${S.version}-windows-x64.zip`, blob: await makeZip([{ path: `${S.name}/${pkg}.exe`, data: withTail(bin, tpk) }, { path: `${S.name}/THIRD_PARTY_NOTICES.md`, data: notices }]) };
  return { name: `${pkg}-${S.version}-macos-${t.arch}.zip`, blob: await buildMac(S, bin, tpk, icons, notices) };
}

/** Prépare ce qui est commun à toutes les cibles. */
export async function prepare(S, { files, entry, iconImg, rustNotices }) {
  const icons = await buildIconSet(iconImg, S);
  const tpk = await buildTpk(S, { files, entry, iconPng: icon(icons, 'icon.png'), injectJs: buildInjectJs(S, { icon: icons.dataUrl }) });
  const notices = noticesMarkdown() + (rustNotices ? '\n\n# Dépendances Rust du runner\n\n' + rustNotices : '');
  return { tpk, icons, notices };
}

export async function loadRustNotices(m) {
  try { const r = await fetch(new URL('THIRD_PARTY_RUST.txt', m.url)); return r.ok ? await r.text() : ''; } catch { return ''; }
}
