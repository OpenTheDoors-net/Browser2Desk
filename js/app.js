import { DEFAULTS, SECTIONS, IDENTITY_KEYS, BUILTIN_PRESETS } from './schema.js';
import { slug, defaultIdentifier, validate, buildTextFiles, buildProject, buildInjectJs } from './generator.js';
import { loadImage, drawIcon } from './icons.js';
import { makeZip, readZip } from './zip.js';
import { LICENSE_ITEMS, EXTERNAL_TOOLS } from './licenses.js';
import { TARGETS, loadManifest, isAvailable, prepare, buildTarget, loadRustNotices } from './runtime.js';

// ───────────────────────── utilitaires ─────────────────────────
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtSize = (n) => (n < 1024 ? n + ' o' : n < 1048576 ? (n / 1024).toFixed(1) + ' Ko' : (n / 1048576).toFixed(1) + ' Mo');
let toastT;
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : ''); clearTimeout(toastT); toastT = setTimeout(() => (t.className = ''), 3200); }
function download(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
const pickFile = (accept, multiple, dir) => new Promise((res) => {
  const i = h('input', { type: 'file', accept, multiple, webkitdirectory: dir });
  i.onchange = () => res([...i.files]); i.click();
});
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* quota */ } };

// ───────────────────────── état ─────────────────────────
const S = { ...DEFAULTS, ...lsGet('tp.settings', {}) };
const files = new Map();               // chemin → File
let entry = 'index.html';
let iconSrc = lsGet('tp.icon', null);  // data-URL de l'icône source
let iconImg = null;
let refs = [];                         // champs affichés (pour rafraîchir)
let hooks = [];                        // callbacks après chaque changement
let current = 'source';

const save = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => lsSet('tp.settings', S), 250); }; })();

function set(k, v) {
  const old = S[k];
  S[k] = v;
  if (k === 'name') {   // dérive nom de paquet / identifiant tant qu'ils n'ont pas été édités à la main
    if (S.packageName === slug(old)) S.packageName = slug(v);
    if (S.identifier === defaultIdentifier(old)) S.identifier = defaultIdentifier(v);
  }
  changed();
}
function changed() { save(); refresh(); }
function refresh() {
  for (const r of refs) { r.setter?.(S[r.f.k]); if (r.f.show) r.wrap.hidden = !r.f.show(S); }
  hooks.forEach((f) => f());
  updateStatus();
}
function applySettings(obj, { identity = true } = {}) {
  for (const k of Object.keys(DEFAULTS)) {
    if (!(k in obj)) continue;
    if (!identity && IDENTITY_KEYS.includes(k)) continue;
    if (typeof obj[k] === typeof DEFAULTS[k]) S[k] = obj[k];
  }
  changed();
}

// ───────────────────────── validation ─────────────────────────
const ctx = () => ({ files, entry, hasIcon: !!iconImg });
function issues() { return validate(S, ctx()); }
function updateStatus() {
  const is = issues(), e = is.filter((i) => i.level === 'error').length, w = is.length - e;
  const b = $('#status');
  b.className = 'badge ' + (e ? 'err' : w ? 'warn' : 'ok');
  b.textContent = e ? `${e} erreur${e > 1 ? 's' : ''}` : w ? `Prêt · ${w} avertissement${w > 1 ? 's' : ''}` : '✔ Prêt';
  document.querySelectorAll('#nav a').forEach((a) => {
    a.querySelector('.dot')?.remove();
    const mine = is.filter((i) => i.section === a.dataset.id);
    if (mine.length) a.append(h('span', { class: 'dot' + (mine.some((i) => i.level === 'error') ? '' : ' w') }));
  });
}

