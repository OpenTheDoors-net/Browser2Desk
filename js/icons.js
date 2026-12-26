// Génération des icônes (PNG / ICO / ICNS) avec canvas — aucune dépendance.

export function loadImage(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error("Impossible de lire l'image"));
    i.src = src;
  });
}

function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }
const initials = (n) => (n.match(/[\p{L}\p{N}]+/gu) || ['?']).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

/** Dessine l'icône (image fournie ou pastille générée à partir du nom). */
export function drawIcon(img, size, o = {}) {
  const { padding = 0, radius = 0, bg = '', name = 'App' } = o;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  if (radius > 0) { g.beginPath(); g.roundRect(0, 0, size, size, size * Math.min(radius, 50) / 100); g.clip(); }
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, size, size); }
  if (img) {
    const iw = img.naturalWidth || img.width || 512, ih = img.naturalHeight || img.height || 512;
    const box = size * (1 - 2 * padding / 100);
    const sc = Math.min(box / iw, box / ih);
    g.drawImage(img, (size - iw * sc) / 2, (size - ih * sc) / 2, iw * sc, ih * sc);
  } else {
    const hue = hash(name) % 360;
    const grad = g.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, `hsl(${hue} 75% 55%)`);
    grad.addColorStop(1, `hsl(${(hue + 50) % 360} 75% 40%)`);
    g.fillStyle = grad;
    if (radius <= 0) { g.beginPath(); g.roundRect(0, 0, size, size, size * 0.22); g.fill(); } else g.fillRect(0, 0, size, size);
    g.fillStyle = '#fff';
    g.font = `700 ${size * 0.42}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(initials(name), size / 2, size * 0.54);
  }
  return c;
}

const toPng = (canvas) => new Promise((res, rej) =>
  canvas.toBlob(async (b) => (b ? res(new Uint8Array(await b.arrayBuffer())) : rej(new Error('Export PNG impossible'))), 'image/png'));

export function makeIco(entries) {
  const n = entries.length, head = 6 + 16 * n;
  const total = head + entries.reduce((a, e) => a + e.data.length, 0);
  const buf = new Uint8Array(total), dv = new DataView(buf.buffer);
  dv.setUint16(2, 1, true); dv.setUint16(4, n, true);
  let off = head;
  entries.forEach((e, i) => {
    const o = 6 + 16 * i;
    buf[o] = buf[o + 1] = e.size >= 256 ? 0 : e.size;
    dv.setUint16(o + 4, 1, true); dv.setUint16(o + 6, 32, true);
    dv.setUint32(o + 8, e.data.length, true); dv.setUint32(o + 12, off, true);
    buf.set(e.data, off); off += e.data.length;
  });
  return buf;
}

export function makeIcns(entries /* [{type, data}] */) {
  const total = 8 + entries.reduce((a, e) => a + 8 + e.data.length, 0);
  const buf = new Uint8Array(total), dv = new DataView(buf.buffer);
  buf.set([0x69, 0x63, 0x6e, 0x73]); dv.setUint32(4, total);
  let off = 8;
  for (const e of entries) {
    for (let i = 0; i < 4; i++) buf[off + i] = e.type.charCodeAt(i);
    dv.setUint32(off + 4, 8 + e.data.length);
    buf.set(e.data, off + 8); off += 8 + e.data.length;
  }
  return buf;
}

/** Retourne les fichiers d'icônes Tauri + une data-URL 64 px (pour le cadre personnalisé). */
export async function buildIconSet(img, S) {
  const opts = { padding: S.iconPadding, radius: S.iconRadius, bg: S.iconBg, name: S.name };
  const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
  const png = {};
  let dataUrl = '';
  for (const s of sizes) {
    const c = drawIcon(img, s, opts);
    png[s] = await toPng(c);
    if (s === 64) dataUrl = c.toDataURL('image/png');
  }
  const ico = makeIco([16, 24, 32, 48, 64, 128, 256].map((s) => ({ size: s, data: png[s] })));
  const icns = makeIcns([
    { type: 'ic11', data: png[32] }, { type: 'ic12', data: png[64] },
    { type: 'ic07', data: png[128] }, { type: 'ic13', data: png[256] },
    { type: 'ic08', data: png[256] }, { type: 'ic14', data: png[512] },
    { type: 'ic09', data: png[512] }, { type: 'ic10', data: png[1024] },
  ]);
  const d = 'src-tauri/icons/';
  return {
    dataUrl,
    files: [
      { path: d + '32x32.png', data: png[32] },
      { path: d + '128x128.png', data: png[128] },
      { path: d + '128x128@2x.png', data: png[256] },
      { path: d + 'icon.png', data: png[512] },
      { path: d + 'icon.ico', data: ico },
      { path: d + 'icon.icns', data: icns },
    ],
  };
}
