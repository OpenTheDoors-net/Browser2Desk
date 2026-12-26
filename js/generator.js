// Génération du projet Tauri v2 à partir des réglages.
import { buildIconSet } from './icons.js';
import { noticesMarkdown } from './licenses.js';

export const slug = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'app';
export const defaultIdentifier = (name) => {
  const t = slug(name).replace(/-/g, '');
  return 'com.example.' + (/^\d/.test(t) ? 'app' + t : t);
};

const lines = (s) => (s || '').split('\n').map((x) => x.trim()).filter(Boolean);
const isRemote = (S) => S.mode !== 'offline';
const hasLocal = (S) => S.mode !== 'online';

/** Chaîne Rust sûre (échappe tout caractère non ASCII). */
export function rustStr(s) {
  let o = '"';
  for (const ch of String(s ?? '')) {
    const c = ch.codePointAt(0);
    if (ch === '\\') o += '\\\\'; else if (ch === '"') o += '\\"';
    else if (ch === '\n') o += '\\n'; else if (ch === '\r') o += '\\r'; else if (ch === '\t') o += '\\t';
    else if (c < 32 || c > 126) o += '\\u{' + c.toString(16) + '}'; else o += ch;
  }
  return o + '"';
}
const toml = (s) => JSON.stringify(String(s ?? ''));
const prune = (o) => { for (const k of Object.keys(o)) if (o[k] === '' || o[k] === undefined) delete o[k]; return o; };

function deepMerge(a, b) {
  if (Array.isArray(b) || typeof b !== 'object' || b === null) return b;
  const o = { ...(a && typeof a === 'object' && !Array.isArray(a) ? a : {}) };
  for (const k of Object.keys(b)) o[k] = deepMerge(o[k], b[k]);
  return o;
}

// ───────────────────────── Validation ─────────────────────────
export function validate(S, ctx) {
  const out = [];
  const E = (section, msg) => out.push({ level: 'error', section, msg });
  const W = (section, msg) => out.push({ level: 'warn', section, msg });
  if (!S.name.trim()) E('app', "Le nom de l'application est vide.");
  if (!/^[a-z][a-z0-9_-]*$/.test(S.packageName)) E('app', 'Nom de paquet invalide (minuscules, chiffres, - et _, doit commencer par une lettre).');
  if (!/^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z][A-Za-z0-9-]*)+$/.test(S.identifier)) E('app', 'Identifiant invalide (format com.exemple.monapp).');
  else if (/\.app$/i.test(S.identifier)) W('app', "L'identifiant ne doit pas se terminer par « .app » (conflit macOS).");
  else if (S.linuxFlatpak && S.identifier.split('.').length < 3) W('app', 'Flatpak exige au moins 3 segments dans l’identifiant.');
  if (!/^\d+\.\d+\.\d+([-+][0-9A-Za-z.+-]+)?$/.test(S.version)) E('app', 'Version invalide (semver, ex. 1.0.0).');
  if (hasLocal(S)) {
    if (!ctx.files.size) E('source', 'Aucun fichier fourni : ajoutez votre app locale (ou passez en mode « En ligne »).');
    else if (!ctx.files.has(ctx.entry)) E('source', `Le point d'entrée « ${ctx.entry} » est introuvable.`);
  }
  if (isRemote(S)) {
    try {
      const u = new URL(S.url);
      if (!/^https?:$/.test(u.protocol)) E('mode', 'L’URL doit commencer par http:// ou https://.');
      else if (u.protocol === 'http:') W('mode', 'URL en http:// non chiffrée.');
    } catch { E('mode', 'URL invalide ou manquante pour ce mode.'); }
    if (S.frameType !== 'native' && !S.allowRemoteIpc) W('mode', 'Cadre personnalisé + pages distantes : sans API fenêtre, les boutons ne fonctionneront pas.');
  }
  if (S.mode === 'online' && ctx.files.size) W('source', 'Mode « En ligne » : les fichiers fournis seront ignorés.');
  if (!(S.linuxDeb || S.linuxAppImage || S.linuxRpm || S.linuxFlatpak || S.winNsis || S.winMsi || S.macApp || S.macDmg)) E('targets', 'Choisissez au moins un format.');
  if ((S.macApp || S.macDmg) && !S.macArm64 && !S.macX64) E('targets', 'macOS : choisissez au moins une architecture.');
  if (S.extraConf.trim()) { try { JSON.parse(S.extraConf); } catch (e) { E('advanced', 'JSON de fusion invalide : ' + e.message); } }
  if (S.transparent) W('window', 'Fenêtre transparente : active macos-private-api (non éligible au Mac App Store).');
  if (S.csp && (S.injectJs || S.frameType !== 'native')) W('advanced', 'Une CSP peut bloquer les scripts injectés (ajoutez \'unsafe-inline\' si besoin).');
  if (!ctx.hasIcon) W('icon', "Aucune icône fournie : une icône générée à partir du nom sera utilisée.");
  if (S.linuxFlatpak && !S.linuxDeb) W('targets', 'Le Flatpak est construit à partir du .deb (généré automatiquement par le script).');
  if (S.frameType === 'selectors') {
    const bad = [...lines(S.frameDragSelectors), ...lines(S.frameNoDragSelectors), ...parseSlots(S.frameSlots).map((x) => x.sel)]
      .filter((x) => { try { document.createDocumentFragment().querySelector(x); return false; } catch { return true; } });
    if (bad.length) E('frame', 'Sélecteur CSS invalide : ' + bad.join(' ; '));
    if (!lines(S.frameDragSelectors).length) W('frame', 'Aucune zone déplaçable définie : la fenêtre ne pourra pas être déplacée (sauf barre de secours).');
    if (!parseSlots(S.frameSlots).length) W('frame', 'Aucun emplacement de boutons défini (réduire / agrandir / fermer).');
  }
  return out;
}

