# Browser2Desk

**Transformez une application web en application de bureau — directement dans votre navigateur.**
Browser2Desk s'exécute 100 % côté client (aucun serveur, aucun compte, aucune donnée envoyée) et s'appuie sur [Tauri](https://github.com/tauri-apps/tauri).

> « Browser » = tout se passe dans le navigateur · « 2Desk » = le résultat est une application de bureau.
> Projet indépendant, non affilié à Tauri.

## À quoi ça sert

Vous avez un site ou une app web (fichiers HTML/JS/CSS, ou simplement une URL) et vous voulez :

- un **installable** pour Linux, Windows et macOS, avec votre nom et votre icône ;
- qui fonctionne **hors ligne**, **en ligne** (PWA) ou **en mode auto** (en ligne si Internet est joignable, sinon local) ;
- avec une **barre de titre personnalisée** faite de vos propres éléments HTML ;
- et des réglages réutilisables d'une app à l'autre (presets).

## Utilisation en 5 étapes

1. **Source** — déposez votre dossier, vos fichiers ou un `.zip` (page de démarrage = `index.html` par défaut, modifiable). Inutile en mode « En ligne ».
2. **Application** — nom, nom de paquet, identifiant (`com.exemple.monapp`), version, catégorie…
3. **Icône** — une image (PNG, SVG, JPG…) ; Browser2Desk produit PNG, ICO et ICNS. Sans image, une icône est générée à partir du nom.
4. **Mode** — choisissez comment l'app trouve son contenu :

   | Mode | Comportement |
   |---|---|
   | 📴 Hors ligne | Vos fichiers sont embarqués ; aucun réseau nécessaire |
   | 🔀 Auto | Charge l'URL si le serveur est joignable, sinon bascule sur les fichiers embarqués |
   | 🛰️ En ligne (PWA) | Aucun fichier : l'app est une fenêtre autour d'une URL |

5. **Générer** — deux sorties possibles :

   - **⚡ Paquets prêts à l'emploi (sans compilation)** : cochez les plateformes et téléchargez directement
     `.deb`, `AppImage`, `.zip` Windows (exe portable), `.app` macOS (zip). Tout est assemblé dans votre navigateur à partir de runtimes précompilés.
   - **📦 Projet Tauri complet (.zip)** : configuration, code Rust, icônes, workflow GitHub Actions, manifeste Flatpak. À compiler vous-même (`npm install && npm run tauri build`) ou via la CI incluse. À choisir si vous avez besoin de NSIS/MSI, Flatpak, d'une CSP, de dépendances Cargo supplémentaires, ou de modifier le code.

## Réglages

- **Fenêtre** : taille, taille minimale, plein écran, toujours au premier plan, transparence, thème, couleur de fond, user-agent, outils de développement, menu contextuel, sélection de texte, zoom.
- **Cadre de fenêtre** :
  - *Natif* ;
  - *Barre générée* : une barre de titre complète (styles Windows 11, macOS, GNOME, minimal) ;
  - *Mes éléments (sélecteurs)* : voir ci-dessous.
- **Injection universelle** : HTML (début/fin de `<head>` et `<body>`), CSS et JavaScript ajoutés à toutes les pages — locales, distantes ou les deux.
- **Plateformes** et **Avancé** : formats, architectures, CSP, dépendances, JSON fusionné dans la config.

### Cadre personnalisé avec vos propres éléments

Vous désignez, par **sélecteurs CSS** (classe, id…), ce qui devient la barre de titre :

```text
Zones déplaçables :      #header
                         .titlebar
Exclusions :             .search-box
Emplacements de boutons: #header | append | min,max,close
                         .toolbar | prepend | pin
```

- Cliquer-glisser sur une zone déplace la fenêtre ; un double-clic l'agrandit/restaure.
- Format d'un emplacement : `sélecteur | position | boutons`. Positions : `prepend`, `append`, `before`, `after`. Boutons : `min`, `max`, `close`, `pin` (dans l'ordre voulu).
- Boutons, liens et champs sont automatiquement exclus du glisser. Les boutons sont réinjectés si la page recrée l'élément (React, Vue…).
- **Aperçu en temps réel** dans l'onglet *Cadre de fenêtre*, sur une page de démo ou sur votre propre app. Le bouton **🎯 Choisir un élément** permet de cliquer dans l'aperçu pour remplir automatiquement les sélecteurs.

