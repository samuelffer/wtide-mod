// crates/wtlm-core/src/engine.rs
use crate::backup::{copy_dir_files, BackupManager};
use crate::catalog::{
    build_aircraft_catalog, discover_units_from_csv, split_wt_prefix_symbol, AircraftEntry,
    AircraftPreset, MarkerSuffix,
};
use crate::error::{io_err, Result, WtlmError};
use crate::parser::{
    ensure_test_localization_in_config_blk, inject_override_into_localization_blk, DagorCsv,
    OVERRIDE_FILENAME,
};
use crate::provider::LocalizationProvider;
use crate::storage::{atomic_write_bytes, now_unix_ms, JsonVault, SyncLogEntry, UserProfile};
use crate::validator::validate_staging_lang_dir;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::time::Instant;

#[derive(Debug, Clone)]
pub struct SyncReport {
    pub from_version: Option<String>,
    pub to_version: String,
    pub backup_id: String,
    pub aircraft_total: usize,
    pub new_aircraft: Vec<String>,
    pub vanilla_conflicts: Vec<String>,
    pub orphaned_overrides: Vec<String>,
    pub override_keys_written: usize,
    pub duration_ms: u128,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct SyncOptions {
    /// Injeta falha artificial durante a fase de commit para validar rollback automático (Passo 9 da PoC).
    pub inject_commit_fault: bool,
}

pub struct AutoSyncEngine<'a> {
    wt_root: &'a Path,
    vault: &'a JsonVault,
    backups: BackupManager,
}

impl<'a> AutoSyncEngine<'a> {
    pub fn new(wt_root: &'a Path, vault: &'a JsonVault) -> Result<Self> {
        let backups = BackupManager::new(vault.root())?;
        Ok(Self {
            wt_root,
            vault,
            backups,
        })
    }

