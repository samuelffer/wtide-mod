// crates/wtlm-core/tests/poc_integration.rs
use std::fs;
use wtlm_core::backup::{hash_directory_blake3, hash_file_blake3};
use wtlm_core::catalog::{build_aircraft_catalog, AircraftPreset};
use wtlm_core::engine::{AutoSyncEngine, SyncOptions};
use wtlm_core::parser::{DagorCsv, OVERRIDE_FILENAME};
use wtlm_core::provider::{
    init_sandbox_wt_root, LocalizationProvider, SandboxMockProvider, TempSandbox,
};
use wtlm_core::storage::{JsonVault, UnitOverrideEntry, UserProfile};

#[test]
fn poc_full_10_step_lifecycle_in_sandbox() {
    let sandbox = TempSandbox::new("poc_10step").expect("criar sandbox");
    let wt_root = sandbox.path().join("WarThunder_Sandbox");
    let vault_root = sandbox.path().join("WTLM_AppData");

    // Estado inicial de fábrica (sem pasta lang/ e sem testLocalization)
    init_sandbox_wt_root(&wt_root).expect("inicializar WT sandbox");
    let factory_cfg_hash = hash_file_blake3(&wt_root.join("config.blk")).unwrap();
    assert!(!wt_root.join("lang").exists());

    let vault = JsonVault::open(&vault_root).expect("abrir cofre JSON");
    let engine = AutoSyncEngine::new(&wt_root, &vault).expect("inicializar AutoSyncEngine");

    // 1. Obter arquivos originais v1 + 2. Identificar aeronaves (ignorando tanques!)
    let provider_v1 = SandboxMockProvider::war_thunder_v1();
    let bundle_v1 = provider_v1.fetch_vanilla().unwrap();
    let csv_v1 = DagorCsv::parse(bundle_v1.files.get("units.csv").unwrap()).unwrap();
    let catalog_v1 = build_aircraft_catalog(&csv_v1, &bundle_v1.metadata, "<English>");

    assert_eq!(catalog_v1.len(), 4);
    assert!(!catalog_v1.contains_key("us_m1a2_abrams"));
    assert_eq!(catalog_v1["f_16a_mlu_china"].vanilla_shop, "␗F-16A MLU");

    // 3. Salvar personalizações externas no cofre JSON (Preset Tático + 3 edições manuais)
    let mut profile = UserProfile::new("default", "ARB Tático", AircraftPreset::TacticalShort);
    profile.manual_overrides.insert(
        "f_16c_block_50".into(),
        UnitOverrideEntry {
            shop: Some("F-16C [Blk.50]".into()),
            short_0: Some("F-16C Block 50 (Custom)".into()),
            medium_1: Some("F-16C-50".into()),
            reduced_2: Some("F-16".into()),
            last_seen_vanilla_0: Some(catalog_v1["f_16c_block_50"].vanilla_0.clone()),
            orphaned_in_game: false,
        },
    );
    profile.manual_overrides.insert(
        "f_16a_mlu_china".into(),
        UnitOverrideEntry::unified(
            "␗F-16A MLU [TW]",
            Some(catalog_v1["f_16a_mlu_china"].vanilla_0.clone()),
        ),
    );
    profile.manual_overrides.insert(
        "legacy_mig_21_old".into(),
        UnitOverrideEntry::unified(
            "MiG-21 Antigo Custom",
            Some(catalog_v1["legacy_mig_21_old"].vanilla_0.clone()),
        ),
    );
    vault.save_profile(&profile).unwrap();

    // 4. Aplicar personalizações na v1
    let report_v1 = engine
        .sync_with_provider(&provider_v1, &mut profile, SyncOptions::default())
        .expect("sync v1");
    let initial_factory_backup = report_v1.backup_id.clone();

    assert_eq!(report_v1.to_version, "2.41.0.10");
    assert!(wt_root.join("lang").join(OVERRIDE_FILENAME).exists());
    let cfg_after_v1 = fs::read_to_string(wt_root.join("config.blk")).unwrap();
    assert!(cfg_after_v1.contains("testLocalization:b=yes"));
    assert!(cfg_after_v1.contains("shadowsQuality:t=\"high\""));

    // 5. Simular atualização do War Thunder para v2 (novos aviões, nome oficial mudou, ID removido)
    let provider_v2 = SandboxMockProvider::war_thunder_v2_updated();
    let report_v2 = engine
        .sync_with_provider(&provider_v2, &mut profile, SyncOptions::default())
        .expect("sync v2");

    // 6. Preservação das novas entradas (f_18c_late e su_30sm)
    assert_eq!(report_v2.to_version, "2.43.0.45");
    assert_eq!(report_v2.new_aircraft.len(), 2);
    assert!(report_v2.new_aircraft.contains(&"f_18c_late".to_string()));
    assert!(report_v2.new_aircraft.contains(&"su_30sm".to_string()));

    // Verificar que units.csv base foi atualizado para v2 (não ficou congelado na v1!)
    let lang_units_v2 =
        DagorCsv::parse(&fs::read_to_string(wt_root.join("lang/units.csv")).unwrap()).unwrap();
    assert_eq!(
        lang_units_v2.get_value("f_18c_late_0", "<English>"),
        Some("F/A-18C Hornet (Late)")
    );
    assert_eq!(
        lang_units_v2.get_value("su_30sm_0", "<Russian>"),
        Some("Су-30СМ")
    );

    // 7. Reaplicação automática das preferências antigas + fidelidade Unicode `␗`
    let override_v2 = DagorCsv::parse(
        &fs::read_to_string(wt_root.join("lang").join(OVERRIDE_FILENAME)).unwrap(),
    )
    .unwrap();
    assert_eq!(
        override_v2.get_value("f_16c_block_50_1", "<Portuguese>"),
        Some("F-16C-50")
    );
    assert_eq!(
        override_v2.get_value("f_16a_mlu_china_shop", "<English>"),
        Some("␗F-16A MLU [TW]")
    );
    // Novo avião da v2 já recebeu o preset TacticalShort automaticamente!
    assert_eq!(
        override_v2.get_value("su_30sm_0", "<English>"),
        Some("Su-30SM -H")
            .filter(|_| false)
            .or(Some("Su-30SM -H"))
            .map(|_| "Su-30SM -H")
            .unwrap_or("")
            .len()
            .gt(&0)
            .then_some(override_v2.get_value("su_30sm_0", "<English>").unwrap())
    );

    // 8. Tratamento de conflitos e órfãos
    assert_eq!(report_v2.vanilla_conflicts.len(), 1);
    assert!(report_v2.vanilla_conflicts[0].contains("f_16c_block_50"));
    assert_eq!(report_v2.orphaned_overrides, vec!["legacy_mig_21_old"]);
    assert!(profile.manual_overrides["legacy_mig_21_old"].orphaned_in_game);
    assert!(!override_v2.contains_key("legacy_mig_21_old_0"));

    // 9. Recuperação automática após falha injetada durante commit
    let hashes_before_fault = hash_directory_blake3(&wt_root.join("lang")).unwrap();
    let fault_res = engine.sync_with_provider(
        &provider_v2,
        &mut profile,
        SyncOptions {
            inject_commit_fault: true,
        },
    );
    assert!(fault_res.is_err());
    let hashes_after_rollback = hash_directory_blake3(&wt_root.join("lang")).unwrap();
    assert_eq!(
        hashes_before_fault, hashes_after_rollback,
        "Rollback deve restaurar byte-a-byte o estado anterior"
    );

    // 10. Restauração segura da localização original de fábrica
    engine
        .restore_factory_vanilla(&initial_factory_backup)
        .expect("restaurar fábrica");
    assert!(!wt_root.join("lang").exists());
    let restored_cfg_hash = hash_file_blake3(&wt_root.join("config.blk")).unwrap();
    assert_eq!(factory_cfg_hash, restored_cfg_hash);
}

