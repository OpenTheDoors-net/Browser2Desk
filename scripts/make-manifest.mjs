// Génère runtimes/manifest.json à partir des dossiers <plateforme>/{runner[.exe], app.AppImage}.
// Usage : node scripts/make-manifest.mjs <dossier runtimes> [version]
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const dir = process.argv[2] || 'runtimes';
const version = process.argv[3] || new Date().toISOString().slice(0, 10);
const runtimes = {};
for (const name of readdirSync(dir)) {
  const d = join(dir, name);
  if (!statSync(d).isDirectory()) continue;
  const ent = {};
  for (const [key, file] of [['binary', name.startsWith('windows') ? 'runner.exe' : 'runner'], ['appimage', 'app.AppImage']]) {
    const f = join(d, file);
    if (!existsSync(f)) continue;
    const buf = readFileSync(f);
    ent[key] = { path: `${name}/${file}`, size: buf.length, sha256: createHash('sha256').update(buf).digest('hex') };
  }
  if (Object.keys(ent).length) runtimes[name] = ent;
}
writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ api: 1, version, runtimes }, null, 2) + '\n');
console.log('manifest.json :', Object.keys(runtimes).join(', ') || '(vide)');
