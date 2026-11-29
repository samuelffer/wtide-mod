// crates/wtlm-core/src/detector.rs
use crate::backup::hash_file_blake3;
use crate::error::Result;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LauncherKind {
    Steam,
    GaijinStandalone,
    Custom,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetectedInstallation {
    pub path: PathBuf,
    pub launcher: LauncherKind,
    pub has_config_blk: bool,
    pub has_lang_vromfs: bool,
    pub has_lang_dir: bool,
    pub custom_localization_enabled: bool,
    pub detected_version: Option<String>,
    pub lang_vromfs_blake3: Option<String>,
    pub update_in_progress: bool,
}

/// Detecta automaticamente instalações do War Thunder no Windows (Steam + Gaijin Launcher)
/// em modo estritamente somente-leitura.
pub fn detect_installations() -> Vec<DetectedInstallation> {
    let mut candidates = BTreeSet::new();

    // 1. Bibliotecas da Steam (lendo libraryfolders.vdf)
    for steam_root in default_steam_roots() {
        for lib_path in parse_steam_library_folders(&steam_root) {
            candidates.insert((
                lib_path.join("steamapps").join("common").join("War Thunder"),
                LauncherKind::Steam,
            ));
            candidates.insert((
                lib_path.join("steamapps").join("common").join("WarThunder"),
                LauncherKind::Steam,
            ));
        }
    }

    // 2. Caminhos padrão do Gaijin Launcher Standalone
    candidates.insert((
        PathBuf::from(r"C:\Program Files\WarThunder"),
        LauncherKind::GaijinStandalone,
    ));
    candidates.insert((
        PathBuf::from(r"C:\Program Files (x86)\WarThunder"),
        LauncherKind::GaijinStandalone,
    ));
    candidates.insert((
        PathBuf::from(r"C:\Games\WarThunder"),
        LauncherKind::GaijinStandalone,
    ));
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        candidates.insert((
            PathBuf::from(local_app_data).join("WarThunder"),
            LauncherKind::GaijinStandalone,
        ));
    }

    let mut found = Vec::new();
    let mut seen_canonical = BTreeSet::new();

    for (path, launcher) in candidates {
        if !is_valid_wt_root(&path) {
            continue;
        }
        let canonical = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
        if !seen_canonical.insert(canonical) {
            continue;
        }
        if let Ok(info) = inspect_installation(&path, launcher) {
            found.push(info);
        }
    }

    found
}

/// Inspeciona qualquer pasta `<WT_ROOT>` informada ou detectada (somente leitura).
pub fn inspect_installation(path: &Path, launcher: LauncherKind) -> Result<DetectedInstallation> {
    let config_path = path.join("config.blk");
    let vromfs_path = path.join("lang.vromfs.bin");
    let lang_dir = path.join("lang");

    let has_config_blk = config_path.is_file();
    let has_lang_vromfs = vromfs_path.is_file();
    let has_lang_dir = lang_dir.is_dir();

    let custom_localization_enabled = if has_config_blk {
        fs::read_to_string(&config_path)
            .map(|raw| raw.contains("testLocalization:b=yes"))
            .unwrap_or(false)
    } else {
        false
    };

    let lang_vromfs_blake3 = if has_lang_vromfs {
        hash_file_blake3(&vromfs_path).ok()
    } else {
        None
    };

    let detected_version = detect_version_string(path);
    let update_in_progress = is_update_in_progress(path, launcher);

    Ok(DetectedInstallation {
        path: path.to_path_buf(),
        launcher,
        has_config_blk,
        has_lang_vromfs,
        has_lang_dir,
        custom_localization_enabled,
        detected_version,
        lang_vromfs_blake3,
        update_in_progress,
    })
}

pub fn is_valid_wt_root(path: &Path) -> bool {
    if !path.is_dir() {
        return false;
    }
    // Exige pelo menos `lang.vromfs.bin` ou (`config.blk` + executável/yup) para evitar falsos positivos
    // como `AppData\Local\WarThunder` contendo apenas cache `downloads/`.
    path.join("lang.vromfs.bin").is_file()
        || (path.join("config.blk").is_file()
            && (path.join("warthunder.yup").is_file()
                || path.join("win64").join("aces.exe").is_file()
                || path.join("aces.exe").is_file()))
}