// ───────────────────── Script injecté (cadre + injection) ─────────────────────
/* eslint-disable */
// Cette fonction est sérialisée via toString() : elle doit rester autonome.
export function frameRuntime(C) {
  'use strict';
  var PREVIEW = !!window.__TF_PREVIEW__;
  if (window.top !== window && !PREVIEW) return;
  var doc = document;
  var isLocal = PREVIEW || location.protocol === 'tauri:' || location.hostname === 'tauri.localhost';
  function onReady(fn) { if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', fn, { once: true }); else fn(); }
  function onLoad(fn) { if (doc.readyState === 'complete') fn(); else window.addEventListener('load', fn, { once: true }); }
  function addStyle(css, id) { if (!css) return; var s = doc.createElement('style'); if (id) s.id = id; s.textContent = css; (doc.head || doc.documentElement).appendChild(s); }
  function injectHtml(parent, where, html) {
    if (!html || !parent) return;
    var t = doc.createElement('template'); t.innerHTML = html;
    var frag = t.content;
    [].slice.call(frag.querySelectorAll('script')).forEach(function (old) {
      var n = doc.createElement('script');
      [].forEach.call(old.attributes, function (a) { n.setAttribute(a.name, a.value); });
      n.text = old.textContent; old.parentNode.replaceChild(n, old);
    });
    if (where === 'start') parent.insertBefore(frag, parent.firstChild); else parent.appendChild(frag);
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  if (C.noContextMenu) doc.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  if (C.noSelect) addStyle('html,body{-webkit-user-select:none;user-select:none}input,textarea,[contenteditable]{-webkit-user-select:text;user-select:text}');

  // ── Injection universelle ──
  var scopeOk = C.scope === 'all' || (C.scope === 'local' && isLocal) || (C.scope === 'remote' && !isLocal);
  if (scopeOk && (C.css || C.head || C.bodyStart || C.bodyEnd || C.js)) {
    addStyle(C.css, '__tauri_inject_css__');
    var run = function () {
      injectHtml(doc.head, 'end', C.head);
      injectHtml(doc.body, 'start', C.bodyStart);
      injectHtml(doc.body, 'end', C.bodyEnd);
      if (C.js) { var s = doc.createElement('script'); s.textContent = C.js; (doc.head || doc.documentElement).appendChild(s); s.remove(); }
    };
    if (C.runAt === 'load') onLoad(run); else onReady(run);
  }

  // ── Cadre personnalisé ──
  if (!C.frame) return;
  var F = C.frame;
  var st = F.style, mac = st === 'macos';
  var G = {
    min: '<svg viewBox="0 0 10 10" width="10" height="10"><path d="M1 5h8" stroke="currentColor" fill="none"/></svg>',
    max: '<svg viewBox="0 0 10 10" width="10" height="10"><rect x="1" y="1" width="8" height="8" stroke="currentColor" fill="none"/></svg>',
    res: '<svg viewBox="0 0 10 10" width="10" height="10"><path d="M3 1h6v6M1 3h6v6H1z" stroke="currentColor" fill="none"/></svg>',
    close: '<svg viewBox="0 0 10 10" width="10" height="10"><path d="M1 1l8 8M9 1L1 9" stroke="currentColor" fill="none"/></svg>',
    pin: '<svg viewBox="0 0 10 10" width="10" height="10"><path d="M3 1h4l-.5 3L8 6H2l1.5-2zM5 6v3.5" stroke="currentColor" fill="none"/></svg>'
  };
  function tw() { try { var T = window.__TAURI__; return T && T.window && T.window.getCurrentWindow(); } catch (e) { return null; } }
  function safe(sel) { try { doc.querySelector(sel); return true; } catch (e) { return false; } }
  function btnsHtml(order) {
    return order.map(function (k) { return '<button class="b b-' + k + '" data-a="' + k + '" title="' + k + '" aria-label="' + k + '">' + (k === 'max' ? G.max : G[k]) + '</button>'; }).join('');
  }
  function btnCss(inBar) {
    return [
      '.btns{display:flex;align-items:center;height:100%}',
      '.b{all:unset;display:inline-flex;align-items:center;justify-content:center;color:inherit;cursor:default}',
      inBar ? '' : '.b{min-height:' + F.btnHeight + 'px}',
      st === 'windows' ? (inBar ? '.btns{margin:0 -8px 0 0}' : '') + '.btns .b{width:46px;height:100%}.btns .b:hover,.b-pin:hover{background:' + F.hover + '}.btns .b-close:hover{background:' + F.closeHover + ';color:#fff}' : '',
      st === 'gnome' ? '.b{width:24px;height:24px;min-height:0;border-radius:50%;background:rgba(128,128,128,.2)}.b:hover{background:' + F.hover + '}.b-close:hover{background:' + F.closeHover + ';color:#fff}.btns{gap:8px}' : '',
      st === 'minimal' ? '.b{width:30px;height:100%;opacity:.65}.b:hover{opacity:1;background:' + F.hover + '}.b-close:hover{background:' + F.closeHover + ';color:#fff;opacity:1}' : '',
      mac ? '.btns{gap:8px}.b{width:12px;height:12px;min-height:0;border-radius:50%;color:rgba(0,0,0,.65)}.b svg{width:8px;height:8px;opacity:0}.btns:hover .b svg{opacity:1}.b-close{background:#ff5f57}.b-min{background:#febc2e}.b-max{background:#28c840}.b-pin{width:22px;height:22px;border-radius:5px;background:none;color:inherit}.b-pin svg{opacity:1;width:10px;height:10px}.b-pin:hover{background:' + F.hover + '}' : '',
      st !== 'windows' && !mac ? '.b-pin{border-radius:6px;width:28px;height:24px;min-height:0}' : '',
      '.b.on{color:' + F.accent + '}'
    ].join('\n');
  }
  var roots = [], pinned = false;
  function sync() {
    var w = tw(); if (!w) return;
    w.isMaximized().then(function (m) { roots.forEach(function (r) { var b = r.querySelector('[data-a=max]'); if (b) b.innerHTML = m ? G.res : G.max; }); }).catch(function () { });
  }
  var to; window.addEventListener('resize', function () { clearTimeout(to); to = setTimeout(sync, 120); });
  function wire(root) {
    roots.push(root);
    root.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-a]'); if (!b) return;
      var w = tw(); if (!w) return;
      var a = b.getAttribute('data-a');
      if (a === 'min') w.minimize();
      else if (a === 'max') w.toggleMaximize().then(sync);
      else if (a === 'close') w.close();
      else if (a === 'pin') { pinned = !pinned; w.setAlwaysOnTop(pinned); b.classList.toggle('on', pinned); }
    });
  }
  function doDrag(e) {
    var w = tw(); if (!w) return;
    if (e.detail === 2) { if (F.dblMax) w.toggleMaximize().then(sync); } else w.startDragging();
  }
  var INTERACTIVE = 'button,a,input,select,textarea,label,[contenteditable],[data-nodrag],.tf-host';

  // Mode « sélecteurs » : vos propres éléments deviennent le cadre.
  var DS = '', matched = false;
  function selectorsMode() {
    DS = F.drag.filter(safe).join(',');
    var NO = INTERACTIVE + F.nodrag.filter(safe).map(function (x) { return ',' + x; }).join('');
    if (DS) {
      doc.addEventListener('mousedown', function (e) {
        var t = e.target;
        if (e.button !== 0 || !t.closest || !t.closest(DS) || t.closest(NO)) return;
        doDrag(e);
      }, true);
      addStyle(DS + '{-webkit-user-select:none;user-select:none}', '__tauri_drag_css__');
    }
    var map = new WeakMap(), raf = 0;
    function mk(slot, i) {
      var host = doc.createElement('span'); host.className = 'tf-host'; host.setAttribute('data-tf-slot', i);
      host.style.cssText = 'display:inline-flex;align-self:stretch;align-items:center;flex:none;' + (F.btnColor ? 'color:' + F.btnColor + ';' : '');
      var root = host.attachShadow({ mode: 'open' });
      root.innerHTML = '<style>' + btnCss(false) + '</style><div class="btns' + (mac ? ' mac' : '') + '">' + btnsHtml(slot.btns) + '</div>';
      wire(root); return host;
    }
    function place() {
      var added = false;
      F.slots.forEach(function (slot, i) {
        if (!safe(slot.sel)) return;
        [].forEach.call(doc.querySelectorAll(slot.sel), function (el) {
          var m = map.get(el) || {}, host = m[i];
          if (!host) { host = mk(slot, i); m[i] = host; map.set(el, m); }
          if (host.isConnected) return;
          if (slot.pos === 'prepend') el.insertBefore(host, el.firstChild);
          else if (slot.pos === 'before') el.before(host);
          else if (slot.pos === 'after') el.after(host);
          else el.appendChild(host);
          added = true;
        });
      });
      if (added) sync();
    }
    function schedule() { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; place(); }); }
    place();
    new MutationObserver(schedule).observe(doc.documentElement, { childList: true, subtree: true });
    if (F.fallback) {
      setTimeout(function () {
        matched = !!((DS && doc.querySelector(DS)) || doc.querySelector('.tf-host'));
        if (!matched) buildBar();
      }, 900);
    }
  }

  // Mode « barre » : une barre de titre complète générée.
  function buildBar() {
    if (doc.getElementById('__tauri_frame__')) return;
    var H = F.height;
    var host = doc.createElement('div'); host.id = '__tauri_frame__';
    host.style.cssText = 'all:initial;position:fixed;top:0;left:0;right:0;height:' + H + 'px;z-index:2147483647;display:block;';
    var root = host.attachShadow({ mode: 'open' });
    var side = F.side === 'auto' ? (mac ? 'left' : 'right') : F.side;
    var order = mac ? ['close', 'min', 'max'] : ['min', 'max', 'close'];
    var btns = btnsHtml(order.filter(function (k) { return F.show[k]; }));
    var pin = F.pin ? btnsHtml(['pin']) : '';
    var icon = F.showIcon && F.icon ? '<img class="ico" alt="" src="' + esc(F.icon) + '">' : '';
    var extra = F.extraHtml ? '<div class="extra">' + F.extraHtml + '</div>' : '';
    var btnGroup = '<div class="btns' + (mac ? ' mac' : '') + '">' + btns + '</div>';
    var left = side === 'left' ? btnGroup + icon : icon + extra;
    var right = side === 'left' ? extra + pin : pin + btnGroup;
    var title = F.showTitle ? '<div class="title"></div>' : '';
    var css = [
      ':host{all:initial}*{box-sizing:border-box}',
      '.bar{position:relative;display:flex;align-items:center;height:100%;padding:0 ' + (st === 'gnome' ? 8 : 0) + 'px;background:' + F.bg + ';color:' + F.fg + ';font:' + F.fontSize + 'px/1 ' + F.font + ';' + (F.border ? 'border-bottom:1px solid rgba(128,128,128,.28);' : '') + 'user-select:none;-webkit-user-select:none;cursor:default}',
      '.g{display:flex;align-items:center;height:100%;position:relative;z-index:1;gap:6px;padding:0 8px}.g.r{margin-left:auto}',
      '.ico{width:' + Math.round(H * .5) + 'px;height:' + Math.round(H * .5) + 'px;pointer-events:none}',
      '.title{pointer-events:none;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;' + (F.align === 'center' ? 'position:absolute;left:0;right:0;text-align:center;padding:0 150px;top:50%;transform:translateY(-50%)' : 'flex:1;padding:0 4px') + '}',
      F.align === 'left' ? '.g.l{flex:0 0 auto}.mid{flex:1;min-width:0;display:flex}' : '.mid{display:contents}',
      '.extra{display:flex;align-items:center;gap:6px;height:100%}.extra button,.extra a,.extra input,.extra select{cursor:pointer;font:inherit;color:inherit}',
      btnCss(true), F.css || ''
    ].join('\n');
    root.innerHTML = '<style>' + css + '</style><div class="bar"><div class="g l">' + left + '</div><div class="mid">' + title + '</div><div class="g r">' + right + '</div></div>';
    var bar = root.querySelector('.bar'), tEl = root.querySelector('.title');
    doc.documentElement.appendChild(host);
    doc.documentElement.style.setProperty('--tauri-frame-height', H + 'px');
    if (F.push) addStyle('html{padding-top:' + H + 'px!important;box-sizing:border-box!important}', '__tauri_frame_push__');
    function setTitle() { if (tEl) tEl.textContent = (F.followDoc ? doc.title : '') || F.title || C.appName; }
    setTitle();
    if (F.followDoc && doc.head) new MutationObserver(setTitle).observe(doc.head, { subtree: true, childList: true, characterData: true });
    wire(root); sync();
    bar.addEventListener('mousedown', function (e) {
      if (e.button !== 0 || (e.target.closest && e.target.closest('button,a,input,select,textarea,[data-nodrag]'))) return;
      doDrag(e);
    });
  }
  onReady(F.mode === 'selectors' ? selectorsMode : buildBar);
}
/* eslint-enable */

