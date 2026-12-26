// Schéma des réglages : pilote le formulaire, les valeurs par défaut, les presets et la validation.

export const CATEGORIES = ['Business', 'DeveloperTool', 'Education', 'Entertainment', 'Finance', 'Game', 'GraphicsAndDesign',
  'HealthcareAndFitness', 'Lifestyle', 'Medical', 'Music', 'News', 'Photography', 'Productivity', 'Reference',
  'SocialNetworking', 'Sports', 'Travel', 'Utility', 'Video', 'Weather'];

export const DEFAULTS = {
  // Application
  name: 'Mon Application', packageName: 'mon-application', identifier: 'com.example.monapplication',
  version: '1.0.0', description: '', author: '', publisher: '', homepage: '', license: 'MIT', copyright: '', category: 'Utility',
  // Icône
  iconPadding: 0, iconRadius: 0, iconBg: '',
  // Mode
  mode: 'offline', url: '', probeTimeoutMs: 2500, allowRemoteIpc: true, remoteUrlPatterns: '',
  // Fenêtre
  windowTitle: '', width: 1100, height: 720, minWidth: 400, minHeight: 300, resizable: true, maximized: false,
  fullscreen: false, alwaysOnTop: false, center: true, transparent: false, useBackgroundColor: false,
  backgroundColor: '#ffffff', theme: 'system', devtools: false, disableContextMenu: false, disableSelection: false,
  zoomHotkeys: false, userAgent: '',
  // Cadre
  frameType: 'native', frameStyle: 'windows', frameHeight: 36, frameBg: '#1e1f26', frameFg: '#e8e9ee',
  frameHover: 'rgba(255,255,255,0.12)', frameCloseHover: '#e81123', frameAccent: '#6c8cff',
  frameFont: 'system-ui, -apple-system, "Segoe UI", sans-serif', frameFontSize: 13, frameTitleAlign: 'center',
  frameButtonsSide: 'auto', frameShowIcon: true, frameShowTitle: true, frameTitleFollowsDocument: true,
  frameTitleText: '', frameBtnMin: true, frameBtnMax: true, frameBtnClose: true, framePin: false,
  framePush: 'push', frameBorder: true, frameExtraHtml: '', frameCss: '',
  frameDragSelectors: '', frameNoDragSelectors: '', frameSlots: '', frameFallbackBar: false, frameBtnColor: '', frameBtnHeight: 32, frameDblMax: true,
  // Injection universelle
  injectScope: 'all', injectRunAt: 'domready', injectHead: '', injectBodyStart: '', injectBodyEnd: '', injectCss: '', injectJs: '',
  // Cibles
  linuxDeb: true, linuxAppImage: true, linuxRpm: false, linuxFlatpak: true,
  winNsis: true, winMsi: false, macDmg: true, macApp: true, macArm64: true, macX64: true,
  includeCI: true, includeScripts: true,
  // Avancé
  csp: '', debDepends: '', macMinVersion: '10.13', winWebview: 'downloadBootstrapper', nsisMode: 'currentUser',
  optimizeSize: true, flatpakRuntime: '47', extraCargoDeps: '', extraConf: '',
};

/** Champs d'identité : exclus des presets par défaut (un preset se réapplique à une autre app). */
export const IDENTITY_KEYS = ['name', 'packageName', 'identifier', 'version', 'description', 'author', 'publisher',
  'homepage', 'copyright', 'url', 'windowTitle', 'frameTitleText', 'remoteUrlPatterns'];

const online = (s) => s.mode !== 'offline';
const custom = (s) => s.frameType === 'custom';
const sel = (s) => s.frameType === 'selectors';
const any = (s) => s.frameType !== 'native';
const bool = (k, label, hint, extra = {}) => ({ k, t: 'bool', label, hint, ...extra });