// ───────────────────────── formulaire piloté par le schéma ─────────────────────────
function renderField(f) {
  if (f.t === 'h') { const e = h('h4', { class: 'sub' }, f.label); refs.push({ f, wrap: e }); return e; }
  let ctrl, setter;
  const id = 'f_' + f.k;
  if (f.t === 'text' || f.t === 'number') {
    const i = h('input', { id, type: f.t, placeholder: f.ph, min: f.min, max: f.max, spellcheck: false });
    i.oninput = () => { if (f.t === 'number') { const n = parseFloat(i.value); set(f.k, isNaN(n) ? DEFAULTS[f.k] : n); } else set(f.k, i.value); };
    setter = (v) => { if (document.activeElement !== i) i.value = v; };
    ctrl = i;
  } else if (f.t === 'code') {
    const i = h('textarea', { id, rows: f.rows || 5, placeholder: f.ph, spellcheck: false });
    i.oninput = () => set(f.k, i.value);
    setter = (v) => { if (document.activeElement !== i) i.value = v; };
    ctrl = i;
  } else if (f.t === 'select') {
    const i = h('select', { id }, f.opts.map(([v, l]) => h('option', { value: v }, l)));
    i.onchange = () => set(f.k, i.value);
    setter = (v) => (i.value = v);
    ctrl = i;
  } else if (f.t === 'color') {
    const c = h('input', { type: 'color' }), t = h('input', { id, type: 'text', placeholder: f.clearable ? '(transparent)' : '#rrggbb', spellcheck: false });
    c.oninput = () => set(f.k, c.value);
    t.oninput = () => set(f.k, t.value.trim());
    setter = (v) => { if (/^#[0-9a-f]{6}$/i.test(v)) c.value = v; if (document.activeElement !== t) t.value = v; };
    ctrl = h('div', { class: 'colorrow' }, c, t, f.clearable ? h('button', { class: 'btn sm', type: 'button', onclick: () => set(f.k, '') }, '✕') : null);
  } else if (f.t === 'bool') {
    const i = h('input', { id, type: 'checkbox' });
    i.onchange = () => set(f.k, i.checked);
    setter = (v) => (i.checked = !!v);
    const wrap = h('div', { class: 'field' }, h('label', { class: 'switch', for: id }, i, h('span', { class: 'sl' }), f.label), f.hint && h('div', { class: 'hint' }, f.hint));
    refs.push({ f, wrap, setter }); return wrap;
  } else if (f.t === 'cards') {
    const box = h('div', { class: 'cards' });
    const btns = f.opts.map(([v, l, d]) => { const b = h('button', { type: 'button', class: 'opt', onclick: () => set(f.k, v) }, h('b', {}, l), h('span', {}, d)); b.dataset.v = v; box.append(b); return b; });
    setter = (v) => btns.forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    const wrap = h('div', { class: 'field cards-f' }, h('div', { class: 'lbl' }, f.label), box);
    refs.push({ f, wrap, setter }); return wrap;
  }
  const wide = f.t === 'code' || f.k === 'description';
  const wrap = h('div', { class: 'field' + (wide ? ' wide' : '') }, h('label', { for: id }, f.label), ctrl, f.hint && h('div', { class: 'hint' }, f.hint));
  refs.push({ f, wrap, setter });
  return wrap;
}

function renderFields(fields) { return h('div', { class: 'card' }, h('div', { class: 'grid' }, fields.map(renderField))); }

// ───────────────────────── Source ─────────────────────────
const JUNK = /(^|\/)(\.git|__MACOSX)(\/|$)|(^|\/)(\.DS_Store|Thumbs\.db)$/;
async function walkEntry(en, prefix, out) {
  if (en.isFile) out.push({ path: prefix + en.name, file: await new Promise((res, rej) => en.file(res, rej)) });
  else if (en.isDirectory) {
    const rd = en.createReader(); let batch;
    do { batch = await new Promise((res, rej) => rd.readEntries(res, rej)); for (const c of batch) await walkEntry(c, prefix + en.name + '/', out); } while (batch.length);
  }
}
async function ingest(items) {
  try {
    if (items.length === 1 && /\.zip$/i.test(items[0].path)) {
      const ents = await readZip(await items[0].file.arrayBuffer());
      items = ents.map((e) => ({ path: e.path, file: new File([e.data], e.path.split('/').pop()) }));
    }
    for (const { path, file } of items) { const p = path.replace(/^\/+/, ''); if (!JUNK.test(p)) files.set(p, file); }
    normalizeFiles();
    toast(`${files.size} fichier${files.size > 1 ? 's' : ''} chargé${files.size > 1 ? 's' : ''}`);
  } catch (e) { toast(e.message, true); }
  if (current === 'source') show('source'); else refresh();
}
function normalizeFiles() {
  const paths = [...files.keys()];
  if (paths.length && paths.every((p) => p.includes('/') && p.split('/')[0] === paths[0].split('/')[0])) {
    const cut = paths[0].split('/')[0].length + 1;
    const m = new Map(paths.map((p) => [p.slice(cut), files.get(p)]));
    files.clear(); m.forEach((v, k) => files.set(k, v));
  }
  const htmls = [...files.keys()].filter((p) => /\.html?$/i.test(p));
  if (!files.has(entry)) entry = htmls.find((p) => p === 'index.html') || htmls.filter((p) => !p.includes('/'))[0] || htmls[0] || 'index.html';
}

function viewSource(c) {
  const wrap = h('div', { class: 'wrap' });
  if (S.mode === 'online') wrap.append(h('div', { class: 'card' }, h('b', {}, '🛰️ Mode « En ligne (PWA) »'), h('p', { class: 'muted' }, "Aucun fichier n'est nécessaire : seule l'URL (onglet Mode) est utilisée. Vous pouvez tout de même préparer des fichiers pour basculer en mode Auto ou hors ligne.")));
  const drop = h('div', { class: 'drop' }, h('div', { class: 'big' }, '📂'), h('p', {}, h('b', {}, 'Déposez ici votre dossier, vos fichiers ou un .zip')),
    h('div', { class: 'row', style: 'justify-content:center' },
      h('button', { class: 'btn', onclick: async () => ingest((await pickFile('', true, false)).map((f) => ({ path: f.name, file: f }))) }, '＋ Fichiers'),
      h('button', { class: 'btn', onclick: async () => ingest((await pickFile('', true, true)).map((f) => ({ path: f.webkitRelativePath || f.name, file: f }))) }, '＋ Dossier'),
      h('button', { class: 'btn', onclick: async () => ingest((await pickFile('.zip', false, false)).map((f) => ({ path: f.name, file: f }))) }, '＋ Archive .zip')),
    h('p', { class: 'small' }, 'index.html à la racine recommandé. .git, .DS_Store et __MACOSX sont ignorés.'));
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', async (e) => {
    const ens = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
    const out = [];
    if (ens.length) for (const en of ens) await walkEntry(en, '', out);
    else for (const f of e.dataTransfer.files) out.push({ path: f.name, file: f });
    ingest(out);
  });
  wrap.append(drop);
  if (files.size) {
    const total = [...files.values()].reduce((a, f) => a + f.size, 0);
    const htmls = [...files.keys()].filter((p) => /\.html?$/i.test(p));
    const sel = h('select', { onchange: () => { entry = sel.value; changed(); } }, (htmls.length ? htmls : [entry]).map((p) => h('option', { value: p }, p)));
    sel.value = entry;
    const rows = [...files.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 400);
    wrap.append(h('div', { class: 'card', style: 'margin-top:16px' },
      h('div', { class: 'row', style: 'justify-content:space-between' },
        h('h3', {}, `${files.size} fichier${files.size > 1 ? 's' : ''} · ${fmtSize(total)}`),
        h('button', { class: 'btn sm danger', onclick: () => { files.clear(); show('source'); } }, 'Tout retirer')),
      h('div', { class: 'field', style: 'max-width:420px;margin:8px 0 12px' }, h('label', {}, "Point d'entrée (page de démarrage)"), sel),
      h('div', { class: 'scroll' }, h('table', { class: 'files' }, rows.map(([p, f]) => h('tr', {},
        h('td', { class: 'p' }, p), h('td', { class: 'n' }, fmtSize(f.size)),
        h('td', { class: 'n' }, h('button', { class: 'btn sm', title: 'Retirer', onclick: () => { files.delete(p); normalizeFiles(); show('source'); } }, '✕'))))))
      , files.size > 400 ? h('p', { class: 'muted small' }, `… ${files.size - 400} autres fichiers non listés.`) : null));
  }
  c.append(wrap);
}