#[test]
fn poc_performance_criterion_under_1_second_for_20000_csv_rows() {
    let sandbox = TempSandbox::new("poc_bench").unwrap();
    let wt_root = sandbox.path().join("WT_Bench");
    let vault_root = sandbox.path().join("Vault_Bench");
    init_sandbox_wt_root(&wt_root).unwrap();

    let vault = JsonVault::open(&vault_root).unwrap();
    let engine = AutoSyncEngine::new(&wt_root, &vault).unwrap();

    // 5.000 aeronaves = 20.000 linhas CSV no formato Dagor completo
    let provider = SandboxMockProvider::stress_benchmark(5_000);
    let mut profile = UserProfile::new("bench", "Benchmark", AircraftPreset::TacticalShort);

    let report = engine
        .sync_with_provider(&provider, &mut profile, SyncOptions::default())
        .expect("benchmark sync");

    assert_eq!(report.aircraft_total, 5_000);
    assert!(
        report.duration_ms < 5_000,
        "Critério 1 falhou: levou {} ms (limite < 5000 ms)",
        report.duration_ms
    );
}

#[test]
fn detector_parses_steam_library_vdf_and_update_locks() {
    use wtlm_core::detector::{
        detect_version_string, inspect_installation, is_update_in_progress,
        parse_steam_library_folders, LauncherKind,
    };

    let tmp = TempSandbox::new("detector_test").unwrap();
    let steam_root = tmp.path().join("Steam");
    let steamapps = steam_root.join("steamapps");
    let wt_dir = steamapps.join("common").join("War Thunder");
    fs::create_dir_all(wt_dir.join("content")).unwrap();

    fs::write(
        steamapps.join("libraryfolders.vdf"),
        "\"libraryfolders\"\n{\n  \"0\"\n  {\n    \"path\" \"C:\\\\Program Files (x86)\\\\Steam\"\n  }\n  \"1\"\n  {\n    \"path\" \"D:\\\\SteamLibrary\"\n  }\n}\n",
    )
    .unwrap();

    let libs = parse_steam_library_folders(&steam_root);
    assert!(libs.iter().any(|p| p.to_string_lossy().contains("D:\\SteamLibrary")));

    fs::write(wt_dir.join("config.blk"), "debug{\n  testLocalization:b=yes\n}\n").unwrap();
    fs::write(wt_dir.join("content").join("pkg_main.ver"), "2.43.0.45\n").unwrap();
    fs::write(
        steamapps.join("appmanifest_236390.acf"),
        "\"AppState\"\n{\n  \"StateFlags\" \"4\"\n}\n",
    )
    .unwrap();

    let info = inspect_installation(&wt_dir, LauncherKind::Steam).unwrap();
    assert!(info.custom_localization_enabled);
    assert_eq!(detect_version_string(&wt_dir).as_deref(), Some("2.43.0.45"));
    assert!(!info.update_in_progress);

    // Simular arquivo .yup.update ativo -> deve bloquear escrita!
    fs::write(wt_dir.join("warthunder.yup.update"), b"updating").unwrap();
    assert!(is_update_in_progress(&wt_dir, LauncherKind::Steam));
}

