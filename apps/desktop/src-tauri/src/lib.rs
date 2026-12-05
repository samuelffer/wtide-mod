use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use wtlm_core::catalog::{discover_units_from_csv, AircraftEntry, AircraftPreset};
use wtlm_core::detector::{
    detect_installations, inspect_installation, is_game_running, DetectedInstallation, LauncherKind,
};
use wtlm_core::engine::{preview_changes, AutoSyncEngine, DiffPreviewItem, SyncOptions};
use wtlm_core::parser::{ensure_test_localization_in_config_blk, DagorCsv, OVERRIDE_FILENAME};
use wtlm_core::provider::{LocalVromfsProvider, LocalizationProvider};
use wtlm_core::storage::{atomic_write_bytes, JsonVault, SyncLogEntry, UserProfile};

#[derive(Debug, Serialize)]
pub struct DetectionResponse {
    pub installations: Vec<DetectedInstallation>,
    pub game_running: bool,
}

#[derive(Debug, Serialize)]
pub struct WorkspacePayload {
    pub installation: DetectedInstallation,
    pub aircraft: Vec<AircraftEntry>,
    pub profile: UserProfile,
    pub mod_active: bool,
    pub needs_sync: bool,
    pub last_synced_version: Option<String>,
    pub game_running: bool,
    pub recent_logs: Vec<SyncLogEntry>,
    pub backup_count: usize,
    pub vault_path: String,
    pub vromfs_hash_short: String,
}

#[derive(Debug, Serialize)]
pub struct SyncResponse {
    pub from_version: Option<String>,
    pub to_version: String,
    pub aircraft_total: usize,
    pub new_aircraft: Vec<String>,
    pub vanilla_conflicts: Vec<String>,
    pub orphaned_overrides: Vec<String>,
    pub override_keys_written: usize,
    pub duration_ms: u128,
}

#[derive(Debug, Deserialize)]
pub struct PathRequest {
    pub wt_root: String,
}

fn default_vault_dir() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        PathBuf::from(appdata).join("WTLM")
    } else {
        PathBuf::from(".wtlm_data")
    }
}

fn open_vault() -> Result<JsonVault, String> {
    JsonVault::open(default_vault_dir()).map_err(|e| e.to_string())
}

fn load_or_create_profile(vault: &JsonVault) -> Result<UserProfile, String> {
    match vault.load_profile("default") {
        Ok(p) => Ok(p),
        Err(_) => {
            let p = UserProfile::new("default", "Main Profile", AircraftPreset::FullDesignation);
            vault.save_profile(&p).map_err(|e| e.to_string())?;
            Ok(p)
        }
    }
}

fn read_recent_logs(vault: &JsonVault) -> Vec<SyncLogEntry> {
    let raw = match fs::read_to_string(vault.sync_log_path()) {
        Ok(s) => s,
        Err(_) => return Vec::new(),
    };
    let mut logs: Vec<SyncLogEntry> = raw
        .lines()
        .filter_map(|line| serde_json::from_str::<SyncLogEntry>(line).ok())
        .collect();
    logs.reverse();
    logs.truncate(20);
    logs
}

fn count_backups(vault: &JsonVault) -> usize {
    let bkp_dir = vault.root().join("backups");
    fs::read_dir(bkp_dir)
        .map(|it| it.filter_map(|e| e.ok()).filter(|e| e.path().is_dir()).count())
        .unwrap_or(0)
}

