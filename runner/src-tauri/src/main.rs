// Tauri Packager — runner générique.
// Lit une charge utile « .tpk » (configuration + fichiers web), la sert via le schéma tpk:// et ouvre la fenêtre.
//
// Format .tpk : "TPK1" | u32 LE longueur_manifeste | manifeste JSON | contenus des fichiers (dans l'ordre du manifeste)
// Emplacements cherchés : fin de l'AppImage ($APPIMAGE), fin de l'exécutable, puis fichier « payload.tpk »
// à côté de l'exécutable ou dans ../Resources (macOS). Trailer : charge utile | u64 LE longueur | "TPKTRAIL".
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde::Deserialize;
use tauri::http::Response;
use tauri::image::Image;
use tauri::{WebviewUrl, WebviewWindowBuilder};

const TRAILER: &[u8; 8] = b"TPKTRAIL";

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct Cfg {
    title: String,
    mode: String,
    url: String,
    entry: String,
    probe_timeout_ms: u64,
    width: f64,
    height: f64,
    min_width: f64,
    min_height: f64,
    resizable: bool,
    maximized: bool,
    fullscreen: bool,
    always_on_top: bool,
    center: bool,
    transparent: bool,
    decorations: bool,
    theme: String,
    bg: String,
    user_agent: String,
    devtools: bool,
    zoom_hotkeys: bool,
    inject: String,
}

#[derive(Deserialize, Default)]
struct Manifest {
    #[serde(default)]
    config: Cfg,
    #[serde(default)]
    files: Vec<FileEntry>,
}

#[derive(Deserialize)]
struct FileEntry {
    p: String,
    s: usize,
}

fn read_tail(path: &Path) -> Option<Vec<u8>> {
    let mut f = File::open(path).ok()?;
    let len = f.metadata().ok()?.len();
    if len < 16 {
        return None;
    }
    f.seek(SeekFrom::Start(len - 16)).ok()?;
    let mut t = [0u8; 16];
    f.read_exact(&mut t).ok()?;
    if &t[8..] != TRAILER {
        return None;
    }
    let n = u64::from_le_bytes(t[..8].try_into().ok()?);
    if n == 0 || n + 16 > len {
        return None;
    }
    f.seek(SeekFrom::Start(len - 16 - n)).ok()?;
    let mut buf = vec![0u8; n as usize];
    f.read_exact(&mut buf).ok()?;
    Some(buf)
}

fn find_payload() -> Option<Vec<u8>> {
    if let Ok(p) = std::env::var("APPIMAGE") {
        if let Some(b) = read_tail(Path::new(&p)) {
            return Some(b);
        }
    }
    let exe = std::env::current_exe().ok()?;
    if let Some(b) = read_tail(&exe) {
        return Some(b);
    }
    let dir = exe.parent()?;
    let candidates: [PathBuf; 2] = [dir.join("payload.tpk"), dir.join("../Resources/payload.tpk")];
    candidates.iter().find_map(|c| std::fs::read(c).ok())
}

type Files = HashMap<String, (Vec<u8>, &'static str)>;

fn parse(buf: &[u8]) -> Option<(Cfg, Files)> {
    if buf.len() < 8 || &buf[..4] != b"TPK1" {
        return None;
    }
    let mlen = u32::from_le_bytes(buf[4..8].try_into().ok()?) as usize;
    let manifest: Manifest = serde_json::from_slice(buf.get(8..8 + mlen)?).ok()?;
    let mut off = 8 + mlen;
    let mut files = Files::new();
    for f in manifest.files {
        let data = buf.get(off..off + f.s)?.to_vec();
        off += f.s;
        let m = mime(&f.p);
        files.insert(f.p, (data, m));
    }
    Some((manifest.config, files))
}

fn mime(p: &str) -> &'static str {
    match p.rsplit('.').next().unwrap_or("").to_ascii_lowercase().as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" | "map" => "application/json",
        "webmanifest" => "application/manifest+json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "wasm" => "application/wasm",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        "txt" => "text/plain; charset=utf-8",
        "xml" => "application/xml",
        _ => "application/octet-stream",
    }
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn is_online(url: &str, timeout_ms: u64) -> bool {
    let Ok(u) = tauri::Url::parse(url) else { return false };
    let Ok(addrs) = u.socket_addrs(|| None) else { return false };
    addrs
        .iter()
        .any(|a| TcpStream::connect_timeout(a, Duration::from_millis(timeout_ms.max(200))).is_ok())
}