export function parseSlots(txt) {
  return lines(txt).map((l) => {
    const [sel, pos = 'append', b = 'min,max,close'] = l.split('|').map((x) => x.trim());
    return { sel, pos: ['prepend', 'append', 'before', 'after'].includes(pos) ? pos : 'append',
      btns: b.split(',').map((x) => x.trim()).filter((k) => ['min', 'max', 'close', 'pin'].includes(k)) };
  }).filter((x) => x.sel);
}

export function buildInjectJs(S, { icon = '' } = {}) {
  const custom = S.frameType !== 'native';
  const C = {
    appName: S.windowTitle || S.name,
    noContextMenu: S.disableContextMenu, noSelect: S.disableSelection,
    scope: S.injectScope, runAt: S.injectRunAt,
    css: S.injectCss, head: S.injectHead, bodyStart: S.injectBodyStart, bodyEnd: S.injectBodyEnd, js: S.injectJs,
    frame: custom ? {
      mode: S.frameType === 'selectors' ? 'selectors' : 'bar',
      drag: lines(S.frameDragSelectors), nodrag: lines(S.frameNoDragSelectors), slots: parseSlots(S.frameSlots),
      fallback: S.frameFallbackBar, btnColor: S.frameBtnColor, btnHeight: Number(S.frameBtnHeight) || 32, dblMax: S.frameDblMax,
      style: S.frameStyle, height: Number(S.frameHeight) || 36, bg: S.frameBg, fg: S.frameFg, hover: S.frameHover,
      closeHover: S.frameCloseHover, accent: S.frameAccent, font: S.frameFont, fontSize: Number(S.frameFontSize) || 13,
      align: S.frameTitleAlign, side: S.frameButtonsSide, showIcon: S.frameShowIcon, icon, showTitle: S.frameShowTitle,
      title: S.frameTitleText, followDoc: S.frameTitleFollowsDocument,
      show: { min: S.frameBtnMin, max: S.frameBtnMax, close: S.frameBtnClose }, pin: S.framePin,
      push: S.framePush === 'push', border: S.frameBorder, extraHtml: S.frameExtraHtml, css: S.frameCss,
    } : null,
  };
  const json = JSON.stringify(C).replace(/<\/(script)/gi, '<\\/$1');
  return `// Généré par Tauri Packager — script injecté dans chaque page (cadre personnalisé + injection universelle).\n(${frameRuntime.toString()})(${json});\n`;
}

