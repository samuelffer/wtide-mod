// crates/wtlm-core/src/provider.rs
use crate::catalog::{AircraftRole, UnitMetadata, VehicleCategory};
use crate::error::{io_err, Result, WtlmError};
use crate::vromfs::read_vromfs_readonly;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static SANDBOX_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Diretório temporário RAII em pure-Rust std (limpa automaticamente ao sair de escopo).
pub struct TempSandbox {
    path: PathBuf,
}

impl TempSandbox {
    pub fn new(prefix: &str) -> Result<Self> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = SANDBOX_COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "wtlm_{}_{}_{}_{}",
            prefix,
            std::process::id(),
            nanos,
            seq
        ));
        fs::create_dir_all(&path).map_err(|e| io_err("criar TempSandbox", e))?;
        Ok(Self { path })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempSandbox {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

#[derive(Debug, Clone)]
pub struct VanillaBundle {
    pub version: String,
    pub source_name: String,
    /// Mapa `<arquivo>` (ex.: `units.csv`, `localization.blk`, `menu.csv`) -> conteúdo UTF-8 sem BOM.
    pub files: BTreeMap<String, String>,
    pub metadata: Vec<UnitMetadata>,
}

impl VanillaBundle {
    pub fn content_blake3(&self) -> String {
        let mut hasher = blake3::Hasher::new();
        hasher.update(self.version.as_bytes());
        for (name, content) in &self.files {
            hasher.update(name.as_bytes());
            hasher.update(content.as_bytes());
        }
        hasher.finalize().to_hex().to_string()
    }
}

/// Trait plugável da Fase 4 (Decisão 3A):
/// Permite encadear LocalVromfsProvider (offline read-only) -> fallback assistido sem acoplar à UI.
pub trait LocalizationProvider {
    fn name(&self) -> &'static str;
    fn fetch_vanilla(&self) -> Result<VanillaBundle>;
}

/// Provedor real offline: lê `<WT_ROOT>/lang.vromfs.bin` em modo 100% somente-leitura,
/// jamais alterando o contêiner original do jogo.
pub struct LocalVromfsProvider {
    pub wt_root: PathBuf,
    pub metadata: Vec<UnitMetadata>,
}

impl LocalizationProvider for LocalVromfsProvider {
    fn name(&self) -> &'static str {
        "LocalVromfsProvider(ReadOnly)"
    }

    fn fetch_vanilla(&self) -> Result<VanillaBundle> {
        let vromfs_path = self.wt_root.join("lang.vromfs.bin");
        if !vromfs_path.is_file() {
            return Err(WtlmError::Provider(format!(
                "Arquivo {:?} não encontrado",
                vromfs_path
            )));
        }

        let contents = read_vromfs_readonly(&vromfs_path)?;
        let mut files = BTreeMap::new();
        let mut csv_names = Vec::new();
        let mut text_loc_blk: Option<String> = None;

        for (raw_name, bytes) in contents.files {
            // Normaliza caminhos como "lang/units.csv" -> "units.csv"
            let clean = raw_name
                .strip_prefix("lang/")
                .unwrap_or(&raw_name)
                .to_string();
            if clean.ends_with(".csv") {
                let raw_text = String::from_utf8(bytes).map_err(|e| {
                    WtlmError::Provider(format!("Arquivo {} não é UTF-8: {}", clean, e))
                })?;
                let no_bom = raw_text
                    .strip_prefix('\u{FEFF}')
                    .unwrap_or(&raw_text)
                    .to_string();
                csv_names.push(clean.clone());
                files.insert(clean, no_bom);
            } else if clean == "localization.blk" {
                if let Ok(raw_text) = String::from_utf8(bytes) {
                    if raw_text.contains("locTable{") {
                        text_loc_blk = Some(raw_text);
                    }
                }
            }
        }

        if !files.contains_key("units.csv") {
            return Err(WtlmError::Provider(
                "vromfs lido, mas units.csv não foi encontrado".into(),
            ));
        }

        // Dentro de lang.vromfs.bin, o localization.blk costuma vir em formato BLK binário.
        // Se for binário, reutilizamos o localization.blk texto já existente em <WT_ROOT>/lang/ (se houver)
        // ou geramos um localization.blk texto padrão do War Thunder listando todos os CSVs extraídos.
        let loc_blk = match text_loc_blk {
            Some(txt) => txt,
            None => {
                let existing_disk_blk = self.wt_root.join("lang").join("localization.blk");
                if let Ok(disk_raw) = fs::read_to_string(&existing_disk_blk) {
                    if disk_raw.contains("locTable{") {
                        disk_raw
                    } else {
                        synthesize_localization_blk(&csv_names)
                    }
                } else {
                    synthesize_localization_blk(&csv_names)
                }
            }
        };
        files.insert("localization.blk".into(), loc_blk);

        Ok(VanillaBundle {
            version: contents.version.unwrap_or_else(|| "unknown".into()),
            source_name: self.name().into(),
            files,
            metadata: self.metadata.clone(),
        })
    }
}

