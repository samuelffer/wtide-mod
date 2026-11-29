// crates/wtlm-core/src/backup.rs
use crate::error::{io_err, Result, WtlmError};
use crate::storage::{atomic_write_bytes, now_unix_ms};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static SNAP_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupManifest {
    pub backup_id: String,
    pub created_at_ms: u128,
    pub had_lang_dir: bool,
    pub config_blk_hash: Option<String>,
    pub lang_hashes: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransactionJournal {
    pub tx_id: String,
    pub backup_id: String,
    pub in_progress: bool,
    pub started_at_ms: u128,
}

/// Calcula hash BLAKE3 determinístico de um único arquivo.
pub fn hash_file_blake3(path: &Path) -> Result<String> {
    let bytes = fs::read(path).map_err(|e| io_err(format!("hash {:?}", path), e))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

/// Calcula mapa determinístico `<nome_arquivo> -> BLAKE3` de todos os arquivos em um diretório.
pub fn hash_directory_blake3(dir: &Path) -> Result<BTreeMap<String, String>> {
    let mut map = BTreeMap::new();
    if !dir.exists() {
        return Ok(map);
    }
    for entry in fs::read_dir(dir).map_err(|e| io_err("listar diretório para hash", e))? {
        let entry = entry.map_err(|e| io_err("ler entrada de diretório", e))?;
        let path = entry.path();
        if path.is_file() {
            let name = entry.file_name().to_string_lossy().to_string();
            map.insert(name, hash_file_blake3(&path)?);
        }
    }
    Ok(map)
}

pub struct BackupManager {
    backups_root: PathBuf,
    journal_path: PathBuf,
}

impl BackupManager {
    pub fn new(app_data_root: &Path) -> Result<Self> {
        let backups_root = app_data_root.join("backups");
        fs::create_dir_all(&backups_root).map_err(|e| io_err("criar diretório de backups", e))?;
        Ok(Self {
            backups_root,
            journal_path: app_data_root.join("tx_journal.json"),
        })
    }

    /// Cria snapshot completo de `config.blk` e da pasta `lang/` antes de qualquer operação.
    pub fn create_snapshot(&self, wt_root: &Path, label: &str) -> Result<BackupManifest> {
        let now = now_unix_ms();
        let seq = SNAP_SEQ.fetch_add(1, Ordering::Relaxed);
        let backup_id = format!("{}_{}_{}", now, seq, label);
        let snap_dir = self.backups_root.join(&backup_id);
        let snap_lang = snap_dir.join("lang");
        fs::create_dir_all(&snap_dir).map_err(|e| io_err("criar diretório snapshot", e))?;

        let cfg_src = wt_root.join("config.blk");
        let config_blk_hash = if cfg_src.exists() {
            fs::copy(&cfg_src, snap_dir.join("config.blk"))
                .map_err(|e| io_err("copiar config.blk para backup", e))?;
            Some(hash_file_blake3(&cfg_src)?)
        } else {
            None
        };

        let lang_src = wt_root.join("lang");
        let had_lang_dir = lang_src.exists();
        let lang_hashes = if had_lang_dir {
            copy_dir_files(&lang_src, &snap_lang)?;
            hash_directory_blake3(&lang_src)?
        } else {
            BTreeMap::new()
        };

        let manifest = BackupManifest {
            backup_id: backup_id.clone(),
            created_at_ms: now,
            had_lang_dir,
            config_blk_hash,
            lang_hashes,
        };

        let manifest_bytes = serde_json::to_vec_pretty(&manifest)?;
        atomic_write_bytes(&snap_dir.join("manifest.json"), &manifest_bytes)?;
        Ok(manifest)
    }

    pub fn begin_transaction(&self, tx_id: &str, backup_id: &str) -> Result<()> {
        let journal = TransactionJournal {
            tx_id: tx_id.to_string(),
            backup_id: backup_id.to_string(),
            in_progress: true,
            started_at_ms: now_unix_ms(),
        };
        atomic_write_bytes(&self.journal_path, &serde_json::to_vec_pretty(&journal)?)
    }

    pub fn complete_transaction(&self) -> Result<()> {
        if self.journal_path.exists() {
            fs::remove_file(&self.journal_path)
                .map_err(|e| io_err("limpar journal transacional", e))?;
        }
        Ok(())
    }

    /// Restaura um snapshot específico no `<WT_ROOT>` de forma limpa.
    pub fn restore_snapshot(&self, wt_root: &Path, backup_id: &str) -> Result<BackupManifest> {
        let snap_dir = self.backups_root.join(backup_id);
        let manifest_path = snap_dir.join("manifest.json");
        if !manifest_path.exists() {
            return Err(WtlmError::Recovery(format!(
                "Snapshot '{}' não encontrado",
                backup_id
            )));
        }

        let raw = fs::read_to_string(&manifest_path)
            .map_err(|e| io_err("ler manifest.json do backup", e))?;
        let manifest: BackupManifest = serde_json::from_str(&raw)?;

        // Restaurar config.blk
        let snap_cfg = snap_dir.join("config.blk");
        if snap_cfg.exists() {
            let bytes = fs::read(&snap_cfg).map_err(|e| io_err("ler backup config.blk", e))?;
            atomic_write_bytes(&wt_root.join("config.blk"), &bytes)?;
        }

        // Restaurar pasta lang/
        let target_lang = wt_root.join("lang");
        if target_lang.exists() {
            fs::remove_dir_all(&target_lang)
                .map_err(|e| io_err("limpar lang/ durante rollback", e))?;
        }

        if manifest.had_lang_dir {
            copy_dir_files(&snap_dir.join("lang"), &target_lang)?;
        }

        self.complete_transaction()?;
        Ok(manifest)
    }
}

pub fn copy_dir_files(src: &Path, dst: &Path) -> Result<()> {
    fs::create_dir_all(dst).map_err(|e| io_err("criar diretório destino", e))?;
    if !src.exists() {
        return Ok(());
    }
    for entry in fs::read_dir(src).map_err(|e| io_err("ler diretório origem", e))? {
        let entry = entry.map_err(|e| io_err("ler item de diretório", e))?;
        let path = entry.path();
        if path.is_file() {
            let dst_file = dst.join(entry.file_name());
            fs::copy(&path, &dst_file)
                .map_err(|e| io_err(format!("copiar {:?}", entry.file_name()), e))?;
        }
    }
    Ok(())
}