// ───────────────────────── Fichiers de configuration ─────────────────────────
const WIN_PERMS = ['core:window:allow-minimize', 'core:window:allow-toggle-maximize', 'core:window:allow-maximize',
  'core:window:allow-unmaximize', 'core:window:allow-close', 'core:window:allow-start-dragging',
  'core:window:allow-is-maximized', 'core:window:allow-set-always-on-top', 'core:window:allow-internal-toggle-maximize'];

function bundleTargets(S) {
  return [S.linuxDeb && 'deb', S.linuxAppImage && 'appimage', S.linuxRpm && 'rpm', S.winNsis && 'nsis', S.winMsi && 'msi',
    S.macApp && 'app', S.macDmg && 'dmg'].filter(Boolean);
}

export function buildTauriConf(S) {
  const conf = {
    $schema: 'https://schema.tauri.app/config/2',
    productName: S.name,
    mainBinaryName: S.packageName,
    version: S.version,
    identifier: S.identifier,
    build: { frontendDist: '../dist' },
    app: { withGlobalTauri: true, windows: [], security: { csp: S.csp || null }, ...(S.transparent ? { macOSPrivateApi: true } : {}) },
    bundle: prune({
      active: true, targets: bundleTargets(S),
      icon: ['icons/32x32.png', 'icons/128x128.png', 'icons/128x128@2x.png', 'icons/icon.icns', 'icons/icon.ico'],
      publisher: S.publisher || S.author.replace(/\s*<.*>$/, ''), copyright: S.copyright, category: S.category,
      shortDescription: S.description || S.name, longDescription: S.description || S.name, license: S.license,
      linux: { deb: prune({ depends: lines(S.debDepends).length ? lines(S.debDepends) : undefined }) },
      macOS: prune({ minimumSystemVersion: S.macMinVersion }),
      windows: { webviewInstallMode: { type: S.winWebview }, nsis: { installMode: S.nsisMode } },
    }),
  };
  if (!conf.bundle.linux.deb.depends) delete conf.bundle.linux;
  let out = conf;
  if (S.extraConf.trim()) { try { out = deepMerge(conf, JSON.parse(S.extraConf)); } catch { /* signalé par validate */ } }
  return JSON.stringify(out, null, 2) + '\n';
}