// ───────────────────────── Icône ─────────────────────────
async function setIcon(src) {
  iconSrc = src;
  try { iconImg = src ? await loadImage(src) : null; } catch (e) { iconSrc = null; iconImg = null; toast(e.message, true); }
  lsSet('tp.icon', iconSrc);
  refresh();
}
function viewIcon(c) {
  const sizes = [128, 64, 32, 16];
  const cans = sizes.map((s) => h('canvas', { width: s, height: s, title: s + ' px' }));
  const draw = () => cans.forEach((cv) => {
    const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(drawIcon(iconImg, cv.width, { padding: S.iconPadding, radius: S.iconRadius, bg: S.iconBg, name: S.name }), 0, 0);
  });
  hooks.push(draw);
  const drop = h('div', { class: 'drop', style: 'margin-bottom:14px' }, h('p', {}, h('b', {}, 'Déposez une image (PNG, SVG, JPG, WebP…)'), ' — idéalement carrée, 1024 px+'),
    h('div', { class: 'row', style: 'justify-content:center' },
      h('button', { class: 'btn', onclick: async () => { const [f] = await pickFile('image/*', false, false); f && readIcon(f); } }, 'Choisir une image'),
      h('button', { class: 'btn danger', onclick: () => setIcon(null) }, 'Retirer (icône générée)')));
  const readIcon = (f) => { const r = new FileReader(); r.onload = () => setIcon(r.result); r.readAsDataURL(f); };
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; f && readIcon(f); });
  c.append(h('div', { class: 'wrap' }, drop, h('div', { class: 'iconprev' }, cans),
    h('p', { class: 'muted small' }, 'Génère 32×32, 128×128, 128×128@2x, icon.png (512), icon.ico (16→256) et icon.icns (jusqu’à 1024).'),
    renderFields(SECTIONS.find((s) => s.id === 'icon').fields)));
  draw();
}

// ───────────────────────── Aperçu du cadre / de l'injection ─────────────────────────
const PREVIEW_STUB = `(function(){var m=false;window.__TF_PREVIEW__=true;window.__TAURI__={window:{getCurrentWindow:function(){return{
  minimize:function(){document.title+=' (réduire)'},toggleMaximize:function(){m=!m;return Promise.resolve()},close:function(){document.title+=' (fermer)'},
  startDragging:function(){window.parent.postMessage({tfDrag:1},'*')},isMaximized:function(){return Promise.resolve(m)},setAlwaysOnTop:function(){}}}}}})();`;