#[tauri::command]
async fn detect_game_installations() -> Result<DetectionResponse, String> {
    tauri::async_runtime::spawn_blocking(|| DetectionResponse {
        installations: detect_installations(),
        game_running: is_game_running(),
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_workspace(wt_root: String) -> Result<WorkspacePayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = Path::new(&wt_root);
        let installation =
            inspect_installation(root, LauncherKind::Custom).map_err(|e| e.to_string())?;
        let vault = open_vault()?;
        let config = vault.load_config().map_err(|e| e.to_string())?;
        let profile = load_or_create_profile(&vault)?;

        let provider = LocalVromfsProvider {
            wt_root: root.to_path_buf(),
            metadata: Vec::new(),
        };
        let bundle = provider.fetch_vanilla().map_err(|e| e.to_string())?;
        let units_raw = bundle
            .files
            .get("units.csv")
            .ok_or_else(|| "units.csv not found in lang.vromfs.bin".to_string())?;
        let units_csv = DagorCsv::parse(units_raw).map_err(|e| e.to_string())?;
        let catalog = discover_units_from_csv(&units_csv, &config.primary_language_column);

        let mod_active = installation.custom_localization_enabled
            && installation.has_lang_dir
            && root.join("lang").join(OVERRIDE_FILENAME).is_file();

        let current_vanilla_blake3 = bundle.content_blake3();
        let version_changed =
            config.last_synced_version.as_deref() != Some(bundle.version.as_str());
        let content_changed =
            config.last_vanilla_blake3.as_deref() != Some(current_vanilla_blake3.as_str());
        let needs_sync = mod_active && (version_changed || content_changed);

        let vromfs_hash_short = installation
            .lang_vromfs_blake3
            .as_deref()
            .map(|h| h.chars().take(12).collect())
            .unwrap_or_else(|| "unavailable".into());

        Ok(WorkspacePayload {
            installation,
            aircraft: catalog.into_values().collect(),
            profile,
            mod_active,
            needs_sync,
            last_synced_version: config.last_synced_version,
            game_running: is_game_running(),
            recent_logs: read_recent_logs(&vault),
            backup_count: count_backups(&vault),
            vault_path: vault.root().to_string_lossy().to_string(),
            vromfs_hash_short,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn save_user_profile(profile: UserProfile) -> Result<(), String> {
    let vault = open_vault()?;
    vault.save_profile(&profile).map_err(|e| e.to_string())
}

#[tauri::command]
async fn preview_sync(wt_root: String, profile: UserProfile) -> Result<Vec<DiffPreviewItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = Path::new(&wt_root);
        let vault = open_vault()?;
        let config = vault.load_config().map_err(|e| e.to_string())?;
        let provider = LocalVromfsProvider {
            wt_root: root.to_path_buf(),
            metadata: Vec::new(),
        };
        let bundle = provider.fetch_vanilla().map_err(|e| e.to_string())?;
        let units_raw = bundle
            .files
            .get("units.csv")
            .ok_or_else(|| "units.csv not found".to_string())?;
        let units_csv = DagorCsv::parse(units_raw).map_err(|e| e.to_string())?;
        let catalog = discover_units_from_csv(&units_csv, &config.primary_language_column);
        Ok(preview_changes(&catalog, &profile))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn apply_sync(wt_root: String, mut profile: UserProfile) -> Result<SyncResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if is_game_running() {
            return Err("Close War Thunder and the Launcher before applying the mod.".into());
        }
        let root = Path::new(&wt_root);
        let info = inspect_installation(root, LauncherKind::Custom).map_err(|e| e.to_string())?;
        if info.update_in_progress {
            return Err("A War Thunder update is currently in progress. Wait for it to finish.".into());
        }

        let vault = open_vault()?;
        let engine = AutoSyncEngine::new(root, &vault).map_err(|e| e.to_string())?;
        let provider = LocalVromfsProvider {
            wt_root: root.to_path_buf(),
            metadata: Vec::new(),
        };
        let report = engine
            .sync_with_provider(&provider, &mut profile, SyncOptions::default())
            .map_err(|e| e.to_string())?;

        Ok(SyncResponse {
            from_version: report.from_version,
            to_version: report.to_version,
            aircraft_total: report.aircraft_total,
            new_aircraft: report.new_aircraft,
            vanilla_conflicts: report.vanilla_conflicts,
            orphaned_overrides: report.orphaned_overrides,
            override_keys_written: report.override_keys_written,
            duration_ms: report.duration_ms,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn restore_original(req: PathRequest) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if is_game_running() {
            return Err("Close War Thunder before restoring the default game files.".into());
        }
        let root = Path::new(&req.wt_root);
        let lang_dir = root.join("lang");
        if lang_dir.exists() {
            fs::remove_dir_all(&lang_dir).map_err(|e| format!("Failed to remove lang/: {}", e))?;
        }
        let cfg_path = root.join("config.blk");
        if cfg_path.exists() {
            let raw = fs::read_to_string(&cfg_path).map_err(|e| e.to_string())?;
            let updated = ensure_test_localization_in_config_blk(&raw, false);
            atomic_write_bytes(&cfg_path, updated.as_bytes()).map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn export_preset_file(profile: UserProfile, dest_path: String) -> Result<(), String> {
    let vault = open_vault()?;
    vault
        .export_profile_json(&profile, Path::new(&dest_path))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn import_preset_file(src_path: String) -> Result<UserProfile, String> {
    let vault = open_vault()?;
    vault
        .import_profile_json(Path::new(&src_path))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only HTTPS URLs are permitted.".into());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("cmd")
            .args(["/c", "start", "", &url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn perform_self_update(download_url: String) -> Result<(), String> {
    if !download_url.starts_with("https://github.com/samuelffer/wtide-mod/") {
        return Err("Untrusted update source URL.".into());
    }

    tauri::async_runtime::spawn_blocking(move || {
        let current_exe =
            std::env::current_exe().map_err(|e| format!("Failed to locate executable: {}", e))?;
        let new_exe = current_exe.with_extension("exe.new");
        let old_exe = current_exe.with_extension("exe.old");

        if new_exe.exists() {
            let _ = fs::remove_file(&new_exe);
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let script = format!(
                "Invoke-WebRequest -Uri '{}' -OutFile '{}' -UseBasicParsing",
                download_url.replace('\'', "''"),
                new_exe.to_string_lossy().replace('\'', "''")
            );
            let status = std::process::Command::new("powershell")
                .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script])
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map_err(|e| format!("Failed to run downloader: {}", e))?;
            if !status.success() {
                return Err("Failed to download update from GitHub.".into());
            }
        }

        let bytes = fs::read(&new_exe)
            .map_err(|e| format!("Downloaded update could not be read: {}", e))?;
        if bytes.len() < 1_000_000 || !bytes.starts_with(b"MZ") {
            let _ = fs::remove_file(&new_exe);
            return Err("Downloaded file is not a valid Windows executable.".into());
        }

        if old_exe.exists() {
            let _ = fs::remove_file(&old_exe);
        }
        fs::rename(&current_exe, &old_exe)
            .map_err(|e| format!("Could not swap running executable: {}", e))?;
        if let Err(e) = fs::rename(&new_exe, &current_exe) {
            let _ = fs::rename(&old_exe, &current_exe);
            return Err(format!("Could not install new executable: {}", e));
        }

        std::process::Command::new(&current_exe)
            .spawn()
            .map_err(|e| format!("Update installed, failed to relaunch: {}", e))?;
        std::process::exit(0);
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if let Ok(exe) = std::env::current_exe() {
        let old = exe.with_extension("exe.old");
        if old.exists() {
            let _ = fs::remove_file(old);
        }
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            detect_game_installations,
            load_workspace,
            save_user_profile,
            preview_sync,
            apply_sync,
            restore_original,
            export_preset_file,
            import_preset_file,
            open_external_url,
            perform_self_update,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start WTIDE");
}