export function buildCargoToml(S) {
  const feats = [];
  if (S.devtools) feats.push('devtools');
  if (S.transparent) feats.push('macos-private-api');
  const author = S.author ? `authors = [${toml(S.author)}]\n` : '';
  return `[package]
name = ${toml(S.packageName)}
version = ${toml(S.version)}
description = ${toml(S.description || S.name)}
${author}license = ${toml(S.license || 'UNLICENSED')}
${S.homepage ? `homepage = ${toml(S.homepage)}\n` : ''}edition = "2021"

[build-dependencies]
tauri-build = { version = "2" }

[dependencies]
tauri = { version = "2", features = [${feats.map(toml).join(', ')}] }
${S.extraCargoDeps.trim() ? S.extraCargoDeps.trim() + '\n' : ''}${S.optimizeSize ? `
[profile.release]
panic = "abort"
codegen-units = 1
lto = true
opt-level = "s"
strip = true
` : ''}`;
}

export function buildMainRs(S, entry = 'index.html') {
  const local = hasLocal(S);
  const hex = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); const n = m ? parseInt(m[1], 16) : 0xffffff; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const [r, g, b] = hex(S.backgroundColor);
  const custom = S.frameType !== 'native';
  const L = [];
  L.push(`// Généré par Tauri Packager — modifiable librement.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::TcpStream;
use std::time::Duration;
use tauri::{WebviewUrl, WebviewWindowBuilder};

/// "offline" | "auto" | "online"
const MODE: &str = ${rustStr(S.mode)};
const REMOTE_URL: &str = ${rustStr(isRemote(S) ? S.url : '')};
const ENTRY: &str = ${rustStr(local ? entry : 'index.html')};
const PROBE_TIMEOUT_MS: u64 = ${Math.max(200, Number(S.probeTimeoutMs) || 2500)};

fn remote_url() -> Option<tauri::Url> {
    tauri::Url::parse(REMOTE_URL).ok()
}

/// Teste si le serveur distant est joignable (connexion TCP rapide, sans dépendance).
fn is_online() -> bool {
    let Some(url) = remote_url() else { return false };
    let Ok(addrs) = url.socket_addrs(|| None) else { return false };
    addrs
        .iter()
        .any(|a| TcpStream::connect_timeout(a, Duration::from_millis(PROBE_TIMEOUT_MS)).is_ok())
}

fn start_url() -> WebviewUrl {
    let local = || WebviewUrl::App(ENTRY.into());
    let remote = || match remote_url() {
        Some(u) => WebviewUrl::External(u),
        None => local(),
    };
    match MODE {
        "online" => remote(),
        "auto" => {
            if is_online() { remote() } else { local() }
        }
        _ => local(),
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let mut win = WebviewWindowBuilder::new(app, "main", start_url())
                .title(${rustStr(S.windowTitle || S.name)})
                .inner_size(${Number(S.width) || 1100}.0, ${Number(S.height) || 720}.0)
                .resizable(${!!S.resizable})
                .maximized(${!!S.maximized})
                .fullscreen(${!!S.fullscreen})
                .always_on_top(${!!S.alwaysOnTop})
                .decorations(${!custom})
                .transparent(${!!S.transparent})
                .devtools(${!!S.devtools})
                .zoom_hotkeys_enabled(${!!S.zoomHotkeys})
                .initialization_script(include_str!("../inject/inject.js"));`);
  if (S.minWidth > 0 || S.minHeight > 0) L.push(`            win = win.min_inner_size(${Number(S.minWidth) || 0}.0, ${Number(S.minHeight) || 0}.0);`);
  if (S.center) L.push('            win = win.center();');
  if (S.theme !== 'system') L.push(`            win = win.theme(Some(tauri::Theme::${S.theme === 'dark' ? 'Dark' : 'Light'}));`);
  if (S.useBackgroundColor) L.push(`            win = win.background_color(tauri::window::Color(${r}, ${g}, ${b}, 255));`);
  if (S.userAgent) L.push(`            win = win.user_agent(${rustStr(S.userAgent)});`);
  L.push(`            win.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erreur au lancement de l'application Tauri");
}
`);
  return L.join('\n');
}