/// Identifica a versão instalada lendo `content/pkg_main.ver` ou `warthunder.yup` (somente leitura).
pub fn detect_version_string(wt_root: &Path) -> Option<String> {
    let pkg_ver = wt_root.join("content").join("pkg_main.ver");
    if let Ok(raw) = fs::read_to_string(&pkg_ver) {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }

    // Fallback: busca padrão "2.XX.X.XX" nos primeiros bytes de `warthunder.yup`
    let yup_path = wt_root.join("warthunder.yup");
    if let Ok(bytes) = fs::read(&yup_path) {
        let slice = &bytes[..bytes.len().min(65_536)];
        let lossy = String::from_utf8_lossy(slice);
        if let Some(pos) = lossy.find("version") {
            let tail = &lossy[pos..lossy.len().min(pos + 64)];
            for token in tail.split(|c: char| !(c.is_ascii_digit() || c == '.')) {
                if token.matches('.').count() == 3 && token.len() >= 7 {
                    return Some(token.to_string());
                }
            }
        }
    }

    None
}

/// Verifica de forma passiva se há atualização em curso (Steam StateFlags ou `.yup.update`).
pub fn is_update_in_progress(wt_root: &Path, launcher: LauncherKind) -> bool {
    if wt_root.join("warthunder.yup.update").exists() {
        return true;
    }

    if launcher == LauncherKind::Steam {
        if let Some(steamapps) = wt_root.parent().and_then(|p| p.parent()) {
            let manifest = steamapps.join("appmanifest_236390.acf");
            if let Ok(raw) = fs::read_to_string(&manifest) {
                for line in raw.lines() {
                    if line.contains("\"StateFlags\"") {
                        // StateFlags "4" = Fully Installed (idle). Qualquer outro valor indica download/update.
                        return !line.contains("\"4\"");
                    }
                }
            }
        }
    }

    false
}

/// Verifica passivamente (sem abrir handles de processo nem tocar em memória) se o War Thunder
/// ou o BattlEye estão em execução no Windows, sem piscar janela de console (CREATE_NO_WINDOW).
pub fn is_game_running() -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        let output = Command::new("tasklist")
            .args(["/NH", "/FO", "CSV"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        if let Ok(out) = output {
            let stdout = String::from_utf8_lossy(&out.stdout).to_ascii_lowercase();
            return stdout.contains("\"aces.exe\"")
                || stdout.contains("\"launcher.exe\"")
                || stdout.contains("\"beac_wt_mlauncher.exe\"");
        }
        false
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

fn default_steam_roots() -> Vec<PathBuf> {
    let mut roots = vec![
        PathBuf::from(r"C:\Program Files (x86)\Steam"),
        PathBuf::from(r"C:\Program Files\Steam"),
    ];
    if let Ok(pf86) = std::env::var("ProgramFiles(x86)") {
        let p = PathBuf::from(pf86).join("Steam");
        if !roots.contains(&p) {
            roots.push(p);
        }
    }
    roots
}

/// Parse simples e resiliente de `steamapps/libraryfolders.vdf` para descobrir pastas Steam em outros discos (D:, E:, etc.).
pub fn parse_steam_library_folders(steam_root: &Path) -> Vec<PathBuf> {
    let mut libs = vec![steam_root.to_path_buf()];
    let vdf_path = steam_root.join("steamapps").join("libraryfolders.vdf");
    let raw = match fs::read_to_string(&vdf_path) {
        Ok(r) => r,
        Err(_) => return libs,
    };

    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("\"path\"") {
            if let Some(start) = rest.find('"') {
                let after = &rest[start + 1..];
                if let Some(end) = after.find('"') {
                    let unescaped = after[..end].replace("\\\\", "\\");
                    let p = PathBuf::from(unescaped);
                    if !libs.contains(&p) {
                        libs.push(p);
                    }
                }
            }
        }
    }

    libs
}