// Script de sélection d'élément (dans l'iframe d'aperçu)
const PICKER = `(function(){var on=false,box=null;
function sel(el){if(el.id&&document.querySelectorAll('#'+CSS.escape(el.id)).length===1)return'#'+CSS.escape(el.id);
 var t=el.tagName.toLowerCase(),cl=[].slice.call(el.classList).filter(function(c){return !/^tf-/.test(c)}).slice(0,2).map(function(c){return'.'+CSS.escape(c)}).join('');
 var s=t+cl; if(cl&&document.querySelectorAll(cl).length===1)return cl; if(document.querySelectorAll(s).length===1)return s;
 var path=[],n=el;while(n&&n.nodeType===1&&n!==document.body){var q=n.tagName.toLowerCase();if(n.id){path.unshift('#'+CSS.escape(n.id));break}
  var c2=[].slice.call(n.classList).slice(0,1).map(function(c){return'.'+CSS.escape(c)}).join('');q+=c2;
  var sib=n.parentNode&&[].filter.call(n.parentNode.children,function(x){return x.tagName===n.tagName});if(sib&&sib.length>1)q+=':nth-of-type('+(sib.indexOf(n)+1)+')';
  path.unshift(q);n=n.parentElement}return path.join(' > ')}
function hl(e){if(!on)return;var r=e.target.getBoundingClientRect();if(!box){box=document.createElement('div');box.style.cssText='position:fixed;pointer-events:none;border:2px solid #ff3d81;background:rgba(255,61,129,.15);z-index:2147483646';document.documentElement.appendChild(box)}
 box.style.left=r.left+'px';box.style.top=r.top+'px';box.style.width=r.width+'px';box.style.height=r.height+'px'}
document.addEventListener('mouseover',hl,true);
document.addEventListener('click',function(e){if(!on)return;e.preventDefault();e.stopPropagation();var t=e.target;if(t.closest&&t.closest('.tf-host,#__tauri_frame__'))return;window.parent.postMessage({tfPick:sel(t)},'*')},true);
window.addEventListener('message',function(e){if(e.data&&e.data.tfPickMode!==undefined){on=!!e.data.tfPickMode;if(!on&&box){box.remove();box=null}document.documentElement.style.cursor=on?'crosshair':''}});})();`;

const DEMO = `<header id="app-header" class="topbar"><span class="logo">◆</span><strong>Mon app</strong><nav><a href="#">Fichier</a><a href="#">Édition</a><a href="#">Aide</a></nav><input class="search-box" placeholder="Rechercher…"></header>
<div id="sidebar" class="sidebar">Navigation</div><main class="content"><h3>Aperçu — page de démonstration</h3><p>Cliquez sur « 🎯 Choisir un élément » puis sur la page pour définir la zone déplaçable ou l’emplacement des boutons.</p></main>`;
const DEMO_CSS = `body{font-family:system-ui;margin:0;background:#f4f5f8;color:#222}.topbar{display:flex;align-items:center;gap:14px;padding:0 14px;height:44px;background:#fff;border-bottom:1px solid #ddd}
.topbar nav{display:flex;gap:10px}.topbar a{color:#555;text-decoration:none}.search-box{margin-left:auto;padding:4px 8px}.sidebar{float:left;width:120px;height:140px;background:#e9ebf2;padding:10px}.content{margin-left:140px;padding:12px}`;