    /// Executa o pipeline transacional completo de sincronização:
    /// 1. Backup prévio -> 2. Fetch Vanilla -> 3. Parse + Catálogo -> 4. Merge & Override CSV em Staging
    /// -> 5. IntegrityValidator -> 6. Commit Atômico (ou Rollback automático em caso de falha).
    pub fn sync_with_provider(
        &self,
        provider: &dyn LocalizationProvider,
        profile: &mut UserProfile,
        opts: SyncOptions,
    ) -> Result<SyncReport> {
        let started = Instant::now();
        let mut config = self.vault.load_config()?;
        let from_version = config.last_synced_version.clone();

        // Passo 1: Snapshot de segurança antes de tocar em qualquer arquivo
        let snapshot = self.backups.create_snapshot(self.wt_root, "pre_sync")?;
        let tx_id = format!("tx_{}", now_unix_ms());
        self.backups.begin_transaction(&tx_id, &snapshot.backup_id)?;

        // Passo 2: Obter Camada Vanilla atualizada
        let bundle = provider.fetch_vanilla()?;
        let units_raw = bundle
            .files
            .get("units.csv")
            .ok_or_else(|| WtlmError::Provider("units.csv ausente no bundle Vanilla".into()))?;
        let loc_blk_raw = bundle.files.get("localization.blk").ok_or_else(|| {
            WtlmError::Provider("localization.blk ausente no bundle Vanilla".into())
        })?;

        // Passo 3: Parse estrito do CSV e construção do catálogo semântico de aeronaves
        let units_csv = DagorCsv::parse(units_raw)?;
        let catalog = if bundle.metadata.is_empty() {
            discover_units_from_csv(&units_csv, &config.primary_language_column)
        } else {
            build_aircraft_catalog(&units_csv, &bundle.metadata, &config.primary_language_column)
        };

        // Detectar novas aeronaves comparando com cache anterior (se existir)
        let prev_ids = self.load_cached_aircraft_ids()?;
        let new_aircraft: Vec<String> = if prev_ids.is_empty() {
            Vec::new()
        } else {
            catalog
                .keys()
                .filter(|id| !prev_ids.contains(id))
                .cloned()
                .collect()
        };

        // Passo 4: Merge Engine + Override Manager (gerar zz_wtlm_overrides.csv em staging isolado)
        let (override_csv, vanilla_conflicts, orphaned_overrides) = build_override_csv(
            &units_csv,
            &catalog,
            profile,
            &config.primary_language_column,
            config.apply_all_language_columns,
        )?;

        let fast_override_only = !opts.inject_commit_fault
            && from_version.as_deref() == Some(bundle.version.as_str())
            && self.wt_root.join("lang").join("units.csv").is_file();

        let staging_dir = self.vault.root().join("staging").join(&tx_id);
        let staging_lang = staging_dir.join("lang");
        fs::create_dir_all(&staging_lang).map_err(|e| io_err("criar staging/lang", e))?;

        let updated_blk = inject_override_into_localization_blk(loc_blk_raw, OVERRIDE_FILENAME)?;
        let override_serialized = override_csv.serialize();

        if fast_override_only {
            // Caminho rápido (< 30 ms): a base Vanilla da mesma versão já está em <WT_ROOT>/lang/,
            // atualiza apenas localization.blk, zz_wtlm_overrides.csv e config.blk.
            let target_lang = self.wt_root.join("lang");
            atomic_write_bytes(&target_lang.join("localization.blk"), updated_blk.as_bytes())?;
            atomic_write_bytes(
                &target_lang.join(OVERRIDE_FILENAME),
                override_serialized.as_bytes(),
            )?;

            let cfg_path = self.wt_root.join("config.blk");
            let existing_cfg = if cfg_path.exists() {
                fs::read_to_string(&cfg_path).map_err(|e| io_err("ler config.blk", e))?
            } else {
                String::new()
            };
            let updated_cfg = ensure_test_localization_in_config_blk(&existing_cfg, true);
            atomic_write_bytes(&cfg_path, updated_cfg.as_bytes())?;
        } else {
            // Extração completa (primeira ativação ou nova versão do War Thunder detectada!)
            for (filename, content) in &bundle.files {
                if filename == "localization.blk" {
                    atomic_write_bytes(&staging_lang.join(filename), updated_blk.as_bytes())?;
                } else {
                    atomic_write_bytes(&staging_lang.join(filename), content.as_bytes())?;
                }
            }
            atomic_write_bytes(
                &staging_lang.join(OVERRIDE_FILENAME),
                override_serialized.as_bytes(),
            )?;

            // Passo 5: Integrity Validator (pré-voo obrigatório antes de tocar no <WT_ROOT>)
            let _validation = validate_staging_lang_dir(&staging_lang, OVERRIDE_FILENAME)?;

            // Passo 6: Commit Transacional com Rollback garantido em qualquer falha
            let commit_result =
                self.commit_staging_to_wt_root(&staging_lang, opts.inject_commit_fault);
            if let Err(err) = commit_result {
                self.backups
                    .restore_snapshot(self.wt_root, &snapshot.backup_id)?;
                let _ = fs::remove_dir_all(&staging_dir);
                return Err(err);
            }
        }

        let override_count = override_csv.rows.len();

        // Persistir perfil atualizado (com marcações de órfãos/conflitos) e config no cofre JSON externo
        profile.updated_at_ms = now_unix_ms();
        self.vault.save_profile(profile)?;

        config.last_synced_version = Some(bundle.version.clone());
        config.last_vanilla_blake3 = Some(bundle.content_blake3());
        self.vault.save_config(&config)?;
        self.save_cached_aircraft_ids(&catalog)?;

        self.backups.complete_transaction()?;
        let _ = fs::remove_dir_all(&staging_dir);

        let duration_ms = started.elapsed().as_millis();

        let log_entry = SyncLogEntry {
            timestamp_ms: now_unix_ms(),
            from_version: from_version.clone(),
            to_version: bundle.version.clone(),
            provider_used: bundle.source_name.clone(),
            new_aircraft_detected: new_aircraft.clone(),
            vanilla_changed_conflicts: vanilla_conflicts.clone(),
            orphaned_overrides: orphaned_overrides.clone(),
            applied_override_keys: override_count,
            duration_ms,
            status: "success".into(),
        };
        self.vault.append_sync_log(&log_entry)?;

        Ok(SyncReport {
            from_version,
            to_version: bundle.version,
            backup_id: snapshot.backup_id,
            aircraft_total: catalog.len(),
            new_aircraft,
            vanilla_conflicts,
            orphaned_overrides,
            override_keys_written: override_count,
            duration_ms,
        })
    }