fn hex_color(s: &str) -> Option<tauri::window::Color> {
    let h = s.trim().trim_start_matches('#');
    if h.len() != 6 {
        return None;
    }
    let n = u32::from_str_radix(h, 16).ok()?;
    Some(tauri::window::Color((n >> 16) as u8, (n >> 8) as u8, n as u8, 255))
}

const NO_PAYLOAD: &str = "<!doctype html><meta charset=utf-8><title>Runner</title><body style='font-family:system-ui;padding:2rem'><h2>Aucune charge utile</h2><p>Ce runner doit être assemblé avec <b>Tauri Packager</b> (fichier payload.tpk manquant).</p>";

fn main() {
    let (mut cfg, mut files) = find_payload().and_then(|b| parse(&b)).unwrap_or_default();
    if files.is_empty() {
        files.insert("index.html".into(), (NO_PAYLOAD.as_bytes().to_vec(), "text/html; charset=utf-8"));
        cfg = Cfg { title: "Runner".into(), width: 640.0, height: 360.0, decorations: true, resizable: true, ..Cfg::default() };
    }
    if cfg.entry.is_empty() {
        cfg.entry = "index.html".into();
    }
    let icon_bytes = files.get("__icon.png").map(|f| f.0.clone());
    let files = Arc::new(files);
    let entry = cfg.entry.clone();
    let served = files.clone();

    tauri::Builder::default()
        .register_uri_scheme_protocol("tpk", move |_ctx, req| {
            let raw = req.uri().path().split('?').next().unwrap_or("/");
            let mut key = percent_decode(raw.trim_start_matches('/'));
            if key.is_empty() || key.ends_with('/') {
                key.push_str("index.html");
            }
            match served.get(&key) {
                Some((data, m)) => Response::builder()
                    .header("Content-Type", *m)
                    .header("Access-Control-Allow-Origin", "*")
                    .header("Cache-Control", "no-cache")
                    .body(data.clone())
                    .unwrap(),
                None => Response::builder().status(404).body(b"not found".to_vec()).unwrap(),
            }
        })
        .setup(move |app| {
            let local = || {
                let base = if cfg!(windows) { "http://tpk.localhost/" } else { "tpk://localhost/" };
                WebviewUrl::External(tauri::Url::parse(&format!("{base}{entry}")).expect("url locale"))
            };
            let remote = || match tauri::Url::parse(&cfg.url) {
                Ok(u) => WebviewUrl::External(u),
                Err(_) => local(),
            };
            let url = match cfg.mode.as_str() {
                "online" => remote(),
                "auto" => {
                    if is_online(&cfg.url, cfg.probe_timeout_ms) { remote() } else { local() }
                }
                _ => local(),
            };
            let mut win = WebviewWindowBuilder::new(app, "main", url)
                .title(&cfg.title)
                .inner_size(if cfg.width > 0.0 { cfg.width } else { 1100.0 }, if cfg.height > 0.0 { cfg.height } else { 720.0 })
                .resizable(cfg.resizable)
                .maximized(cfg.maximized)
                .fullscreen(cfg.fullscreen)
                .always_on_top(cfg.always_on_top)
                .decorations(cfg.decorations)
                .transparent(cfg.transparent)
                .devtools(cfg.devtools)
                .zoom_hotkeys_enabled(cfg.zoom_hotkeys);
            if !cfg.inject.is_empty() {
                win = win.initialization_script(&cfg.inject);
            }
            if cfg.min_width > 0.0 || cfg.min_height > 0.0 {
                win = win.min_inner_size(cfg.min_width, cfg.min_height);
            }
            if cfg.center {
                win = win.center();
            }
            match cfg.theme.as_str() {
                "dark" => win = win.theme(Some(tauri::Theme::Dark)),
                "light" => win = win.theme(Some(tauri::Theme::Light)),
                _ => {}
            }
            if let Some(c) = hex_color(&cfg.bg) {
                win = win.background_color(c);
            }
            if !cfg.user_agent.is_empty() {
                win = win.user_agent(&cfg.user_agent);
            }
            if let Some(b) = icon_bytes {
                if let Ok(img) = Image::from_bytes(&b) {
                    win = win.icon(img)?;
                }
            }
            win.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erreur au lancement du runner Tauri");
}