export function remoteOrigins(S) {
  const custom = lines(S.remoteUrlPatterns);
  if (custom.length) return custom;
  try { return [new URL(S.url).origin + '/*']; } catch { return []; }
}

export function buildCapabilities(S) {
  const needIpc = S.frameType !== 'native';
  const files = [{
    path: 'src-tauri/capabilities/default.json',
    text: JSON.stringify({
      $schema: '../gen/schemas/desktop-schema.json', identifier: 'default', description: 'Permissions des pages locales',
      windows: ['main'], permissions: ['core:default', ...(needIpc ? WIN_PERMS : [])],
    }, null, 2) + '\n',
  }];
  if (isRemote(S) && S.allowRemoteIpc && needIpc && remoteOrigins(S).length) {
    files.push({
      path: 'src-tauri/capabilities/remote.json',
      text: JSON.stringify({
        $schema: '../gen/schemas/desktop-schema.json', identifier: 'remote', description: 'Permissions de fenêtre pour les pages distantes',
        windows: ['main'], remote: { urls: remoteOrigins(S) }, permissions: WIN_PERMS,
      }, null, 2) + '\n',
    });
  }
  return files;
}

// ───────────────────────── CI / Flatpak / scripts ─────────────────────────
export function buildWorkflow(S) {
  const X = (e) => '${{ ' + e + ' }}';
  const inc = [];
  const lin = [S.linuxDeb && 'deb', S.linuxAppImage && 'appimage', S.linuxRpm && 'rpm'].filter(Boolean);
  if (lin.length) inc.push(['Linux', 'ubuntu-22.04', '--bundles ' + lin.join(','), '']);
  const win = [S.winNsis && 'nsis', S.winMsi && 'msi'].filter(Boolean);
  if (win.length) inc.push(['Windows', 'windows-latest', '--bundles ' + win.join(','), '']);
  const mac = [S.macApp && 'app', S.macDmg && 'dmg'].filter(Boolean);
  if (mac.length && S.macArm64) inc.push(['macOS (Apple Silicon)', 'macos-latest', '--target aarch64-apple-darwin --bundles ' + mac.join(','), 'aarch64-apple-darwin']);
  if (mac.length && S.macX64) inc.push(['macOS (Intel)', 'macos-latest', '--target x86_64-apple-darwin --bundles ' + mac.join(','), 'x86_64-apple-darwin']);
  const L = [
    `name: ${JSON.stringify('Build ' + S.name)}`, 'on:', '  workflow_dispatch:', '  push:', '    tags:', "      - 'v*'", '',
    'permissions:', '  contents: write', '', 'jobs:',
  ];
  if (inc.length) {
    L.push('  build:', `    name: ${X('matrix.name')}`, '    strategy:', '      fail-fast: false', '      matrix:', '        include:');
    for (const [n, os, args, t] of inc) L.push(`          - name: ${JSON.stringify(n)}`, `            os: ${os}`, `            args: ${JSON.stringify(args)}`, `            rust_targets: ${JSON.stringify(t)}`);
    L.push(`    runs-on: ${X('matrix.os')}`, '    steps:',
      '      - uses: actions/checkout@v4', '      - uses: actions/setup-node@v4', '        with:', '          node-version: lts/*',
      '      - uses: dtolnay/rust-toolchain@stable', '        with:', `          targets: ${X('matrix.rust_targets')}`,
      '      - name: Dépendances Linux', "        if: startsWith(matrix.os, 'ubuntu')", '        run: |', '          sudo apt-get update',
      '          sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf',
      '      - run: npm install', '      - uses: tauri-apps/tauri-action@v0', '        env:', `          GITHUB_TOKEN: ${X('secrets.GITHUB_TOKEN')}`,
      '        with:', `          tagName: ${X("github.ref_type == 'tag' && github.ref_name || ''")}`,
      `          releaseName: ${JSON.stringify(S.name + ' ' + X('github.ref_name'))}`, '          releaseDraft: true',
      '          uploadWorkflowArtifacts: true', `          args: ${X('matrix.args')}`);
  }
  if (S.linuxFlatpak) {
    L.push('', '  flatpak:', '    name: Flatpak (expérimental)', '    runs-on: ubuntu-22.04', '    steps:',
      '      - uses: actions/checkout@v4', '      - uses: actions/setup-node@v4', '        with:', '          node-version: lts/*',
      '      - uses: dtolnay/rust-toolchain@stable', '      - name: Dépendances', '        run: |', '          sudo apt-get update',
      '          sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf flatpak flatpak-builder',
      '      - run: npm install', '      - run: bash scripts/build-flatpak.sh', '      - uses: actions/upload-artifact@v4', '        with:',
      `          name: ${S.packageName}-flatpak`, '          path: flatpak/*.flatpak');
  }
  return L.join('\n') + '\n';
}