    /// Restaura a instalação ao estado 100% original de fábrica (remove `lang/` e desativa `testLocalization:b=no`).
    pub fn restore_factory_vanilla(&self, initial_backup_id: &str) -> Result<()> {
        self.backups
            .restore_snapshot(self.wt_root, initial_backup_id)?;
        Ok(())
    }

    fn commit_staging_to_wt_root(
        &self,
        staging_lang: &Path,
        inject_fault: bool,
    ) -> Result<()> {
        let target_lang = self.wt_root.join("lang");
        if target_lang.exists() {
            fs::remove_dir_all(&target_lang)
                .map_err(|e| io_err("limpar lang/ antes do commit", e))?;
        }
        copy_dir_files(staging_lang, &target_lang)?;

        if inject_fault {
            // Simula corrupção ou falha de I/O no meio do commit antes de concluir config.blk
            fs::write(target_lang.join("units.csv"), b"CORRUPTED_PARTIAL_WRITE")
                .map_err(|e| io_err("simular corrupção", e))?;
            return Err(WtlmError::InjectedFault(
                "Erro simulado de permissão/I/O durante commit em <WT_ROOT>".into(),
            ));
        }

        // Atualizar config.blk garantindo testLocalization:b=yes preservando demais configurações
        let cfg_path = self.wt_root.join("config.blk");
        let existing_cfg = if cfg_path.exists() {
            fs::read_to_string(&cfg_path).map_err(|e| io_err("ler config.blk", e))?
        } else {
            String::new()
        };
        let updated_cfg = ensure_test_localization_in_config_blk(&existing_cfg, true);
        atomic_write_bytes(&cfg_path, updated_cfg.as_bytes())?;

        Ok(())
    }

    fn cached_ids_path(&self) -> std::path::PathBuf {
        self.vault.root().join("vanilla_aircraft_ids.json")
    }

    fn load_cached_aircraft_ids(&self) -> Result<Vec<String>> {
        let path = self.cached_ids_path();
        if !path.exists() {
            return Ok(Vec::new());
        }
        let raw = fs::read_to_string(&path).map_err(|e| io_err("ler cache de IDs", e))?;
        Ok(serde_json::from_str(&raw)?)
    }