export const SECTIONS = [
  { id: 'source', title: 'Source', ico: '📁', sub: "Les fichiers de votre app web locale", custom: true },
  {
    id: 'app', title: 'Application', ico: '📦', sub: 'Identité et métadonnées', fields: [
      { k: 'name', t: 'text', label: "Nom de l'application", hint: 'Affiché dans les menus, installeurs et la barre de titre.' },
      { k: 'packageName', t: 'text', label: 'Nom de paquet', hint: 'Minuscules, chiffres, - et _. Sert de nom de binaire, de crate, de paquet .deb et de commande Flatpak.', ph: 'mon-application' },
      { k: 'identifier', t: 'text', label: 'Identifiant (reverse-DNS)', hint: 'Ex. com.acme.monapp — doit être unique ; évitez le suffixe « .app ».', ph: 'com.example.monapp' },
      { k: 'version', t: 'text', label: 'Version (semver)', ph: '1.0.0' },
      { k: 'description', t: 'text', label: 'Description courte' },
      { k: 'author', t: 'text', label: 'Auteur', ph: 'Prénom Nom <mail@exemple.com>' },
      { k: 'publisher', t: 'text', label: 'Éditeur (installeurs)' },
      { k: 'homepage', t: 'text', label: 'Site web' },
      { k: 'license', t: 'text', label: 'Licence de votre app (SPDX)', ph: 'MIT' },
      { k: 'copyright', t: 'text', label: 'Copyright', ph: '© 2026 Acme' },
      { k: 'category', t: 'select', label: 'Catégorie', opts: CATEGORIES.map((c) => [c, c]) },
    ],
  },
  {
    id: 'icon', title: 'Icône', ico: '🎨', sub: 'PNG / SVG → PNG, ICO et ICNS', custom: true, fields: [
      { k: 'iconPadding', t: 'number', label: 'Marge intérieure (%)', min: 0, max: 40 },
      { k: 'iconRadius', t: 'number', label: 'Coins arrondis (% — 0 = aucun)', min: 0, max: 50 },
      { k: 'iconBg', t: 'color', label: "Couleur de fond (vide = transparent)", clearable: true },
    ],
  },
  {
    id: 'mode', title: 'Mode de fonctionnement', ico: '🌐', sub: 'Hors ligne, auto ou 100 % en ligne', fields: [
      {
        k: 'mode', t: 'cards', label: 'Mode', opts: [
          ['offline', '📴 100 % hors ligne', 'Les fichiers sont embarqués dans l’exécutable. Aucun réseau requis.'],
          ['auto', '🔀 Auto', 'Charge l’URL si Internet est joignable, sinon bascule sur les fichiers embarqués.'],
          ['online', '🛰️ En ligne (PWA)', 'Aucun fichier : l’app est un conteneur autour d’une URL.'],
        ],
      },
      { k: 'url', t: 'text', label: 'URL de l’application', ph: 'https://app.exemple.com/', show: online, hint: 'En mode Auto, c’est l’URL testée puis chargée quand le réseau est disponible.' },
      { k: 'probeTimeoutMs', t: 'number', label: 'Délai du test de connexion (ms)', min: 200, max: 30000, show: (s) => s.mode === 'auto' },
      bool('allowRemoteIpc', 'Autoriser l’API fenêtre pour les pages distantes', 'Nécessaire pour le cadre personnalisé (réduire/agrandir/fermer) sur une URL distante. N’expose que des permissions de fenêtre.', { show: online }),
      { k: 'remoteUrlPatterns', t: 'code', rows: 3, label: 'Motifs d’URL distants autorisés (un par ligne)', hint: 'Vide = origine de l’URL + « /* ».', show: (s) => online(s) && s.allowRemoteIpc },
    ],
  },
  {
    id: 'window', title: 'Fenêtre', ico: '🪟', sub: 'Dimensions, comportement, moteur web', fields: [
      { k: 'windowTitle', t: 'text', label: 'Titre de la fenêtre', hint: 'Vide = nom de l’application.' },
      { k: 'width', t: 'number', label: 'Largeur', min: 100 }, { k: 'height', t: 'number', label: 'Hauteur', min: 100 },
      { k: 'minWidth', t: 'number', label: 'Largeur minimale', min: 0 }, { k: 'minHeight', t: 'number', label: 'Hauteur minimale', min: 0 },
      bool('resizable', 'Redimensionnable'), bool('maximized', 'Démarrer maximisée'), bool('fullscreen', 'Démarrer en plein écran'),
      bool('alwaysOnTop', 'Toujours au premier plan'), bool('center', 'Centrer au démarrage'),
      bool('transparent', 'Fenêtre transparente', 'Sur macOS, active l’API privée « macos-private-api » (incompatible Mac App Store).'),
      bool('useBackgroundColor', 'Définir une couleur de fond native'),
      { k: 'backgroundColor', t: 'color', label: 'Couleur de fond native', show: (s) => s.useBackgroundColor },
      { k: 'theme', t: 'select', label: 'Thème de la fenêtre', opts: [['system', 'Système'], ['light', 'Clair'], ['dark', 'Sombre']] },
      bool('devtools', 'Activer les outils de développement', 'Ajoute la feature Cargo « devtools » (clic droit → Inspecter).'),
      bool('disableContextMenu', 'Désactiver le menu contextuel'), bool('disableSelection', 'Désactiver la sélection de texte'),
      bool('zoomHotkeys', 'Raccourcis de zoom (Ctrl +/−)'),
      { k: 'userAgent', t: 'text', label: 'User-Agent personnalisé', hint: 'Vide = celui du moteur web système.' },
    ],
  },
  {
    id: 'frame', title: 'Cadre de fenêtre', ico: '🖼️', sub: 'Natif ou barre de titre en éléments DOM', pre: 'preview', fields: [
      { k: 'frameType', t: 'cards', label: 'Type de cadre', opts: [
        ['native', '🪟 Natif', 'Cadre fourni par le système.'],
        ['custom', '🧩 Barre générée', 'Fenêtre sans décoration + barre de titre HTML/CSS ajoutée en haut de chaque page.'],
        ['selectors', '🎯 Mes éléments (sélecteurs)', 'Vous désignez par classe/id la zone déplaçable et l’endroit où injecter les boutons.'],
      ] },
      { t: 'h', label: '🎯 Zones et emplacements (mes éléments)', show: sel },
      { k: 'frameDragSelectors', t: 'code', rows: 3, label: 'Zone(s) déplaçable(s) — un sélecteur CSS par ligne', ph: '#header\n.titlebar', hint: 'Cliquer-glisser dessus déplace la fenêtre ; double-clic = agrandir. Astuce : utilisez « 🎯 Choisir » dans l’aperçu.', show: sel },
      { k: 'frameNoDragSelectors', t: 'code', rows: 2, label: 'Exclusions (non déplaçables) — un sélecteur par ligne', ph: '.search-box', hint: 'Boutons, liens et champs sont déjà exclus automatiquement.', show: sel },
      { k: 'frameSlots', t: 'code', rows: 3, label: 'Emplacements des boutons — « sélecteur | position | boutons »', ph: '#header | append | min,max,close\n.toolbar | prepend | pin', hint: 'Positions : prepend (début de l’élément), append (fin), before, after. Boutons : min, max, close, pin (dans l’ordre voulu).', show: sel },
      bool('frameDblMax', 'Double-clic sur la zone = agrandir / restaurer', '', { show: any }),
      bool('frameFallbackBar', 'Barre de secours si aucun élément trouvé', 'Si la page n’a aucun des éléments (ex. page distante), génère la barre standard.', { show: sel }),
      { k: 'frameBtnColor', t: 'color', label: 'Couleur des boutons (vide = hérite de la page)', clearable: true, show: sel },
      { k: 'frameBtnHeight', t: 'number', label: 'Hauteur minimale des boutons (px)', min: 16, max: 80, show: sel },
      { t: 'h', label: '🎨 Apparence des boutons', show: any },
      { k: 'frameStyle', t: 'select', label: 'Style des boutons', show: any, opts: [['windows', 'Windows 11'], ['macos', 'macOS (feux tricolores)'], ['gnome', 'GNOME (ronds)'], ['minimal', 'Minimal']] },
      { k: 'frameHover', t: 'text', label: 'Survol des boutons (couleur CSS)', show: any },
      { k: 'frameCloseHover', t: 'color', label: 'Survol du bouton fermer', show: any },
      { k: 'frameAccent', t: 'color', label: 'Couleur d’accent (épingle active)', show: any },
      { t: 'h', label: '🧩 Barre générée', show: custom },
      { k: 'frameHeight', t: 'number', label: 'Hauteur (px)', min: 20, max: 80, show: custom },
      { k: 'frameBg', t: 'color', label: 'Fond', show: custom }, { k: 'frameFg', t: 'color', label: 'Texte / icônes', show: custom },
      { k: 'frameFont', t: 'text', label: 'Police', show: custom }, { k: 'frameFontSize', t: 'number', label: 'Taille de police (px)', min: 8, max: 24, show: custom },
      { k: 'frameTitleAlign', t: 'select', label: 'Alignement du titre', opts: [['center', 'Centré'], ['left', 'À gauche']], show: custom },
      { k: 'frameButtonsSide', t: 'select', label: 'Côté des boutons', opts: [['auto', 'Auto (selon le style)'], ['left', 'Gauche'], ['right', 'Droite']], show: custom },
      bool('frameShowIcon', 'Afficher l’icône de l’app', '', { show: custom }), bool('frameShowTitle', 'Afficher le titre', '', { show: custom }),
      bool('frameTitleFollowsDocument', 'Titre = <title> de la page (dynamique)', '', { show: custom }),
      { k: 'frameTitleText', t: 'text', label: 'Titre fixe (si non dynamique)', show: (s) => custom(s) && !s.frameTitleFollowsDocument },
      bool('frameBtnMin', 'Bouton réduire', '', { show: custom }), bool('frameBtnMax', 'Bouton agrandir/restaurer', '', { show: custom }),
      bool('frameBtnClose', 'Bouton fermer', '', { show: custom }), bool('framePin', 'Bouton « épingler au premier plan »', '', { show: custom }),
      { k: 'framePush', t: 'select', label: 'Placement du contenu', opts: [['push', 'Pousser la page sous la barre'], ['overlay', 'Superposer (la page gère la marge)']], show: custom, hint: 'En mode superposé, utilisez la variable CSS --tauri-frame-height.' },
      bool('frameBorder', 'Filet de séparation', '', { show: custom }),
      { k: 'frameExtraHtml', t: 'code', rows: 4, label: 'HTML supplémentaire dans la barre', hint: 'Boutons, menus… (les scripts ne s’exécutent pas ici, utilisez l’injection JS).', show: custom },
      { k: 'frameCss', t: 'code', rows: 5, label: 'CSS supplémentaire de la barre', hint: 'S’applique dans le Shadow DOM de la barre. Classes : .bar .b .title .g', show: custom },
    ],
  },
  {
    id: 'inject', title: 'Injection universelle', ico: '💉', sub: 'HTML / CSS / JS ajouté à toutes les pages', pre: 'preview', fields: [
      { k: 'injectScope', t: 'select', label: 'Portée', opts: [['all', 'Toutes les pages'], ['local', 'Pages locales seulement'], ['remote', 'Pages distantes seulement']] },
      { k: 'injectRunAt', t: 'select', label: 'Exécution', opts: [['domready', 'À DOMContentLoaded'], ['load', 'À window.load']] },
      { k: 'injectHead', t: 'code', rows: 4, label: 'HTML en fin de <head>', ph: '<meta name="theme-color" content="#000">' },
      { k: 'injectBodyStart', t: 'code', rows: 4, label: 'HTML en début de <body>' },
      { k: 'injectBodyEnd', t: 'code', rows: 4, label: 'HTML en fin de <body>' },
      { k: 'injectCss', t: 'code', rows: 6, label: 'CSS global', ph: 'body { font-family: system-ui; }' },
      { k: 'injectJs', t: 'code', rows: 8, label: 'JavaScript global', ph: "console.log('Injecté !');", hint: 'Exécuté dans le contexte de la page. window.__TAURI__ est disponible.' },
    ],
  },
  {
    id: 'targets', title: 'Plateformes & formats', ico: '🎯', sub: 'Ce que contiendra le projet généré', fields: [
      { t: 'h', label: '🐧 Linux' },
      bool('linuxDeb', '.deb (Debian / Ubuntu)'), bool('linuxAppImage', 'AppImage'), bool('linuxRpm', '.rpm (Fedora / openSUSE)'),
      bool('linuxFlatpak', 'Flatpak', 'Tauri n’a pas de cible Flatpak native : un manifeste + script reconditionnent le .deb (expérimental).'),
      { t: 'h', label: '🪟 Windows' }, bool('winNsis', 'Installeur NSIS (.exe)'), bool('winMsi', 'Installeur MSI (WiX)'),
      { t: 'h', label: '🍎 macOS' }, bool('macApp', 'Bundle .app'), bool('macDmg', 'Image disque .dmg'),
      bool('macArm64', 'Apple Silicon (aarch64)'), bool('macX64', 'Intel (x86_64)'),
      { t: 'h', label: '🧰 Fichiers annexes' },
      bool('includeCI', 'Workflow GitHub Actions (build multi-plateforme)'), bool('includeScripts', 'Scripts de build locaux (sh / ps1)'),
    ],
  },
  {
    id: 'advanced', title: 'Avancé', ico: '⚙️', sub: 'CSP, dépendances, installeurs, fusion JSON', fields: [
      { k: 'csp', t: 'text', label: 'Content-Security-Policy', hint: 'Vide = aucune. Attention : une CSP stricte peut bloquer l’injection de scripts en ligne.' },
      { k: 'debDepends', t: 'code', rows: 3, label: 'Dépendances .deb supplémentaires (une par ligne)' },
      { k: 'macMinVersion', t: 'text', label: 'Version minimale de macOS' },
      { k: 'winWebview', t: 'select', label: 'Installation de WebView2 (Windows)', opts: [['downloadBootstrapper', 'Télécharger (léger)'], ['embedBootstrapper', 'Embarquer le bootstrapper'], ['offlineInstaller', 'Installeur hors ligne (~+130 Mo)'], ['skip', 'Ne pas installer']] },
      { k: 'nsisMode', t: 'select', label: 'Mode d’installation NSIS', opts: [['currentUser', 'Utilisateur courant'], ['perMachine', 'Toute la machine'], ['both', 'Au choix']] },
      bool('optimizeSize', 'Profil release optimisé (LTO, strip, taille)'),
      { k: 'flatpakRuntime', t: 'text', label: 'Version du runtime GNOME (Flatpak)' },
      { k: 'extraCargoDeps', t: 'code', rows: 3, label: 'Dépendances Cargo supplémentaires (TOML)', ph: 'serde = "1"' },
      { k: 'extraConf', t: 'code', rows: 8, label: 'JSON fusionné dans tauri.conf.json', ph: '{ "app": { "security": { "dangerousDisableAssetCspModification": true } } }', hint: 'Fusion profonde : prioritaire sur les réglages ci-dessus.' },
    ],
  },
  { id: 'config', title: 'Réglages & presets', ico: '💾', sub: 'Importer, exporter, réutiliser', custom: true },
  { id: 'generate', title: 'Générer', ico: '🚀', sub: 'Vérifications, aperçu et téléchargement', custom: true },
  { id: 'about', title: 'À propos & licences', ico: 'ℹ️', sub: 'Projets open source utilisés', custom: true },
];

export const BUILTIN_PRESETS = {
  'Windows 11 · cadre personnalisé sombre': { frameType: 'custom', frameStyle: 'windows', frameBg: '#202124', frameFg: '#f1f3f4', frameHeight: 34, frameTitleAlign: 'left' },
  'macOS · feux tricolores clairs': { frameType: 'custom', frameStyle: 'macos', frameBg: '#ececec', frameFg: '#2b2b2b', frameHover: 'rgba(0,0,0,0.08)', frameHeight: 38, frameTitleAlign: 'center' },
  'GNOME · arrondi sobre': { frameType: 'custom', frameStyle: 'gnome', frameBg: '#2e3436', frameFg: '#eeeeec', frameHeight: 42 },
  'Kiosque · plein écran sans menu': { frameType: 'native', fullscreen: true, disableContextMenu: true, disableSelection: true, devtools: false, resizable: false },
  'PWA légère (en ligne)': { mode: 'online', frameType: 'native', zoomHotkeys: true, linuxRpm: false, winMsi: false, includeScripts: false },
  'Outil interne (devtools)': { devtools: true, disableContextMenu: false, optimizeSize: false },
};