let appBlobs = [];
async function appPreviewHtml() {
  appBlobs.forEach((u) => URL.revokeObjectURL(u)); appBlobs = [];
  if (!files.has(entry)) return null;
  const base = 'http://x/' + entry, urls = new Map();
  const resolve = (ref) => {
    if (/^(https?:|data:|blob:|#|\/\/|mailto:|javascript:)/i.test(ref)) return null;
    try { return decodeURIComponent(new URL(ref, base).pathname.slice(1)); } catch { return null; }
  };
  const blobFor = async (path, from) => {
    if (urls.has(path)) return urls.get(path);
    const f = files.get(path); if (!f) return null;
    let data = f;
    if (/\.css$/i.test(path)) {
      let t = await f.text();
      const parts = [...t.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)];
      for (const m of parts) { const r = resolve(new URL(m[1], 'http://x/' + path).pathname.slice(1)); if (r && files.has(r)) { const u = await blobFor(r); if (u) t = t.split(m[1]).join(u); } }
      data = new Blob([t], { type: 'text/css' });
    }
    const u = URL.createObjectURL(data); appBlobs.push(u); urls.set(path, u); return u;
  };
  let html = await files.get(entry).text();
  const attrs = [...html.matchAll(/\b(src|href|poster)=("([^"]*)"|'([^']*)')/gi)];
  for (const m of attrs) {
    const ref = m[3] ?? m[4], r = resolve(ref);
    if (r && files.has(r) && !/\.html?$/i.test(r)) { const u = await blobFor(r); if (u) html = html.replace(m[0], `${m[1]}="${u}"`); }
  }
  return html;
}

function viewPreview(c, sec) {
  const frame = h('iframe', { class: 'preview', title: 'Aperçu', sandbox: 'allow-scripts' });
  const src = h('select', {}, h('option', { value: 'demo' }, 'Page de démonstration'), h('option', { value: 'app' }, 'Mon application (point d’entrée, approximatif)'));
  const target = h('select', {}, h('option', { value: 'frameDragSelectors' }, '→ zone déplaçable'), h('option', { value: 'frameNoDragSelectors' }, '→ exclusion'), h('option', { value: 'frameSlots' }, '→ emplacement des boutons'));
  const pos = h('select', {}, ['append', 'prepend', 'before', 'after'].map((v) => h('option', { value: v }, v)));
  let picking = false;
  const pickBtn = h('button', { class: 'btn sm', type: 'button', onclick: () => { picking = !picking; pickBtn.classList.toggle('primary', picking); frame.contentWindow?.postMessage({ tfPickMode: picking }, '*'); } }, '🎯 Choisir un élément');
  const pickBox = h('span', { class: 'row' }, pickBtn, target, pos);
  const bar = h('div', { class: 'row small', style: 'margin-bottom:8px' }, h('span', { class: 'muted' }, 'Source :'), src, pickBox);
  let t, seq = 0;
  const upd = () => {
    pickBox.hidden = S.frameType !== 'selectors';
    clearTimeout(t);
    t = setTimeout(async () => {
      const my = ++seq;
      const icon = drawIcon(iconImg, 64, { padding: S.iconPadding, radius: S.iconRadius, bg: S.iconBg, name: S.name }).toDataURL();
      const js = buildInjectJs(S, { icon }).replace(/<\/(script)/gi, '<\\/$1');
      const scripts = `<script>${PREVIEW_STUB}<\/script><script>${js}<\/script><script>${PICKER}<\/script>`;
      let html = src.value === 'app' ? await appPreviewHtml() : null;
      if (my !== seq) return;
      if (html) html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + scripts) : scripts + html;
      else html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(S.windowTitle || S.name)}</title><style>${DEMO_CSS}</style>${scripts}</head><body>${DEMO}</body></html>`;
      frame.srcdoc = html; picking = false; pickBtn.classList.remove('primary');
    }, 250);
  };
  const onMsg = (e) => {
    if (e.source !== frame.contentWindow || !document.body.contains(frame)) return;
    if (e.data?.tfPick) {
      const k = target.value, line = k === 'frameSlots' ? `${e.data.tfPick} | ${pos.value} | min,max,close` : e.data.tfPick;
      const cur = (S[k] || '').trim(); set(k, (cur ? cur + '\n' : '') + line);
      toast('Ajouté : ' + e.data.tfPick);
    } else if (e.data?.tfDrag) toast('↔ Déplacement de la fenêtre (simulé)');
  };
  window.addEventListener('message', onMsg);
  const cleanup = () => window.removeEventListener('message', onMsg);
  c._cleanup = cleanup;
  src.onchange = upd;
  hooks.push(upd); upd();
  c.append(h('div', { class: 'wrap' }, bar, frame, renderFields(sec.fields)));
}

// ───────────────────────── Réglages & presets ─────────────────────────
const exportSettings = (withIcon) => ({ format: 'browser2desk-settings', version: 1, settings: { ...S }, ...(withIcon && iconSrc ? { icon: iconSrc } : {}) });
function viewConfig(c) {
  const presets = () => lsGet('tp.presets', {});
  const list = h('div');
  const nameIn = h('input', { type: 'text', placeholder: 'Nom du preset', style: 'padding:8px 10px;background:var(--panel2);border:1px solid var(--line);border-radius:8px' });
  const inclId = h('input', { type: 'checkbox' }), inclIcon = h('input', { type: 'checkbox' });
  const renderList = () => {
    list.replaceChildren();
    const all = { ...Object.fromEntries(Object.entries(BUILTIN_PRESETS).map(([k, v]) => [k, { settings: v, builtin: true }])), ...presets() };
    for (const [name, p] of Object.entries(all)) {
      list.append(h('div', { class: 'row', style: 'padding:8px 0;border-bottom:1px solid var(--line)' },
        h('div', { style: 'flex:1' }, h('b', {}, name), ' ', h('span', { class: 'badge' }, p.builtin ? 'intégré' : `${Object.keys(p.settings).length} réglages`)),
        h('button', { class: 'btn sm', onclick: () => { applySettings(p.settings, { identity: !!p.withIdentity }); if (p.icon) setIcon(p.icon); toast(`Preset « ${name} » appliqué`); show('config'); } }, 'Appliquer'),
        h('button', { class: 'btn sm', onclick: () => download(new Blob([JSON.stringify({ format: 'browser2desk-preset', name, ...p }, null, 2)], { type: 'application/json' }), slug(name) + '.preset.json') }, 'Exporter'),
        !p.builtin && h('button', { class: 'btn sm danger', onclick: () => { const x = presets(); delete x[name]; lsSet('tp.presets', x); renderList(); } }, 'Supprimer')));
    }
  };
  renderList();
  const saveBtn = h('button', { class: 'btn primary', onclick: () => {
    const name = nameIn.value.trim(); if (!name) return toast('Donnez un nom au preset', true);
    const s = Object.fromEntries(Object.entries(S).filter(([k]) => inclId.checked || !IDENTITY_KEYS.includes(k)));
    const x = presets(); x[name] = { settings: s, withIdentity: inclId.checked, ...(inclIcon.checked && iconSrc ? { icon: iconSrc } : {}) };
    lsSet('tp.presets', x); nameIn.value = ''; renderList(); toast('Preset enregistré');
  } }, 'Enregistrer');
  const importPreset = async () => {
    const [f] = await pickFile('.json', false, false); if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if ((['browser2desk-preset', 'deskify-preset', 'tauri-packager-preset'].includes(j.format))) { const x = presets(); x[j.name || f.name] = { settings: j.settings, withIdentity: j.withIdentity, icon: j.icon }; lsSet('tp.presets', x); renderList(); toast('Preset importé'); }
      else if ((['browser2desk-settings', 'deskify-settings', 'tauri-packager-settings'].includes(j.format))) { applySettings(j.settings); if (j.icon) await setIcon(j.icon); toast('Réglages importés'); show('config'); }
      else throw new Error('Format de fichier non reconnu');
    } catch (e) { toast(e.message, true); }
  };
  c.append(h('div', { class: 'wrap' },
    h('div', { class: 'card' }, h('h3', {}, 'Réglages du projet courant'),
      h('p', { class: 'muted' }, 'Sauvegardés automatiquement dans ce navigateur. Exportez-les pour les versionner ou les partager (les fichiers de l’app ne sont pas inclus).'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => download(new Blob([JSON.stringify(exportSettings(true), null, 2)], { type: 'application/json' }), S.packageName + '.browser2desk.json') }, '⬇ Exporter les réglages (.json)'),
        h('button', { class: 'btn', onclick: importPreset }, '⬆ Importer un .json (réglages ou preset)'),
        h('button', { class: 'btn danger', onclick: () => { if (confirm('Réinitialiser tous les réglages ?')) { applySettings(DEFAULTS); setIcon(null); show('config'); } } }, '↺ Réinitialiser'))),
    h('div', { class: 'card' }, h('h3', {}, 'Presets'),
      h('p', { class: 'muted' }, 'Un preset mémorise vos réglages (cadre, injection, fenêtre, cibles…) pour les réappliquer sur une autre app. Par défaut, l’identité (nom, identifiant, URL, version…) n’est pas incluse.'),
      h('div', { class: 'row', style: 'margin-bottom:10px' }, nameIn,
        h('label', { class: 'small' }, inclId, ' inclure l’identité '), h('label', { class: 'small' }, inclIcon, ' inclure l’icône '), saveBtn), list)));
}

// ───────────────────────── Générer ─────────────────────────
function issueList() {
  const is = issues();
  const box = h('div', { class: 'issues' });
  if (!is.length) box.append(h('div', { class: 'issue ok' }, '✔', 'Aucun problème détecté.'));
  for (const i of is) box.append(h('div', { class: 'issue ' + i.level, onclick: () => show(i.section) }, i.level === 'error' ? '⛔' : '⚠️', h('span', {}, i.msg)));
  return box;
}
async function generate() {
  if (issues().some((i) => i.level === 'error')) { toast('Corrigez les erreurs avant de générer', true); show('generate'); return; }
  toast('Génération…');
  try {
    const entries = await buildProject(S, { files, iconImg, entry });
    const root = S.packageName + '/';
    const blob = await makeZip(entries.map((e) => ({ ...e, path: root + e.path })));
    download(blob, `${S.packageName}-project.zip`);
    toast(`Projet généré (${entries.length} fichiers, ${fmtSize(blob.size)})`);
  } catch (e) { console.error(e); toast('Échec : ' + e.message, true); }
}

// ───────────────────────── Paquets sans compilation (runner précompilé) ─────────────────────────
let manifest = null, manifestLoaded = false;
async function ensureManifest(base) { manifest = await loadManifest(base || lsGet('tp.runtimeBase', 'runtimes/')); manifestLoaded = true; return manifest; }

function viewRuntimeCard() {
  const box = h('div', { class: 'card' });
  const out = h('div', { class: 'small', style: 'margin-top:10px' });
  const baseIn = h('input', { type: 'text', value: lsGet('tp.runtimeBase', 'runtimes/'), style: 'flex:1;min-width:220px;padding:6px 8px;background:var(--panel2);border:1px solid var(--line);border-radius:8px', spellcheck: false });
  const list = h('div', { class: 'grid', style: 'margin:10px 0' });
  const checks = new Map();
  const go = h('button', { class: 'btn primary big' }, '⚡ Construire les paquets sélectionnés');
  const draw = () => {
    list.replaceChildren(); checks.clear();
    for (const t of TARGETS) {
      const ok = isAvailable(manifest, t);
      const c = h('input', { type: 'checkbox', disabled: !ok }); c.checked = ok && lsGet('tp.t.' + t.id, true);
      c.onchange = () => lsSet('tp.t.' + t.id, c.checked); checks.set(t.id, c);
      list.append(h('label', { class: 'switch', style: ok ? '' : 'opacity:.45' }, c, h('span', { class: 'sl' }), t.label + (ok ? '' : ' — indisponible')));
    }
    go.disabled = !manifest;
    head.textContent = manifest ? `Runtimes disponibles (build ${manifest.version || '?'}) — aucun outil à installer, tout est assemblé dans votre navigateur.`
      : 'Aucun runtime précompilé trouvé à cet emplacement. Utilisez le projet ZIP ci-dessous, ou déployez ce site via GitHub Pages (la CI compile les runtimes).';
  };
  const head = h('p', { class: 'muted' });
  const reload = async () => { lsSet('tp.runtimeBase', baseIn.value.trim() || 'runtimes/'); await ensureManifest(baseIn.value.trim() || 'runtimes/'); draw(); };
  go.onclick = async () => {
    if (issues().some((i) => i.level === 'error')) { toast('Corrigez les erreurs avant de générer', true); return; }
    const sel = TARGETS.filter((t) => checks.get(t.id)?.checked);
    if (!sel.length) return toast('Sélectionnez au moins une cible', true);
    go.disabled = true; out.replaceChildren();
    try {
      const ctx = await prepare(S, { files, entry, iconImg, rustNotices: await loadRustNotices(manifest) });
      for (const t of sel) {
        const line = h('div', {}, `⏳ ${t.label}…`); out.append(line);
        const r = await buildTarget(S, t, manifest, ctx, (f) => (line.textContent = `⏳ ${t.label} — téléchargement du runtime ${Math.round(f * 100)} %`));
        download(r.blob, r.name); line.textContent = `✔ ${r.name} (${fmtSize(r.blob.size)})`;
      }
      toast('Paquets générés');
    } catch (e) { console.error(e); out.append(h('div', { style: 'color:var(--err)' }, '⛔ ' + e.message)); }
    go.disabled = !manifest;
  };
  box.append(h('h3', {}, '⚡ Paquets prêts à l’emploi (sans compilation)'), head,
    h('div', { class: 'row small' }, h('span', { class: 'muted' }, 'Source des runtimes :'), baseIn, h('button', { class: 'btn sm', onclick: reload }, 'Recharger')),
    list, go, out,
    h('p', { class: 'muted small' }, 'Le runner précompilé lit vos fichiers et réglages à l’exécution. Non pris en charge dans ce mode : CSP, JSON fusionné, dépendances Cargo, installeurs NSIS/MSI, Flatpak. Applications non signées. Windows : l’icône de l’.exe dans l’explorateur reste générique (celle de la fenêtre est la vôtre).'));
  (manifestLoaded ? Promise.resolve() : ensureManifest()).then(draw); draw();
  return box;
}

function viewGenerate(c) {
  const box = h('div'); const sel = h('select'); const pre = h('pre', { class: 'code' });
  let txt = [];
  const fill = () => {
    box.replaceChildren(issueList());
    txt = buildTextFiles(S, { entry });
    const cur = sel.value;
    sel.replaceChildren(...txt.map((f) => h('option', { value: f.path }, f.path)));
    if (txt.some((f) => f.path === cur)) sel.value = cur;
    pre.textContent = txt.find((f) => f.path === sel.value)?.text ?? '';
  };
  sel.onchange = () => (pre.textContent = txt.find((f) => f.path === sel.value)?.text ?? '');
  hooks.push(fill); fill();
  c.append(h('div', { class: 'wrap' }, box, viewRuntimeCard(),
    h('div', { class: 'card' }, h('h3', {}, 'Projet Tauri complet (compilation locale ou CI)'),
      h('p', { class: 'muted' }, 'Un navigateur ne peut pas compiler du Rust : l’outil produit un projet Tauri v2 complet (config, code Rust, icônes, fichiers web, CI, Flatpak). Compilez-le localement (', h('code', {}, 'npm install && npm run tauri build'), ') ou poussez-le sur GitHub pour que la CI construise Linux, Windows et macOS.'),
      h('button', { class: 'btn primary big', onclick: generate }, '⬇ Générer et télécharger le projet (.zip)')),
    h('div', { class: 'card' }, h('h3', {}, 'Aperçu des fichiers générés'),
      h('div', { class: 'field', style: 'max-width:480px' }, sel), pre,
      h('p', { class: 'muted small' }, `+ icônes (src-tauri/icons/*)${files.size && S.mode !== 'online' ? ` · dist/ (${files.size} fichiers)` : ''}`))));
}

// ───────────────────────── À propos ─────────────────────────
function viewAbout(c) {
  const items = LICENSE_ITEMS.map((it) => h('div', { class: 'card' },
    h('h3', {}, it.name), h('div', { class: 'row small muted' }, h('span', { class: 'badge' }, it.spdx), h('a', { href: it.url, target: '_blank', rel: 'noopener noreferrer' }, it.url)),
    h('p', {}, it.role),
    it.texts.map(([id, text]) => { const d = h('details', {}, h('summary', {}, `Texte complet — ${id}`), h('pre', { class: 'code' }, text)); return d; })));
  c.append(h('div', { class: 'wrap' },
    h('div', { class: 'card' }, h('h3', {}, 'Browser2Desk'),
      h('p', {}, 'Outil 100 % côté client qui transforme une app web (fichiers locaux ou URL) en projet de bureau basé sur ', h('a', { href: 'https://github.com/tauri-apps/tauri', target: '_blank', rel: 'noopener noreferrer' }, 'Tauri'), '.'),
      h('p', { class: 'muted' }, 'Cet outil n’embarque aucun code tiers : le ZIP, les icônes PNG/ICO/ICNS et l’interface sont écrits from scratch avec les API du navigateur. « Tauri » est une marque du Tauri Programme au sein de The Commons Conservancy ; ce projet n’est ni affilié ni approuvé par celui-ci.')),
    h('h2', {}, 'Projets open source référencés par les projets générés'),
    h('p', { class: 'muted' }, 'Ces composants sont téléchargés/compilés par les projets générés. Leurs textes de licence complets figurent ci-dessous et dans THIRD_PARTY_NOTICES.md à l’intérieur de chaque ZIP. Les lignes de copyright sont reprises des dépôts amont : vérifiez-les avant redistribution.'),
    items,
    h('h2', {}, 'Outils et composants externes (non redistribués ici)'),
    h('p', { class: 'muted' }, 'Invoqués ou liés lors de la compilation / à l’exécution ; leurs licences sont consultables aux liens indiqués.'),
    h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('tr', {}, h('th', {}, 'Projet'), h('th', {}, 'Licence'), h('th', {}, 'Texte')),
      EXTERNAL_TOOLS.map(([n, l, u]) => h('tr', {}, h('td', {}, n), h('td', {}, l), h('td', {}, h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, 'lien')))))),
    h('div', { class: 'card' }, h('h3', {}, 'Dépendances Rust du runner précompilé'), h('p', { class: 'muted' }, 'Liste complète des licences (textes inclus) générée par la CI avec cargo-about : '),
      (() => { const a = h('a', { href: 'runtimes/THIRD_PARTY_RUST.txt', target: '_blank', rel: 'noopener noreferrer' }, 'runtimes/THIRD_PARTY_RUST.txt'); return a; })()),
    h('p', { class: 'muted small' }, 'Les dépendances Rust/npm transitives de votre projet généré sont listables avec « cargo about » et « npx license-checker » (voir README généré).')));
}

// ───────────────────────── navigation ─────────────────────────
const CUSTOM = { source: viewSource, config: viewConfig, generate: viewGenerate, about: viewAbout };
function show(id) {
  const sec = SECTIONS.find((s) => s.id === id) || SECTIONS[0];
  current = sec.id; location.hash = '/' + sec.id;
  refs = []; hooks = [];
  const v = $('#view'); v._cleanup?.(); v._cleanup = null; v.replaceChildren();
  $('#secTitle').textContent = sec.ico + ' ' + sec.title; $('#secSub').textContent = sec.sub || '';
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.id === sec.id));
  if (CUSTOM[sec.id]) CUSTOM[sec.id](v);
  else if (sec.id === 'icon') viewIcon(v);
  else if (sec.pre === 'preview') viewPreview(v, sec);
  else v.append(h('div', { class: 'wrap' }, renderFields(sec.fields)));
  refresh(); v.scrollTop = 0;
}

function init() {
  const nav = $('#nav');
  for (const s of SECTIONS) nav.append(h('a', { 'data-id': s.id, href: '#/' + s.id, onclick: (e) => { e.preventDefault(); show(s.id); } }, h('span', {}, s.ico), s.title));
  $('#btnGen').onclick = generate;
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => { if (!e.defaultPrevented) e.preventDefault(); });
  window.addEventListener('hashchange', () => { const id = location.hash.replace('#/', ''); if (id && id !== current) show(id); });
  if (iconSrc) loadImage(iconSrc).then((i) => { iconImg = i; refresh(); }).catch(() => (iconSrc = null));
  show(location.hash.replace('#/', '') || 'source');
}
init();