## Sauvegarder et réutiliser vos réglages

Onglet **Réglages & presets** :

- **Exporter / importer** vos réglages en `.json` (à versionner ou partager). Les fichiers de l'app ne sont pas inclus.
- **Presets** : enregistrez un ensemble de réglages (cadre, injection, fenêtre, cibles…) et réappliquez-le sur une autre app. Par défaut, l'identité (nom, identifiant, URL, version…) n'est pas incluse ; des presets intégrés sont fournis.
- Vos réglages sont sauvegardés automatiquement dans le navigateur.

## Installer / lancer le résultat

| Plateforme | Fichier | Lancement |
|---|---|---|
| Debian / Ubuntu | `.deb` | `sudo apt install ./mon-app_1.0.0_amd64.deb` |
| Linux (autre) | `AppImage` | `chmod +x mon-app*.AppImage && ./mon-app*.AppImage` |
| Windows | `.zip` | Décompresser, lancer l'`.exe` (SmartScreen : « Informations complémentaires » → « Exécuter quand même ») |
| macOS | `.zip` | Décompresser, clic droit → Ouvrir (ou `xattr -cr "Mon App.app"`) |

Dépendances système : Linux — WebKitGTK 4.1 et GTK 3 (installées automatiquement par le `.deb`) ; Windows — WebView2 (inclus dans Windows 10/11).

## Limites à connaître

- Les applications **ne sont pas signées** (pas de certificat) : avertissements au premier lancement sous Windows et macOS.
- Dans le mode sans compilation, l'icône de l'`.exe` Windows dans l'explorateur reste celle du runner (l'icône de la fenêtre est la vôtre).
- Mode sans compilation : pas de CSP, de fusion JSON, de dépendances Cargo, de NSIS/MSI ni de Flatpak → utilisez le projet complet.
- Les pages distantes (modes En ligne / Auto) ne reçoivent que des permissions de contrôle de fenêtre : réduire, agrandir, fermer, déplacer, épingler. Certains sites bloquent les WebViews (ex. connexion Google).
- Une app « Hors ligne » ne met pas à jour son contenu : régénérez-la pour publier une nouvelle version.

## Confidentialité

Vos fichiers ne quittent jamais votre navigateur. Seuls les runtimes précompilés sont téléchargés depuis le site (leur empreinte SHA-256 est vérifiée).

## Licences

Browser2Desk utilise et référence des projets open source (Tauri — Apache-2.0 OR MIT, serde, GitHub Actions, etc.). Leurs **textes de licence complets** sont dans l'onglet **À propos & licences** et dans le fichier `THIRD_PARTY_NOTICES.md` inclus dans chaque paquet généré. Les licences des dépendances Rust du runner sont publiées avec les runtimes (`runtimes/THIRD_PARTY_RUST.txt`).

Aucune licence n'est encore définie pour le code de ce dépôt.

## Pour les curieux / contributeurs

```text
index.html, css/, js/   L'application (ES modules, aucune dépendance)
runner/                 Runner Tauri générique, compilé par la CI (lit un payload.tpk)
scripts/                Génération du manifeste des runtimes
.github/workflows/      Compilation des runtimes (Linux/Windows/macOS) et déploiement du site
```

Test local : `python3 -m http.server 8080`, puis http://localhost:8080 (sans dossier `runtimes/`, seul le projet complet est disponible).
Le déploiement GitHub Pages se fait via le workflow `pages.yml` (Settings → Pages → Source : GitHub Actions).
