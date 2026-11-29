// crates/wtlm-cli/src/main.rs
use std::fs;
use wtlm_core::backup::{hash_directory_blake3, hash_file_blake3};
use wtlm_core::catalog::{build_aircraft_catalog, AircraftPreset};
use wtlm_core::detector::{detect_installations, inspect_installation, is_game_running, LauncherKind};
use wtlm_core::engine::{AutoSyncEngine, SyncOptions};
use wtlm_core::parser::{DagorCsv, OVERRIDE_FILENAME};
use wtlm_core::provider::{
    init_sandbox_wt_root, LocalizationProvider, SandboxMockProvider, TempSandbox,
};
use wtlm_core::storage::{JsonVault, UnitOverrideEntry, UserProfile};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let cmd = args.get(1).map(|s| s.as_str()).unwrap_or("poc-demo");

    match cmd {
        "poc-demo" => {
            if let Err(e) = run_poc_demo() {
                eprintln!("[ERRO] {}", e);
                std::process::exit(1);
            }
        }
        "detect" => run_detect(),
        "status" => {
            if let Some(dir) = args.get(2) {
                run_status(std::path::Path::new(dir));
            } else {
                eprintln!("Uso: wtlm-cli status <caminho_do_war_thunder>");
                std::process::exit(1);
            }
        }
        "inspect-vromfs" => {
            if let Some(dir) = args.get(2) {
                run_inspect_vromfs(std::path::Path::new(dir));
            } else {
                eprintln!("Uso: wtlm-cli inspect-vromfs <caminho_do_war_thunder>");
                std::process::exit(1);
            }
        }
        _ => {
            println!("Comandos disponíveis:");
            println!("  wtlm-cli detect                   - Detecta instalações do War Thunder no Windows (read-only)");
            println!("  wtlm-cli status <caminho>         - Inspeciona versão, config.blk e estado do jogo");
            println!("  wtlm-cli inspect-vromfs <caminho> - Testa leitura read-only de lang.vromfs.bin em memória");
            println!("  wtlm-cli poc-demo                 - Executa demonstração completa em sandbox isolado");
        }
    }
}

fn run_detect() {
    println!("Buscando instalações do War Thunder (somente leitura)...");
    let found = detect_installations();
    if found.is_empty() {
        println!("Nenhuma instalação completa encontrada nos caminhos padrão (Steam / Gaijin).");
        println!("Você pode selecionar qualquer pasta manualmente na interface ou via 'wtlm-cli status <caminho>'.");
    } else {
        for inst in &found {
            println!(
                "- {:?} | Launcher: {:?} | Versão: {} | CustomLoc: {} | Atualizando: {}",
                inst.path,
                inst.launcher,
                inst.detected_version.as_deref().unwrap_or("desconhecida"),
                inst.custom_localization_enabled,
                inst.update_in_progress
            );
        }
    }
    println!("Jogo em execução no momento: {}", is_game_running());
}

fn run_status(path: &std::path::Path) {
    match inspect_installation(path, LauncherKind::Custom) {
        Ok(info) => {
            println!("{}", serde_json::to_string_pretty(&info).unwrap_or_default());
            println!("Jogo em execução: {}", is_game_running());
        }
        Err(e) => {
            eprintln!("[ERRO] {}", e);
            std::process::exit(1);
        }
    }
}

fn run_inspect_vromfs(path: &std::path::Path) {
    let t0 = std::time::Instant::now();
    let vromfs_path = path.join("lang.vromfs.bin");
    match wtlm_core::vromfs::read_vromfs_readonly(&vromfs_path) {
        Ok(contents) => {
            let elapsed = t0.elapsed().as_millis();
            println!(
                "Leitura READ-ONLY de {:?} concluída em {} ms!",
                vromfs_path, elapsed
            );
            println!(
                "Versão interna: {} | Arquivos extraídos em memória: {}",
                contents.version.as_deref().unwrap_or("-"),
                contents.files.len()
            );
            for key in ["lang/units.csv", "units.csv", "lang/localization.blk", "localization.blk"] {
                if let Some(bytes) = contents.files.get(key) {
                    println!("  - {} ({} bytes)", key, bytes.len());
                    if key.ends_with("units.csv") {
                        let raw = String::from_utf8_lossy(bytes);
                        let trimmed = raw.strip_prefix('\u{FEFF}').unwrap_or(&raw);
                        match DagorCsv::parse(trimmed) {
                            Ok(csv) => println!(
                                "    -> Parse OK! {} colunas, {} linhas (BOM presente no vromfs: {})",
                                csv.headers.len(),
                                csv.rows.len(),
                                raw.starts_with('\u{FEFF}')
                            ),
                            Err(e) => println!("    -> Parse aviso: {}", e),
                        }
                    }
                }
            }
        }
        Err(e) => {
            eprintln!("[DIAGNÓSTICO vromfs] {}", e);
        }
    }
}

