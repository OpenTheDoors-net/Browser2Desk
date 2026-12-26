// Écriture de tar (ustar), gzip et ar (pour les .deb) — sans dépendance.
const enc = new TextEncoder();

async function gzip(u8) {
  const cs = new CompressionStream('gzip');
  const w = cs.writable.getWriter();
  w.write(u8).catch(() => {}); w.close().catch(() => {});
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}
export { gzip };

const oct = (n, len) => enc.encode(n.toString(8).padStart(len - 1, '0') + '\0');

/** entries: [{path, data?:Uint8Array|string, mode?, dir?:bool, link?:string}] → tar non compressé */
export function makeTar(entries, mtime = Math.floor(Date.now() / 1000)) {
  const chunks = [];
  for (const e of entries) {
    const data = e.dir || e.link ? new Uint8Array(0) : typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    let name = e.path, prefix = '';
    if (e.dir && !name.endsWith('/')) name += '/';
    if (enc.encode(name).length > 100) {
      const i = name.lastIndexOf('/', 155);
      if (i < 1) throw new Error('Chemin trop long pour tar : ' + name);
      prefix = name.slice(0, i); name = name.slice(i + 1);
    }
    const h = new Uint8Array(512);
    const put = (off, bytes) => h.set(bytes.subarray(0, Math.min(bytes.length, 100 + (off === 345 ? 55 : 0))), off);
    put(0, enc.encode(name));
    put(100, oct(e.mode ?? (e.dir ? 0o755 : 0o644), 8));
    put(108, oct(0, 8)); put(116, oct(0, 8));
    put(124, oct(data.length, 12)); put(136, oct(mtime, 12));
    h.fill(0x20, 148, 156);
    h[156] = (e.link ? '2' : e.dir ? '5' : '0').charCodeAt(0);
    if (e.link) put(157, enc.encode(e.link));
    put(257, enc.encode('ustar\0')); put(263, enc.encode('00'));
    put(265, enc.encode('root')); put(297, enc.encode('root'));
    if (prefix) put(345, enc.encode(prefix));
    let sum = 0; for (const b of h) sum += b;
    h.set(oct(sum, 7), 148); h[155] = 0x20;
    chunks.push(h, data, new Uint8Array((512 - (data.length % 512)) % 512));
  }
  chunks.push(new Uint8Array(1024));
  return concat(chunks);
}

export function concat(parts) {
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Archive ar (format .deb). entries: [{name, data}] */
export function makeAr(entries, mtime = Math.floor(Date.now() / 1000)) {
  const parts = [enc.encode('!<arch>\n')];
  for (const e of entries) {
    const data = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    const f = (s, n) => (s + ' '.repeat(n)).slice(0, n);
    parts.push(enc.encode(f(e.name + '/', 16) + f(String(mtime), 12) + f('0', 6) + f('0', 6) + f('100644', 8) + f(String(data.length), 10) + '`\n'), data);
    if (data.length % 2) parts.push(enc.encode('\n'));
  }
  return concat(parts);
}