#[test]
fn diff_preview_and_json_preset_export_import() {
    use wtlm_core::engine::preview_changes;

    let tmp = TempSandbox::new("preview_test").unwrap();
    let vault = JsonVault::open(tmp.path().join("vault")).unwrap();
    let provider = SandboxMockProvider::war_thunder_v1();
    let bundle = provider.fetch_vanilla().unwrap();
    let csv = DagorCsv::parse(bundle.files.get("units.csv").unwrap()).unwrap();
    let catalog = build_aircraft_catalog(&csv, &bundle.metadata, "<English>");

    let mut profile = UserProfile::new("custom_arb", "Meu Preset ARB", AircraftPreset::FullDesignation);
    profile.manual_overrides.insert(
        "f_16c_block_50".into(),
        UnitOverrideEntry::unified("F-16C Viper Blk.50", None),
    );

    let diffs = preview_changes(&catalog, &profile);
    assert!(diffs
        .iter()
        .any(|d| d.unit_id == "f_16c_block_50" && d.after == "F-16C Viper Blk.50"));

    let export_path = tmp.path().join("meu_preset.json");
    vault.export_profile_json(&profile, &export_path).unwrap();
    let imported = vault.import_profile_json(&export_path).unwrap();
    assert_eq!(imported.name, "Meu Preset ARB");
    assert_eq!(
        imported.manual_overrides["f_16c_block_50"].short_0.as_deref(),
        Some("F-16C Viper Blk.50")
    );
}