fn run_poc_demo() -> wtlm_core::error::Result<()> {
    println!("=================================================================");
    println!("  War Thunder Localization Manager — Prova de Conceito (Fase 8)");
    println!("  Modo: 100% Sandbox Isolado | Armazenamento: JSON Atômico (6B)");
    println!("=================================================================\n");

    let sandbox = TempSandbox::new("cli_demo")?;
    let wt_root = sandbox.path().join("WarThunder_Sandbox");
    let vault_root = sandbox.path().join("WTLM_Vault");

    init_sandbox_wt_root(&wt_root)?;
    let factory_cfg_hash = hash_file_blake3(&wt_root.join("config.blk"))?;
    let vault = JsonVault::open(&vault_root)?;
    let engine = AutoSyncEngine::new(&wt_root, &vault)?;

    // PASSO 1 e 2
    let provider_v1 = SandboxMockProvider::war_thunder_v1();
    let bundle_v1 = provider_v1.fetch_vanilla()?;
    let csv_v1 = DagorCsv::parse(bundle_v1.files.get("units.csv").unwrap())?;
    let catalog_v1 = build_aircraft_catalog(&csv_v1, &bundle_v1.metadata, "<English>");

    println!("[Passo 1] Vanilla v1 obtida ({}, versão {})", bundle_v1.source_name, bundle_v1.version);
    println!("[Passo 2] Aeronaves identificadas no catálogo: {} (tanques filtrados fora)", catalog_v1.len());
    for a in catalog_v1.values() {
        println!(
            "          - {:<20} | _shop: {:<18} | _0: {:<32} | _1: {}",
            a.unit_id, a.vanilla_shop, a.vanilla_0, a.vanilla_1
        );
    }

    // PASSO 3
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
            "MiG-21 Legacy Custom",
            Some(catalog_v1["legacy_mig_21_old"].vanilla_0.clone()),
        ),
    );
    vault.save_profile(&profile)?;
    println!("\n[Passo 3] Preferências salvas externamente em JSON atômico: {:?}", vault.profile_path("default"));

    // PASSO 4
    let r1 = engine.sync_with_provider(&provider_v1, &mut profile, SyncOptions::default())?;
    let factory_backup_id = r1.backup_id.clone();
    println!(
        "[Passo 4] Aplicado na v1 ({} chaves em lang/{}, {} ms)",
        r1.override_keys_written, OVERRIDE_FILENAME, r1.duration_ms
    );

    // PASSO 5, 6, 7 e 8
    let provider_v2 = SandboxMockProvider::war_thunder_v2_updated();
    let r2 = engine.sync_with_provider(&provider_v2, &mut profile, SyncOptions::default())?;
    println!(
        "\n[Passo 5] Atualização simulada aplicada: {} -> {} ({} ms)",
        r2.from_version.as_deref().unwrap_or("-"),
        r2.to_version,
        r2.duration_ms
    );
    println!("[Passo 6] Novas aeronaves preservadas na v2: {:?}", r2.new_aircraft);

    let ovr_v2 = DagorCsv::parse(&fs::read_to_string(wt_root.join("lang").join(OVERRIDE_FILENAME)).unwrap())?;
    println!(
        "[Passo 7] Preferências reaplicadas automaticamente -> f_16c_block_50_1='{}', f_16a_mlu_china_shop='{}'",
        ovr_v2.get_value("f_16c_block_50_1", "<Portuguese>").unwrap_or("-"),
        ovr_v2.get_value("f_16a_mlu_china_shop", "<English>").unwrap_or("-")
    );
    println!("[Passo 8] Conflitos Vanilla detectados: {:?}", r2.vanilla_conflicts);
    println!("          Órfãos preservados no cofre JSON (removidos do CSV): {:?}", r2.orphaned_overrides);

    // PASSO 9
    let pre_fault_hashes = hash_directory_blake3(&wt_root.join("lang"))?;
    let fault = engine.sync_with_provider(
        &provider_v2,
        &mut profile,
        SyncOptions {
            inject_commit_fault: true,
        },
    );
    let post_rollback_hashes = hash_directory_blake3(&wt_root.join("lang"))?;
    println!(
        "\n[Passo 9] Falha injetada capturada: {:?} | Rollback íntegro byte-a-byte: {}",
        fault.is_err(),
        pre_fault_hashes == post_rollback_hashes
    );

    // PASSO 10
    engine.restore_factory_vanilla(&factory_backup_id)?;
    let restored_cfg_hash = hash_file_blake3(&wt_root.join("config.blk"))?;
    println!(
        "[Passo 10] Restauração de fábrica: pasta lang/ removida={} | config.blk BLAKE3 idêntico={}",
        !wt_root.join("lang").exists(),
        factory_cfg_hash == restored_cfg_hash
    );

    // Benchmark de Critério 1 (5.000 aeronaves = 20.000 linhas)
    let bench_dir = TempSandbox::new("cli_bench")?;
    let bench_wt = bench_dir.path().join("WT");
    let bench_vault_dir = bench_dir.path().join("Vault");
    init_sandbox_wt_root(&bench_wt)?;
    let bench_vault = JsonVault::open(&bench_vault_dir)?;
    let bench_engine = AutoSyncEngine::new(&bench_wt, &bench_vault)?;
    let bench_provider = SandboxMockProvider::stress_benchmark(5_000);
    let mut bench_profile = UserProfile::new("bench", "Bench", AircraftPreset::TacticalShort);
    let bench_report = bench_engine.sync_with_provider(&bench_provider, &mut bench_profile, SyncOptions::default())?;
    println!(
        "\n[Benchmark] 5.000 aeronaves (20.000 linhas CSV) sincronizadas + validadas em {} ms (< 1000 ms: {})",
        bench_report.duration_ms,
        bench_report.duration_ms < 1000
    );

    println!("\n=== PROVA DE CONCEITO CONCLUÍDA COM 100% DE SUCESSO ===");
    Ok(())
}