/// Gera um `localization.blk` texto válido no padrão do Dagor Engine listando todos os CSVs oficiais extraídos.
fn synthesize_localization_blk(csv_names: &[String]) -> String {
    let mut out = String::from(
        "english_us:t=\"English\"\n\
         default_audio:t=\"English\"\n\
         default_lang:t=\"English\"\n\n\
         locTable{\n",
    );
    for name in csv_names {
        if name != crate::parser::OVERRIDE_FILENAME {
            out.push_str(&format!("  file:t=\"%lang/{}\"\n", name));
        }
    }
    out.push_str("}\n");
    out
}

/// Provedor de Sandbox para a PoC (Fase 8): simula builds reais do War Thunder v1 e v2
/// (incluindo símbolos Unicode oficiais como `␗`, `▀`, novos aviões, renomeações e IDs removidos).
pub struct SandboxMockProvider {
    bundle: VanillaBundle,
}

impl SandboxMockProvider {
    pub fn war_thunder_v1() -> Self {
        let mut files = BTreeMap::new();
        files.insert(
            "localization.blk".into(),
            default_localization_blk().to_string(),
        );
        files.insert("menu.csv".into(), default_menu_csv().to_string());
        files.insert("units.csv".into(), units_csv_v1().to_string());

        Self {
            bundle: VanillaBundle {
                version: "2.41.0.10".into(),
                source_name: "SandboxReadOnlyVromfs(v1)".into(),
                files,
                metadata: metadata_v1(),
            },
        }
    }

    /// Simula uma grande atualização do War Thunder:
    /// - Adiciona 2 aeronaves novas (`f_18c_late`, `su_30sm`)
    /// - Altera oficialmente o nome base do `f_16c_block_50` (para testar detecção de conflito!)
    /// - Remove o ID legado `legacy_mig_21_old` (para testar preservação de órfão!)
    pub fn war_thunder_v2_updated() -> Self {
        let mut files = BTreeMap::new();
        files.insert(
            "localization.blk".into(),
            default_localization_blk().to_string(),
        );
        files.insert("menu.csv".into(), default_menu_csv().to_string());
        files.insert("units.csv".into(), units_csv_v2().to_string());

        Self {
            bundle: VanillaBundle {
                version: "2.43.0.45".into(),
                source_name: "SandboxReadOnlyVromfs(v2)".into(),
                files,
                metadata: metadata_v2(),
            },
        }
    }