    fn save_cached_aircraft_ids(&self, catalog: &BTreeMap<String, AircraftEntry>) -> Result<()> {
        let ids: Vec<&String> = catalog.keys().collect();
        atomic_write_bytes(&self.cached_ids_path(), &serde_json::to_vec_pretty(&ids)?)
    }
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct DiffPreviewItem {
    pub unit_id: String,
    pub suffix: String,
    pub before: String,
    pub after: String,
}

/// Gera uma pré-visualização limpa ("Antes -> Depois") sem caracteres quebrados de fonte do jogo.
pub fn preview_changes(
    catalog: &BTreeMap<String, AircraftEntry>,
    profile: &UserProfile,
) -> Vec<DiffPreviewItem> {
    let mut diffs = Vec::new();
    for (unit_id, aircraft) in catalog {
        let manual = profile.manual_overrides.get(unit_id);
        for suffix in MarkerSuffix::all() {
            let before = aircraft.vanilla_for(suffix);
            let manual_val = manual.and_then(|m| match suffix {
                MarkerSuffix::Shop => m.shop.as_ref(),
                MarkerSuffix::Short0 => m.short_0.as_ref(),
                MarkerSuffix::Medium1 => m.medium_1.as_ref(),
                MarkerSuffix::Reduced2 => m.reduced_2.as_ref(),
            });
            let preset = profile.preset_for(aircraft.category);
            let after = if let Some(custom) = manual_val {
                custom.clone()
            } else if preset != AircraftPreset::Vanilla {
                aircraft.compute_preset_label(preset, suffix)
            } else {
                before.to_string()
            };

            let (_, before_clean) = split_wt_prefix_symbol(before);
            let (_, after_clean) = split_wt_prefix_symbol(&after);

            if after_clean != before_clean {
                diffs.push(DiffPreviewItem {
                    unit_id: unit_id.clone(),
                    suffix: suffix.as_str().to_string(),
                    before: before_clean,
                    after: after_clean,
                });
            }
        }
    }
    diffs
}

fn build_override_csv(
    vanilla_csv: &DagorCsv,
    catalog: &BTreeMap<String, AircraftEntry>,
    profile: &mut UserProfile,
    primary_lang_col: &str,
    apply_all_languages: bool,
) -> Result<(DagorCsv, Vec<String>, Vec<String>)> {
    let mut override_csv = DagorCsv::new_empty_with_headers(vanilla_csv.headers.clone());
    let lang_cols = vanilla_csv.language_columns();
    let primary_idx = vanilla_csv.column_index(primary_lang_col);

    let mut vanilla_conflicts = Vec::new();
    let mut orphaned_overrides = Vec::new();

    // 1. Verificar conflitos (nome oficial mudou na nova versão) e órfãos (ID removido do jogo)
    for (unit_id, entry) in profile.manual_overrides.iter_mut() {
        if let Some(aircraft) = catalog.get(unit_id) {
            entry.orphaned_in_game = false;
            if let Some(prev_vanilla) = &entry.last_seen_vanilla_0 {
                if prev_vanilla != &aircraft.vanilla_0 {
                    vanilla_conflicts.push(format!(
                        "{}: '{}' -> '{}'",
                        unit_id, prev_vanilla, aircraft.vanilla_0
                    ));
                }
            }
            entry.last_seen_vanilla_0 = Some(aircraft.vanilla_0.clone());
        } else {
            // Preserva a preferência no cofre JSON do usuário, mas não injeta lixo no CSV!
            entry.orphaned_in_game = true;
            orphaned_overrides.push(unit_id.clone());
        }
    }

    // 2. Resolver hierarquia: Edição Individual Manual > Preset Global > Vanilla
    for (unit_id, aircraft) in catalog {
        let manual = profile.manual_overrides.get(unit_id);

        for suffix in MarkerSuffix::all() {
            let full_key = format!("{}{}", unit_id, suffix.as_str());
            if !vanilla_csv.contains_key(&full_key) {
                continue;
            }

            let manual_val = manual.and_then(|m| match suffix {
                MarkerSuffix::Shop => m.shop.as_ref(),
                MarkerSuffix::Short0 => m.short_0.as_ref(),
                MarkerSuffix::Medium1 => m.medium_1.as_ref(),
                MarkerSuffix::Reduced2 => m.reduced_2.as_ref(),
            });

            let preset = profile.preset_for(aircraft.category);
            let resolved_label = if let Some(custom) = manual_val {
                custom.clone()
            } else if preset != AircraftPreset::Vanilla {
                aircraft.compute_preset_label(preset, suffix)
            } else {
                continue;
            };

            // Só escreve no arquivo de override se diferir do valor Vanilla original
            if resolved_label == aircraft.vanilla_for(suffix) && manual_val.is_none() {
                continue;
            }

            let mut row_fields = vec![String::new(); vanilla_csv.headers.len()];
            row_fields[0] = full_key;

            if apply_all_languages {
                for (col_idx, _) in &lang_cols {
                    row_fields[*col_idx] = resolved_label.clone();
                }
            } else if let Some(idx) = primary_idx {
                row_fields[idx] = resolved_label;
            }

            override_csv.upsert_row(row_fields)?;
        }
    }

    Ok((override_csv, vanilla_conflicts, orphaned_overrides))
}
