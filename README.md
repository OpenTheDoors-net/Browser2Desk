# Tauri Packager

App web 100 % côté client (aucun backend) qui transforme une app web locale (fichiers / dossier / .zip) ou une URL (PWA) en application de bureau, avec [Tauri](https://github.com/tauri-apps/tauri).

Deux façons de produire le résultat :

1. **⚡ Sans compilation** — un *runner* Tauri générique est compilé **une fois par la CI** (Linux x86_64/ARM64, Windows, macOS Intel/ARM). Le navigateur le patche (config + fichiers web + icône) et assemble directement :
   `.deb`, `AppImage`, `.zip` Windows (exe portable), `.app` macOS (zip). Rien à installer.
2. **📦 Projet Tauri complet** — un ZIP avec config, `main.rs`, icônes, workflow GitHub Actions, Flatpak… à compiler vous-même (`npm run tauri build`).

## Mise en ligne (GitHub Pages)

1. Poussez ce dépôt sur GitHub (branche `main`).
2. *Settings → Pages → Build and deployment → Source : **GitHub Actions***.
3. Le workflow `.github/workflows/pages.yml` compile le runner sur 5 plateformes, génère `runtimes/manifest.json` (SHA-256) et déploie le site.

L'app est alors utilisable directement sur `https://<utilisateur>.github.io/<dépôt>/`.

## Développement local

```bash
python3 -m http.server 8080        # puis http://localhost:8080
```
Sans dossier `runtimes/`, seul le mode « projet complet » est disponible. Pour tester l'assemblage localement :
```bash
(cd runner/src-tauri && cargo build --release)       # dépendances Linux : libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev
mkdir -p runtimes/linux-x86_64 && cp runner/src-tauri/target/release/tauri-packager-runner runtimes/linux-x86_64/runner
node scripts/make-manifest.mjs runtimes dev
```

## Structure

- `index.html`, `css/`, `js/` — l'application (ES modules, aucune dépendance)
  - `app.js` UI · `schema.js` réglages · `generator.js` projet Tauri + script de cadre · `runtime.js` assemblage sans compilation
  - `archive.js` tar/gzip/ar · `zip.js` · `icons.js` (PNG/ICO/ICNS) · `licenses.js`
- `runner/` — runner Tauri v2 générique (lit `payload.tpk`, sert les fichiers via `tpk://`)
- `scripts/make-manifest.mjs` — manifeste des runtimes
- `.github/workflows/pages.yml` — CI + déploiement Pages

## Format `.tpk`

`"TPK1" | u32 LE taille_manifeste | manifeste JSON {config, files:[{p,s}]} | octets des fichiers`.
Le runner le cherche : (1) à la fin de `$APPIMAGE`, (2) à la fin de son exécutable (trailer `u64 LE taille | "TPKTRAIL"`), (3) dans `payload.tpk` à côté de l'exécutable ou dans `../Resources/` (macOS).

## Limites connues

- Applications **non signées** (SmartScreen / Gatekeeper : clic droit → Ouvrir, `xattr -cr`).
- Windows : l'icône de l'`.exe` dans l'explorateur reste celle du runner (l'icône de la fenêtre est la vôtre).
- Les pages distantes (mode en ligne / auto) reçoivent uniquement des permissions de contrôle de fenêtre (réduire, agrandir, fermer, déplacer, épingler).
- Non pris en charge sans compilation : CSP, fusion JSON de la config, dépendances Cargo, NSIS/MSI, Flatpak (utilisez le projet complet).

## Licences

Voir l'onglet **À propos & licences** (textes complets MIT / Apache-2.0 de Tauri, tauri-action, serde, actions GitHub…).
La CI publie aussi `runtimes/THIRD_PARTY_RUST.txt` (toutes les dépendances Rust du runner, textes inclus, via cargo-about).
Aucune licence n'est encore choisie pour le code de ce dépôt : ajoutez un fichier `LICENSE` avant publication.