    /// Gera um bundle sintético massivo (5.000 aeronaves = 20.000+ linhas CSV) para validar
    /// o Critério de Performance (< 1,0 segundo) da Fase 8.
    pub fn stress_benchmark(aircraft_count: usize) -> Self {
        let mut csv = String::with_capacity(aircraft_count * 400);
        csv.push_str("\"<ID|readonly|noverify>\";\"<English>\";\"<Portuguese>\";\"<Russian>\";\"<Comments>\";\"<maxchars>\"\n");
        let mut meta = Vec::with_capacity(aircraft_count);

        for i in 0..aircraft_count {
            let id = format!("test_jet_{:04}", i);
            csv.push_str(&format!(
                "\"{0}_shop\";\"␗F-{1}A\";\"␗F-{1}A\";\"␗F-{1}A\";\"\";\"\"\n\
                 \"{0}_0\";\"F-{1}A Block 50 Fighting Falcon\";\"F-{1}A Block 50 Fighting Falcon\";\"F-{1}A Block 50\";\"\";\"\"\n\
                 \"{0}_1\";\"F-{1}A\";\"F-{1}A\";\"F-{1}A\";\"\";\"\"\n\
                 \"{0}_2\";\"F-{1}\";\"F-{1}\";\"F-{1}\";\"\";\"\"\n",
                id, i
            ));
            meta.push(UnitMetadata {
                unit_id: id,
                category: VehicleCategory::Aircraft,
                nation: "usa".into(),
                rank: 8,
                battle_rating: 13.7,
                role: Some(AircraftRole::Fighter),
            });
        }

        let mut files = BTreeMap::new();
        files.insert(
            "localization.blk".into(),
            default_localization_blk().to_string(),
        );
        files.insert("menu.csv".into(), default_menu_csv().to_string());
        files.insert("units.csv".into(), csv);

        Self {
            bundle: VanillaBundle {
                version: "2.43.0.99-bench".into(),
                source_name: "BenchmarkProvider".into(),
                files,
                metadata: meta,
            },
        }
    }
}

impl LocalizationProvider for SandboxMockProvider {
    fn name(&self) -> &'static str {
        "SandboxMockProvider"
    }

    fn fetch_vanilla(&self) -> Result<VanillaBundle> {
        Ok(self.bundle.clone())
    }
}

/// Inicializa um diretório `<WT_ROOT>` simulado limpo (estado de fábrica sem custom localization).
pub fn init_sandbox_wt_root(wt_root: &Path) -> Result<()> {
    fs::create_dir_all(wt_root).map_err(|e| io_err("criar sandbox WT_ROOT", e))?;
    let cfg = r#"forcedLauncher:i=0
renderer3:t="auto"
language:t="Portuguese"

graphics{
  shadowsQuality:t="high"
}

debug{
  screenshotAsJpeg:b=yes
}
"#;
    fs::write(wt_root.join("config.blk"), cfg).map_err(|e| io_err("gravar config.blk inicial", e))?;
    Ok(())
}

fn default_localization_blk() -> &'static str {
    r#"english_us:t="English"

locTable{
  file:t="%lang/menu.csv"
  file:t="%lang/units.csv"
}
"#
}

fn default_menu_csv() -> &'static str {
    "\"<ID|readonly|noverify>\";\"<English>\";\"<Portuguese>\";\"<Russian>\";\"<Comments>\";\"<maxchars>\"\n\
\"mainmenu/btnBattle\";\"To Battle!\";\"Para a Batalha!\";\"В бой!\";\"\";\"\"\n"
}