export function buildFlatpakManifest(S) {
  const id = S.identifier, pkg = S.packageName;
  return `# Manifeste Flatpak (expérimental) : reconditionne le .deb produit par Tauri.
app-id: ${id}
runtime: org.gnome.Platform
runtime-version: '${S.flatpakRuntime}'
sdk: org.gnome.Sdk
command: ${pkg}
finish-args:
  - --share=ipc
  - --socket=wayland
  - --socket=fallback-x11
  - --socket=pulseaudio
  - --device=dri
${isRemote(S) ? '  - --share=network\n' : ''}modules:
  - name: ${pkg}
    buildsystem: simple
    build-commands:
      - ar x app.deb
      - tar -xf data.tar.* 
      - install -Dm755 usr/bin/${pkg} /app/bin/${pkg}
      - install -Dm644 usr/share/applications/*.desktop /app/share/applications/${id}.desktop
      - sed -i 's/^Icon=.*/Icon=${id}/; s/^Exec=.*/Exec=${pkg}/' /app/share/applications/${id}.desktop
      - |
        for f in usr/share/icons/hicolor/*/apps/*.png; do
          d="$(basename "$(dirname "$(dirname "$f")")")"
          install -Dm644 "$f" "/app/share/icons/hicolor/$d/apps/${id}.png"
        done
    sources:
      - type: file
        path: app.deb
`;
}

const buildFlatpakScript = (S) => `#!/usr/bin/env bash
# Construit un bundle Flatpak à partir du .deb Tauri (expérimental).
set -euo pipefail
cd "$(dirname "$0")/.."
npx tauri build --bundles deb
DEB="$(ls src-tauri/target/release/bundle/deb/*.deb | head -n1)"
cp "$DEB" flatpak/app.deb
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user -y flathub org.gnome.Platform//${S.flatpakRuntime} org.gnome.Sdk//${S.flatpakRuntime}
cd flatpak
flatpak-builder --user --force-clean --repo=repo build ${S.identifier}.yml
flatpak build-bundle repo ${S.packageName}.flatpak ${S.identifier}
echo "OK → flatpak/${S.packageName}.flatpak"
`;

