// crates/wtlm-core/src/storage.rs
use crate::catalog::{AircraftPreset, VehicleCategory};
use crate::error::{io_err, Result};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_unix_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub schema_version: u32,
    pub active_profile: String,
    pub last_synced_version: Option<String>,
    pub last_vanilla_blake3: Option<String>,
    pub apply_all_language_columns: bool,
    pub primary_language_column: String,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            schema_version: 1,
            active_profile: "default".into(),
            last_synced_version: None,
            last_vanilla_blake3: None,
            apply_all_language_columns: true,
            primary_language_column: "<English>".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UnitOverrideEntry {
    pub shop: Option<String>,
    pub short_0: Option<String>,
    pub medium_1: Option<String>,
    pub reduced_2: Option<String>,
    /// Último valor Vanilla visto para detectar quando a Gaijin altera oficialmente o nome base.
    pub last_seen_vanilla_0: Option<String>,
    pub orphaned_in_game: bool,
}

impl UnitOverrideEntry {
    pub fn unified(label: impl Into<String>, vanilla_0: Option<String>) -> Self {
        let s = label.into();
        Self {
            shop: Some(s.clone()),
            short_0: Some(s.clone()),
            medium_1: Some(s.clone()),
            reduced_2: Some(s),
            last_seen_vanilla_0: vanilla_0,
            orphaned_in_game: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserProfile {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    pub global_aircraft_preset: AircraftPreset,
    #[serde(default)]
    pub helicopter_preset: Option<AircraftPreset>,
    #[serde(default)]
    pub ground_preset: Option<AircraftPreset>,
    /// Chave estável: `base_unit_id` (ex.: `f_16c_block_50`), jamais número de linha!
    pub manual_overrides: BTreeMap<String, UnitOverrideEntry>,
    pub updated_at_ms: u128,
}

impl UserProfile {
    pub fn new(id: impl Into<String>, name: impl Into<String>, preset: AircraftPreset) -> Self {
        Self {
            schema_version: 1,
            id: id.into(),
            name: name.into(),
            global_aircraft_preset: preset,
            helicopter_preset: None,
            ground_preset: None,
            manual_overrides: BTreeMap::new(),
            updated_at_ms: now_unix_ms(),
        }
    }

    pub fn preset_for(&self, category: VehicleCategory) -> AircraftPreset {
        match category {
            VehicleCategory::Helicopter => {
                self.helicopter_preset.unwrap_or(self.global_aircraft_preset)
            }
            VehicleCategory::Ground => self.ground_preset.unwrap_or(self.global_aircraft_preset),
            _ => self.global_aircraft_preset,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncLogEntry {
    pub timestamp_ms: u128,
    pub from_version: Option<String>,
    pub to_version: String,
    pub provider_used: String,
    pub new_aircraft_detected: Vec<String>,
    pub vanilla_changed_conflicts: Vec<String>,
    pub orphaned_overrides: Vec<String>,
    pub applied_override_keys: usize,
    pub duration_ms: u128,
    pub status: String,
}

/// Repositório JSON externo com escrita atômica (`temp` -> `sync_all` -> `rename`).
pub struct JsonVault {
    root: PathBuf,
}

impl JsonVault {
    pub fn open(root: impl AsRef<Path>) -> Result<Self> {
        let root = root.as_ref().to_path_buf();
        fs::create_dir_all(root.join("profiles"))
            .map_err(|e| io_err("criar diretório do cofre JSON", e))?;
        Ok(Self { root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn config_path(&self) -> PathBuf {
        self.root.join("config.json")
    }

    pub fn profile_path(&self, profile_id: &str) -> PathBuf {
        self.root
            .join("profiles")
            .join(format!("{}.json", profile_id))
    }

    pub fn sync_log_path(&self) -> PathBuf {
        self.root.join("sync_logs.jsonl")
    }

    pub fn load_config(&self) -> Result<AppConfig> {
        let path = self.config_path();
        if !path.exists() {
            return Ok(AppConfig::default());
        }
        let raw = fs::read_to_string(&path).map_err(|e| io_err("ler config.json", e))?;
        Ok(serde_json::from_str(&raw)?)
    }

    pub fn save_config(&self, cfg: &AppConfig) -> Result<()> {
        let content = serde_json::to_string_pretty(cfg)?;
        atomic_write_bytes(&self.config_path(), content.as_bytes())
    }

    pub fn load_profile(&self, profile_id: &str) -> Result<UserProfile> {
        let path = self.profile_path(profile_id);
        let raw = fs::read_to_string(&path)
            .map_err(|e| io_err(format!("ler perfil {}", profile_id), e))?;
        Ok(serde_json::from_str(&raw)?)
    }

    pub fn save_profile(&self, profile: &UserProfile) -> Result<()> {
        let content = serde_json::to_string_pretty(profile)?;
        atomic_write_bytes(&self.profile_path(&profile.id), content.as_bytes())
    }

    pub fn append_sync_log(&self, entry: &SyncLogEntry) -> Result<()> {
        let line = serde_json::to_string(entry)?;
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.sync_log_path())
            .map_err(|e| io_err("abrir sync_logs.jsonl", e))?;
        writeln!(file, "{}", line).map_err(|e| io_err("escrever sync_logs.jsonl", e))?;
        file.sync_all()
            .map_err(|e| io_err("fsync sync_logs.jsonl", e))?;
        Ok(())
    }

    pub fn export_profile_json(&self, profile: &UserProfile, dest: &Path) -> Result<()> {
        let content = serde_json::to_string_pretty(profile)?;
        atomic_write_bytes(dest, content.as_bytes())
    }

    pub fn import_profile_json(&self, src: &Path) -> Result<UserProfile> {
        let raw = fs::read_to_string(src).map_err(|e| io_err("ler preset JSON", e))?;
        let profile: UserProfile = serde_json::from_str(&raw)?;
        self.save_profile(&profile)?;
        Ok(profile)
    }
}

/// Escrita atômica segura: grava em `.tmp`, faz `sync_all()` no disco e substitui o destino.
pub fn atomic_write_bytes(dest: &Path, bytes: &[u8]) -> Result<()> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| io_err("criar diretório pai", e))?;
    }
    let tmp_name = format!(
        ".{}.tmp",
        dest.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("wtlm")
    );
    let tmp_path = dest.with_file_name(tmp_name);

    {
        let mut file = fs::File::create(&tmp_path).map_err(|e| io_err("criar arquivo tmp", e))?;
        file.write_all(bytes)
            .map_err(|e| io_err("escrever bytes tmp", e))?;
        file.sync_all().map_err(|e| io_err("fsync tmp", e))?;
    }

    // No Windows, `fs::rename` pode falhar se o destino já existir em alguns cenários;
    // usar cópia limpa / remoção controlada dentro do mesmo volume garante substituição segura.
    if dest.exists() {
        fs::remove_file(dest).map_err(|e| io_err("substituir destino existente", e))?;
    }
    fs::rename(&tmp_path, dest).map_err(|e| io_err("renomear tmp para destino", e))?;
    Ok(())
}