fn units_csv_v1() -> &'static str {
    "\"<ID|readonly|noverify>\";\"<English>\";\"<Portuguese>\";\"<Russian>\";\"<Comments>\";\"<maxchars>\"\n\
\"f_16c_block_50_shop\";\"F-16C\";\"F-16C\";\"F-16C\";\"\";\"\"\n\
\"f_16c_block_50_0\";\"F-16C Block 50 Fighting Falcon\";\"F-16C Block 50 Fighting Falcon\";\"F-16C Block 50\";\"\";\"\"\n\
\"f_16c_block_50_1\";\"F-16C\";\"F-16C\";\"F-16C\";\"\";\"\"\n\
\"f_16c_block_50_2\";\"F-16\";\"F-16\";\"F-16\";\"\";\"\"\n\
\"mig_29_9_13_shop\";\"MiG-29\";\"MiG-29\";\"МиГ-29\";\"\";\"\"\n\
\"mig_29_9_13_0\";\"MiG-29 (9-13) Fulcrum\";\"MiG-29 (9-13) Fulcrum\";\"МиГ-29 (9-13)\";\"\";\"\"\n\
\"mig_29_9_13_1\";\"MiG-29\";\"MiG-29\";\"МиГ-29\";\"\";\"\"\n\
\"mig_29_9_13_2\";\"MiG-29\";\"MiG-29\";\"МиГ-29\";\"\";\"\"\n\
\"f_16a_mlu_china_shop\";\"␗F-16A MLU\";\"␗F-16A MLU\";\"␗F-16A MLU\";\"\";\"\"\n\
\"f_16a_mlu_china_0\";\"␗F-16A Block 20 MLU\";\"␗F-16A Block 20 MLU\";\"␗F-16A MLU\";\"\";\"\"\n\
\"f_16a_mlu_china_1\";\"␗F-16A\";\"␗F-16A\";\"␗F-16A\";\"\";\"\"\n\
\"f_16a_mlu_china_2\";\"F-16\";\"F-16\";\"F-16\";\"\";\"\"\n\
\"legacy_mig_21_old_shop\";\"MiG-21F-13 (Legacy)\";\"MiG-21F-13 (Legacy)\";\"МиГ-21Ф-13\";\"\";\"\"\n\
\"legacy_mig_21_old_0\";\"MiG-21F-13 Legacy\";\"MiG-21F-13 Legacy\";\"МиГ-21Ф-13\";\"\";\"\"\n\
\"legacy_mig_21_old_1\";\"MiG-21\";\"MiG-21\";\"МиГ-21\";\"\";\"\"\n\
\"legacy_mig_21_old_2\";\"MiG-21\";\"MiG-21\";\"МиГ-21\";\"\";\"\"\n\
\"us_m1a2_abrams_shop\";\"M1A2 Abrams\";\"M1A2 Abrams\";\"M1A2 Abrams\";\"\";\"\"\n\
\"us_m1a2_abrams_0\";\"M1A2 Abrams\";\"M1A2 Abrams\";\"M1A2 Abrams\";\"\";\"\"\n"
}

fn units_csv_v2() -> &'static str {
    "\"<ID|readonly|noverify>\";\"<English>\";\"<Portuguese>\";\"<Russian>\";\"<Comments>\";\"<maxchars>\"\n\
\"f_16c_block_50_shop\";\"F-16C Blk 50\";\"F-16C Blk 50\";\"F-16C\";\"\";\"\"\n\
\"f_16c_block_50_0\";\"F-16C Block 50 (Updated)\";\"F-16C Block 50 (Updated)\";\"F-16C Block 50\";\"\";\"\"\n\
\"f_16c_block_50_1\";\"F-16C\";\"F-16C\";\"F-16C\";\"\";\"\"\n\
\"f_16c_block_50_2\";\"F-16\";\"F-16\";\"F-16\";\"\";\"\"\n\
\"mig_29_9_13_shop\";\"MiG-29\";\"MiG-29\";\"МиГ-29\";\"\";\"\"\n\
\"mig_29_9_13_0\";\"MiG-29 (9-13) Fulcrum\";\"MiG-29 (9-13) Fulcrum\";\"МиГ-29 (9-13)\";\"\";\"\"\n\
\"mig_29_9_13_1\";\"MiG-29\";\"MiG-29\";\"МиГ-29\";\"\";\"\"\n\
\"mig_29_9_13_2\";\"MiG-29\";\"MiG-29\";\"МиГ-29\";\"\";\"\"\n\
\"f_16a_mlu_china_shop\";\"␗F-16A MLU\";\"␗F-16A MLU\";\"␗F-16A MLU\";\"\";\"\"\n\
\"f_16a_mlu_china_0\";\"␗F-16A Block 20 MLU\";\"␗F-16A Block 20 MLU\";\"␗F-16A MLU\";\"\";\"\"\n\
\"f_16a_mlu_china_1\";\"␗F-16A\";\"␗F-16A\";\"␗F-16A\";\"\";\"\"\n\
\"f_16a_mlu_china_2\";\"F-16\";\"F-16\";\"F-16\";\"\";\"\"\n\
\"f_18c_late_shop\";\"F/A-18C Late\";\"F/A-18C Late\";\"F/A-18C Late\";\"\";\"\"\n\
\"f_18c_late_0\";\"F/A-18C Hornet (Late)\";\"F/A-18C Hornet (Late)\";\"F/A-18C Hornet\";\"\";\"\"\n\
\"f_18c_late_1\";\"F/A-18C\";\"F/A-18C\";\"F/A-18C\";\"\";\"\"\n\
\"f_18c_late_2\";\"F/A-18\";\"F/A-18\";\"F/A-18\";\"\";\"\"\n\
\"su_30sm_shop\";\"Su-30SM\";\"Su-30SM\";\"Су-30СМ\";\"\";\"\"\n\
\"su_30sm_0\";\"Su-30SM Flanker-H\";\"Su-30SM Flanker-H\";\"Су-30СМ\";\"\";\"\"\n\
\"su_30sm_1\";\"Su-30SM\";\"Su-30SM\";\"Су-30СМ\";\"\";\"\"\n\
\"su_30sm_2\";\"Su-30\";\"Su-30\";\"Су-30\";\"\";\"\"\n\
\"us_m1a2_abrams_shop\";\"M1A2 Abrams\";\"M1A2 Abrams\";\"M1A2 Abrams\";\"\";\"\"\n\
\"us_m1a2_abrams_0\";\"M1A2 Abrams\";\"M1A2 Abrams\";\"M1A2 Abrams\";\"\";\"\"\n"
}