function buildReadme(S) {
  const targets = bundleTargets(S).concat(S.linuxFlatpak ? ['flatpak'] : []);
  return `# ${S.name}

Projet [Tauri](https://tauri.app) généré par **Tauri Packager**.

- Mode : **${{ offline: '100 % hors ligne', auto: 'Auto (en ligne si connecté, sinon local)', online: 'En ligne (PWA)' }[S.mode]}**${isRemote(S) ? ` — ${S.url}` : ''}
- Cadre de fenêtre : **${S.frameType === 'native' ? 'natif' : S.frameType === 'selectors' ? 'vos éléments (sélecteurs CSS)' : 'barre personnalisée (DOM)'}**
- Formats : ${targets.join(', ')}
- Identifiant : \`${S.identifier}\` · paquet : \`${S.packageName}\` · version : \`${S.version}\`

## Compiler en local

Prérequis : [Rust](https://rustup.rs), Node.js et les [dépendances système Tauri](https://tauri.app/start/prerequisites/).

\`\`\`bash
npm install
npm run tauri build      # bundles dans src-tauri/target/release/bundle/
npm run tauri dev        # lancement de développement
\`\`\`

Un build ne produit que les formats de **l'OS courant** (deb/AppImage/rpm sous Linux, nsis/msi sous Windows, app/dmg sous macOS).
${S.includeCI ? `
## Compiler les trois OS (GitHub Actions)

Poussez ce dossier sur GitHub : \`.github/workflows/build.yml\` compile Linux, Windows et macOS (déclenchement manuel ou tag \`v*\`).
Les bundles sont disponibles en artefacts et, sur un tag, dans une release brouillon.
` : ''}${S.linuxFlatpak ? `
## Flatpak (expérimental)

\`bash scripts/build-flatpak.sh\` compile le .deb puis le reconditionne via \`flatpak/${S.identifier}.yml\` (runtime GNOME ${S.flatpakRuntime}).
` : ''}
## Personnalisation

- \`src-tauri/tauri.conf.json\` — configuration Tauri (bundles, identifiants…)
- \`src-tauri/src/main.rs\` — création de la fenêtre${isRemote(S) ? ', logique en ligne / hors ligne' : ''}
- \`src-tauri/inject/inject.js\` — cadre personnalisé et injection HTML/CSS/JS universelle
- \`src-tauri/capabilities/\` — permissions
${hasLocal(S) ? '- `dist/` — vos fichiers web embarqués\n' : ''}
## Licences

Voir \`THIRD_PARTY_NOTICES.md\` (Tauri : Apache-2.0 OR MIT, etc.). Pour la liste exhaustive des dépendances transitives :
\`cargo install cargo-about && cargo about\` (dans \`src-tauri/\`) et \`npx license-checker\`.
`;
}

/** Fichiers texte du projet (synchrone, utilisé aussi pour l'aperçu). */
export function buildTextFiles(S, { icon = '', entry = 'index.html' } = {}) {
  const f = [
    { path: 'README.md', text: buildReadme(S) },
    { path: 'THIRD_PARTY_NOTICES.md', text: noticesMarkdown() },
    { path: 'package.json', text: JSON.stringify({ name: S.packageName, version: S.version, private: true, description: S.description || undefined,
        scripts: { tauri: 'tauri', dev: 'tauri dev', build: 'tauri build' }, devDependencies: { '@tauri-apps/cli': '^2' } }, null, 2) + '\n' },
    { path: '.gitignore', text: 'node_modules\nsrc-tauri/target\nsrc-tauri/gen\nflatpak/build\nflatpak/repo\nflatpak/.flatpak-builder\nflatpak/app.deb\n' },
    { path: 'src-tauri/tauri.conf.json', text: buildTauriConf(S) },
    { path: 'src-tauri/Cargo.toml', text: buildCargoToml(S) },
    { path: 'src-tauri/build.rs', text: 'fn main() {\n    tauri_build::build()\n}\n' },
    { path: 'src-tauri/src/main.rs', text: buildMainRs(S, entry) },
    { path: 'src-tauri/inject/inject.js', text: buildInjectJs(S, { icon }) },
    ...buildCapabilities(S),
  ];
  if (S.includeCI) f.push({ path: '.github/workflows/build.yml', text: buildWorkflow(S) });
  if (S.linuxFlatpak) {
    f.push({ path: `flatpak/${S.identifier}.yml`, text: buildFlatpakManifest(S) });
    f.push({ path: 'scripts/build-flatpak.sh', text: buildFlatpakScript(S), mode: 0o755 });
  }
  if (S.includeScripts) {
    f.push({ path: 'scripts/build.sh', text: '#!/usr/bin/env bash\nset -euo pipefail\ncd "$(dirname "$0")/.."\nnpm install\nnpm run tauri build\n', mode: 0o755 });
    f.push({ path: 'scripts/build.ps1', text: 'Set-Location (Join-Path $PSScriptRoot "..")\nnpm install\nnpm run tauri build\n' });
  }
  return f;
}

const PLACEHOLDER = '<!doctype html><meta charset="utf-8"><title>Chargement…</title><body style="font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0"><p>Chargement de l’application…</p>';

/** Projet complet : texte + icônes + fichiers web (asynchrone). */
export async function buildProject(S, { files, iconImg, entry }) {
  const icons = await buildIconSet(iconImg, S);
  const out = buildTextFiles(S, { icon: icons.dataUrl, entry }).map((f) => ({ path: f.path, data: f.text, mode: f.mode }));
  out.push(...icons.files);
  if (hasLocal(S)) {
    for (const [p, file] of files) out.push({ path: 'dist/' + p, data: new Uint8Array(await file.arrayBuffer()) });
  } else out.push({ path: 'dist/index.html', data: PLACEHOLDER });
  return out;
}