fn metadata_v1() -> Vec<UnitMetadata> {
    vec![
        UnitMetadata {
            unit_id: "f_16c_block_50".into(),
            category: VehicleCategory::Aircraft,
            nation: "usa".into(),
            rank: 8,
            battle_rating: 13.7,
            role: Some(AircraftRole::Fighter),
        },
        UnitMetadata {
            unit_id: "mig_29_9_13".into(),
            category: VehicleCategory::Aircraft,
            nation: "ussr".into(),
            rank: 8,
            battle_rating: 12.7,
            role: Some(AircraftRole::Fighter),
        },
        UnitMetadata {
            unit_id: "f_16a_mlu_china".into(),
            category: VehicleCategory::Aircraft,
            nation: "china".into(),
            rank: 8,
            battle_rating: 13.0,
            role: Some(AircraftRole::Fighter),
        },
        UnitMetadata {
            unit_id: "legacy_mig_21_old".into(),
            category: VehicleCategory::Aircraft,
            nation: "ussr".into(),
            rank: 6,
            battle_rating: 9.3,
            role: Some(AircraftRole::Fighter),
        },
        UnitMetadata {
            unit_id: "us_m1a2_abrams".into(),
            category: VehicleCategory::Ground,
            nation: "usa".into(),
            rank: 8,
            battle_rating: 11.7,
            role: None,
        },
    ]
}

fn metadata_v2() -> Vec<UnitMetadata> {
    vec![
        UnitMetadata {
            unit_id: "f_16c_block_50".into(),
            category: VehicleCategory::Aircraft,
            nation: "usa".into(),
            rank: 8,
            battle_rating: 13.7,
            role: Some(AircraftRole::Fighter),
        },
        UnitMetadata {
            unit_id: "mig_29_9_13".into(),
            category: VehicleCategory::Aircraft,
            nation: "ussr".into(),
            rank: 8,
            battle_rating: 12.7,
            role: Some(AircraftRole::Fighter),
        },
        UnitMetadata {
            unit_id: "f_16a_mlu_china".into(),
            category: VehicleCategory::Aircraft,
            nation: "china".into(),
            rank: 8,
            battle_rating: 13.0,
            role: Some(AircraftRole::Fighter),
        },
        UnitMetadata {
            unit_id: "f_18c_late".into(),
            category: VehicleCategory::Aircraft,
            nation: "usa".into(),
            rank: 8,
            battle_rating: 14.0,
            role: Some(AircraftRole::Fighter),
        },
        UnitMetadata {
            unit_id: "su_30sm".into(),
            category: VehicleCategory::Aircraft,
            nation: "ussr".into(),
            rank: 8,
            battle_rating: 14.0,
            role: Some(AircraftRole::Fighter),
        },
        UnitMetadata {
            unit_id: "us_m1a2_abrams".into(),
            category: VehicleCategory::Ground,
            nation: "usa".into(),
            rank: 8,
            battle_rating: 11.7,
            role: None,
        },
    ]
}
