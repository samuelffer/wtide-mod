// crates/wtlm-cli/src/main.rs
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use wtlm_core::backup::{hash_directory_blake3, hash_file_blake3};
use wtlm_core::catalog::{
    build_aircraft_catalog, discover_units_from_csv, AircraftEntry, AircraftPreset, VehicleCategory,
};
use wtlm_core::detector::{
    detect_installations, inspect_installation, is_game_running, DetectedInstallation, LauncherKind,
};
use wtlm_core::engine::{AutoSyncEngine, SyncOptions};
use wtlm_core::parser::{ensure_test_localization_in_config_blk, DagorCsv, OVERRIDE_FILENAME};
use wtlm_core::provider::{
    init_sandbox_wt_root, LocalVromfsProvider, LocalizationProvider, SandboxMockProvider,
    TempSandbox,
};
use wtlm_core::storage::{
    atomic_write_bytes, JsonVault, SyncLogEntry, UnitOverrideEntry, UserProfile,
};

const CLI_VERSION: &str = "0.2.0";

// ANSI color palette (clean utilitarian red/white/graphite/green)
const RST: &str = "\x1b[0m";
const BOLD: &str = "\x1b[1m";
const WHITE: &str = "\x1b[1;37m";
const TEXT: &str = "\x1b[38;5;252m";
const GRAY: &str = "\x1b[38;5;245m";
const DIM: &str = "\x1b[38;5;240m";
const RED: &str = "\x1b[1;38;5;167m";
const GREEN: &str = "\x1b[1;38;5;77m";
const YELLOW: &str = "\x1b[1;38;5;221m";
const CYAN: &str = "\x1b[38;5;117m";

#[cfg(target_os = "windows")]
fn enable_windows_console() {
    extern "system" {
        fn GetStdHandle(nStdHandle: u32) -> isize;
        fn GetConsoleMode(hConsoleHandle: isize, lpMode: *mut u32) -> i32;
        fn SetConsoleMode(hConsoleHandle: isize, dwMode: u32) -> i32;
        fn SetConsoleOutputCP(wCodePageID: u32) -> i32;
        fn SetConsoleCP(wCodePageID: u32) -> i32;
    }
    const STD_OUTPUT_HANDLE: u32 = (-11i32) as u32;
    const ENABLE_VIRTUAL_TERMINAL_PROCESSING: u32 = 0x0004;
    unsafe {
        SetConsoleOutputCP(65001);
        SetConsoleCP(65001);
        let handle = GetStdHandle(STD_OUTPUT_HANDLE);
        if handle != 0 && handle != -1 {
            let mut mode: u32 = 0;
            if GetConsoleMode(handle, &mut mode) != 0 {
                let _ = SetConsoleMode(handle, mode | ENABLE_VIRTUAL_TERMINAL_PROCESSING);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn enable_windows_console() {}

fn clear_screen() {
    print!("\x1b[2J\x1b[H");
    let _ = io::stdout().flush();
}

fn read_line_trimmed() -> String {
    let mut buf = String::new();
    let _ = io::stdin().read_line(&mut buf);
    buf.trim().to_string()
}

fn prompt(msg: &str) -> String {
    print!("{}{}{}", WHITE, msg, RST);
    let _ = io::stdout().flush();
    read_line_trimmed()
}

fn wait_enter() {
    println!();
    let _ = prompt(&format!("{}  Press Enter to continue...{}", GRAY, RST));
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
    logs.truncate(15);
    logs
}

fn count_backups(vault: &JsonVault) -> usize {
    let bkp_dir = vault.root().join("backups");
    fs::read_dir(bkp_dir)
        .map(|it| it.filter_map(|e| e.ok()).filter(|e| e.path().is_dir()).count())
        .unwrap_or(0)
}

fn truncate_str(s: &str, max_chars: usize) -> String {
    let count = s.chars().count();
    if count <= max_chars {
        s.to_string()
    } else if max_chars <= 3 {
        s.chars().take(max_chars).collect()
    } else {
        let mut out: String = s.chars().take(max_chars - 1).collect();
        out.push('…');
        out
    }
}

fn preset_label(p: AircraftPreset) -> &'static str {
    match p {
        AircraftPreset::Vanilla => "Gaijin Default",
        AircraftPreset::FullDesignation => "Full Detailed Names",
        AircraftPreset::TacticalShort => "Tactical Short",
        AircraftPreset::GenericFamily => "Generic Family",
    }
}

fn compute_preview_name(a: &AircraftEntry, profile: &UserProfile) -> String {
    if let Some(ovr) = profile.manual_overrides.get(&a.unit_id) {
        if let Some(m) = &ovr.medium_1 {
            return m.clone();
        }
        if let Some(s) = &ovr.short_0 {
            return s.clone();
        }
    }
    let preset = match a.category {
        VehicleCategory::Helicopter => profile
            .helicopter_preset
            .unwrap_or(profile.global_aircraft_preset),
        _ => profile.global_aircraft_preset,
    };
    if preset == AircraftPreset::FullDesignation {
        a.clean_name_0.clone()
    } else {
        a.clean_name_1.clone()
    }
}

#[cfg(target_os = "windows")]
fn open_windows_folder_picker() -> Option<String> {
    let script = r#"Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description = 'Select your main War Thunder folder (containing lang.vromfs.bin)'; if ($f.ShowDialog() -eq 'OK') { Write-Output $f.SelectedPath }"#;
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-STA", "-Command", script])
        .output()
        .ok()?;
    let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if path.is_empty() {
        None
    } else {
        Some(path)
    }
}

#[cfg(not(target_os = "windows"))]
fn open_windows_folder_picker() -> Option<String> {
    None
}

struct CliState {
    wt_root: Option<PathBuf>,
    installation: Option<DetectedInstallation>,
    catalog: Vec<AircraftEntry>,
    profile: UserProfile,
    mod_active: bool,
    backup_count: usize,
    recent_logs: Vec<SyncLogEntry>,
    vault_path: PathBuf,
    status_msg: Option<(bool, String)>,
}

impl CliState {
    fn boot() -> Result<Self, String> {
        let vault = open_vault()?;
        let profile = load_or_create_profile(&vault)?;
        let mut state = Self {
            wt_root: None,
            installation: None,
            catalog: Vec::new(),
            profile,
            mod_active: false,
            backup_count: count_backups(&vault),
            recent_logs: read_recent_logs(&vault),
            vault_path: vault.root().to_path_buf(),
            status_msg: None,
        };

        let detected = detect_installations();
        if let Some(first) = detected.first() {
            let p = first.path.clone();
            if let Err(e) = state.load_folder(&p) {
                state.status_msg = Some((false, format!("Auto-detect failed: {}", e)));
            }
        }
        Ok(state)
    }

    fn load_folder(&mut self, root: &Path) -> Result<(), String> {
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
        let mut catalog: Vec<AircraftEntry> =
            discover_units_from_csv(&units_csv, &config.primary_language_column)
                .into_values()
                .collect();
        catalog.sort_by(|a, b| a.clean_name_0.to_lowercase().cmp(&b.clean_name_0.to_lowercase()));

        let mod_active = installation.custom_localization_enabled
            && installation.has_lang_dir
            && root.join("lang").join(OVERRIDE_FILENAME).is_file();

        self.wt_root = Some(root.to_path_buf());
        self.installation = Some(installation);
        self.catalog = catalog;
        self.profile = profile;
        self.mod_active = mod_active;
        self.backup_count = count_backups(&vault);
        self.recent_logs = read_recent_logs(&vault);
        Ok(())
    }

    fn reload(&mut self) {
        if let Some(root) = self.wt_root.clone() {
            let _ = self.load_folder(&root);
        }
    }

    fn save_profile(&mut self) -> Result<(), String> {
        let vault = open_vault()?;
        vault.save_profile(&self.profile).map_err(|e| e.to_string())
    }

    fn counts(&self) -> (usize, usize) {
        let mut air = 0;
        let mut heli = 0;
        for v in &self.catalog {
            match v.category {
                VehicleCategory::Aircraft => air += 1,
                VehicleCategory::Helicopter => heli += 1,
                _ => {}
            }
        }
        (air, heli)
    }
}

fn draw_header() {
    println!(
        "{}┌────────────────────────────────────────────────────────────────────────────┐{}",
        DIM, RST
    );
    println!(
        "{}│{}  {}WTIDE MOD{} {}v{:<8}{}                            {}War Thunder CLI Manager{}    {}│{}",
        DIM, RST, RED, RST, GRAY, CLI_VERSION, RST, GRAY, RST, DIM, RST
    );
    println!(
        "{}└────────────────────────────────────────────────────────────────────────────┘{}",
        DIM, RST
    );
}

fn draw_main_screen(state: &CliState) {
    clear_screen();
    draw_header();
    println!();

    let game_running = is_game_running();
    let (air_cnt, heli_cnt) = state.counts();

    if let (Some(root), Some(inst)) = (&state.wt_root, &state.installation) {
        let path_disp = truncate_str(&root.to_string_lossy(), 60);
        let ver = inst.detected_version.as_deref().unwrap_or("unknown");
        println!("  {}Game Folder :{} {}{}{}", GRAY, RST, TEXT, path_disp, RST);
        println!(
            "  {}WT Version  :{} {}{}{}  {}│{}  {}Catalog:{} {}{} Aircraft, {} Helicopters{}",
            GRAY, RST, WHITE, ver, RST, DIM, RST, GRAY, RST, TEXT, air_cnt, heli_cnt, RST
        );
        if game_running {
            println!(
                "  {}Game Status :{} {}WAR THUNDER RUNNING — Close War Thunder To Edit{}",
                GRAY, RST, YELLOW, RST
            );
        } else {
            println!(
                "  {}Game Status :{} {}READY{} {}(lang.vromfs.bin Read-Only OK){}",
                GRAY, RST, GREEN, RST, GRAY, RST
            );
        }

        let mod_badge = if state.mod_active {
            format!("{}ACTIVE{}", GREEN, RST)
        } else {
            format!("{}ORIGINAL (VANILLA){}", GRAY, RST)
        };
        println!(
            "  {}Mod Status  :{} {}  {}│{}  {}Snapshots:{} {}  {}│{}  {}Overrides:{} {}",
            GRAY,
            RST,
            mod_badge,
            DIM,
            RST,
            GRAY,
            RST,
            state.backup_count,
            DIM,
            RST,
            GRAY,
            RST,
            state.profile.manual_overrides.len()
        );
    } else {
        println!(
            "  {}Game Folder :{} {}Not detected — press [7] to select your War Thunder folder{}",
            GRAY, RST, YELLOW, RST
        );
    }

    println!();
    let air_preset = state.profile.global_aircraft_preset;
    let heli_preset = state
        .profile
        .helicopter_preset
        .unwrap_or(state.profile.global_aircraft_preset);
    println!(
        "  {}Aircraft    :{} {}[ {:<19} ]{}    {}Helicopters :{} {}[ {:<19} ]{}",
        GRAY,
        RST,
        if air_preset == AircraftPreset::FullDesignation {
            WHITE
        } else {
            GRAY
        },
        preset_label(air_preset),
        RST,
        GRAY,
        RST,
        if heli_preset == AircraftPreset::FullDesignation {
            WHITE
        } else {
            GRAY
        },
        preset_label(heli_preset),
        RST
    );
    println!();

    println!(
        "{}┌─ ACTIONS ──────────────────────────────────────────────────────────────────┐{}",
        DIM, RST
    );
    println!(
        "{}│{}  {}[1]{}  {}Apply Mod{}                      {}Write localization safely to game{}    {}│{}",
        DIM, RST, GREEN, RST, GREEN, RST, GRAY, RST, DIM, RST
    );
    println!(
        "{}│{}  {}[2]{}  {}Toggle Aircraft Mode{}           {}Switch Full Detailed / Default{}       {}│{}",
        DIM, RST, WHITE, RST, TEXT, RST, GRAY, RST, DIM, RST
    );
    println!(
        "{}│{}  {}[3]{}  {}Toggle Helicopters Mode{}        {}Switch Full Detailed / Default{}       {}│{}",
        DIM, RST, WHITE, RST, TEXT, RST, GRAY, RST, DIM, RST
    );
    println!(
        "{}│{}  {}[4]{}  {}Search & Edit Vehicles{}         {}Browse & customize unit names{}        {}│{}",
        DIM, RST, WHITE, RST, TEXT, RST, GRAY, RST, DIM, RST
    );
    println!(
        "{}│{}  {}[5]{}  {}Restore Original Game{}          {}Remove mod & revert config.blk{}       {}│{}",
        DIM, RST, WHITE, RST, TEXT, RST, GRAY, RST, DIM, RST
    );
    println!(
        "{}│{}  {}[6]{}  {}Backups & Sync History{}         {}Inspect vault & recent sync logs{}     {}│{}",
        DIM, RST, WHITE, RST, TEXT, RST, GRAY, RST, DIM, RST
    );
    println!(
        "{}│{}  {}[7]{}  {}Change War Thunder Folder{}      {}Auto-detect, browse, or paste path{}   {}│{}",
        DIM, RST, WHITE, RST, TEXT, RST, GRAY, RST, DIM, RST
    );
    println!(
        "{}│{}  {}[8]{}  {}Export / Import Preset JSON{}    {}Save or load custom overrides{}        {}│{}",
        DIM, RST, WHITE, RST, TEXT, RST, GRAY, RST, DIM, RST
    );
    println!(
        "{}│{}  {}[0]{}  {}Exit{}                                                                 {}│{}",
        DIM, RST, GRAY, RST, GRAY, RST, DIM, RST
    );
    println!(
        "{}└────────────────────────────────────────────────────────────────────────────┘{}",
        DIM, RST
    );

    if let Some((ok, msg)) = &state.status_msg {
        println!();
        if *ok {
            println!("  {}[OK]{} {}", GREEN, RST, msg);
        } else {
            println!("  {}[WARN]{} {}", YELLOW, RST, msg);
        }
    }
    println!();
}

fn action_apply(state: &mut CliState) {
    let Some(root) = state.wt_root.clone() else {
        state.status_msg = Some((false, "Select your War Thunder folder first ([7]).".into()));
        return;
    };

    if is_game_running() {
        state.status_msg = Some((
            false,
            "War Thunder is running! Close War Thunder and the Launcher before applying.".into(),
        ));
        return;
    }

    let info = match inspect_installation(&root, LauncherKind::Custom) {
        Ok(i) => i,
        Err(e) => {
            state.status_msg = Some((false, format!("Inspection failed: {}", e)));
            return;
        }
    };
    if info.update_in_progress {
        state.status_msg = Some((
            false,
            "A War Thunder update is currently in progress. Wait for it to finish.".into(),
        ));
        return;
    }

    clear_screen();
    draw_header();
    println!();
    println!("  {}APPLY LOCALIZATION MOD{}", WHITE, RST);
    println!("  {}────────────────────────────────────────────────────────────{}", DIM, RST);
    println!(
        "  {}Target   :{} {}",
        GRAY,
        RST,
        root.to_string_lossy()
    );
    println!(
        "  {}Version  :{} {}",
        GRAY,
        RST,
        info.detected_version.as_deref().unwrap_or("unknown")
    );
    println!(
        "  {}Aircraft :{} {}",
        GRAY,
        RST,
        preset_label(state.profile.global_aircraft_preset)
    );
    println!(
        "  {}Helis    :{} {}",
        GRAY,
        RST,
        preset_label(
            state
                .profile
                .helicopter_preset
                .unwrap_or(state.profile.global_aircraft_preset)
        )
    );
    println!(
        "  {}Safety   :{} Automatic external backup • lang.vromfs.bin stays untouched",
        GRAY, RST
    );
    println!();

    let ans = prompt("  Proceed and apply changes? [Y/n]: ");
    if !ans.is_empty() && !ans.eq_ignore_ascii_case("y") && !ans.eq_ignore_ascii_case("yes") {
        state.status_msg = Some((true, "Apply cancelled.".into()));
        return;
    }

    println!();
    println!("  {}Applying localization layer...{}", GRAY, RST);
    let result = (|| -> Result<String, String> {
        let vault = open_vault()?;
        let engine = AutoSyncEngine::new(&root, &vault).map_err(|e| e.to_string())?;
        let provider = LocalVromfsProvider {
            wt_root: root.clone(),
            metadata: Vec::new(),
        };
        let report = engine
            .sync_with_provider(&provider, &mut state.profile, SyncOptions::default())
            .map_err(|e| e.to_string())?;
        Ok(format!(
            "Applied to War Thunder v{} ({} keys written in {} ms). Launch the game!",
            report.to_version, report.override_keys_written, report.duration_ms
        ))
    })();

    match result {
        Ok(msg) => {
            state.reload();
            state.status_msg = Some((true, msg));
        }
        Err(e) => {
            state.status_msg = Some((false, format!("Apply failed: {}", e)));
        }
    }
}

fn action_toggle_aircraft(state: &mut CliState) {
    let next = if state.profile.global_aircraft_preset == AircraftPreset::Vanilla {
        AircraftPreset::FullDesignation
    } else {
        AircraftPreset::Vanilla
    };
    if state.profile.helicopter_preset.is_none() {
        state.profile.helicopter_preset = Some(state.profile.global_aircraft_preset);
    }
    state.profile.global_aircraft_preset = next;
    match state.save_profile() {
        Ok(_) => {
            state.status_msg = Some((
                true,
                format!(
                    "Aircraft mode set to '{}'. Press [1] Apply Mod to write to game.",
                    preset_label(next)
                ),
            ));
        }
        Err(e) => state.status_msg = Some((false, format!("Failed to save profile: {}", e))),
    }
}

fn action_toggle_helicopters(state: &mut CliState) {
    let current = state
        .profile
        .helicopter_preset
        .unwrap_or(state.profile.global_aircraft_preset);
    let next = if current == AircraftPreset::Vanilla {
        AircraftPreset::FullDesignation
    } else {
        AircraftPreset::Vanilla
    };
    state.profile.helicopter_preset = Some(next);
    match state.save_profile() {
        Ok(_) => {
            state.status_msg = Some((
                true,
                format!(
                    "Helicopters mode set to '{}'. Press [1] Apply Mod to write to game.",
                    preset_label(next)
                ),
            ));
        }
        Err(e) => state.status_msg = Some((false, format!("Failed to save profile: {}", e))),
    }
}

fn action_search_and_edit(state: &mut CliState) {
    if state.catalog.is_empty() {
        state.status_msg = Some((false, "No vehicle catalog loaded. Select game folder first.".into()));
        return;
    }

    let mut query = String::new();
    loop {
        clear_screen();
        draw_header();
        println!();
        println!(
            "  {}SEARCH & EDIT VEHICLES{}  {}(Aircraft & Helicopters — {} total){}",
            WHITE,
            RST,
            GRAY,
            state.catalog.len(),
            RST
        );
        println!(
            "  {}Filter:{} {}",
            GRAY,
            RST,
            if query.is_empty() {
                "(showing first 20)"
            } else {
                &query
            }
        );
        println!();

        let q_low = query.to_lowercase();
        let matches: Vec<&AircraftEntry> = state
            .catalog
            .iter()
            .filter(|a| {
                if q_low.is_empty() {
                    true
                } else {
                    a.clean_name_0.to_lowercase().contains(&q_low)
                        || a.clean_name_1.to_lowercase().contains(&q_low)
                        || a.unit_id.to_lowercase().contains(&q_low)
                        || a.nation.to_lowercase().contains(&q_low)
                }
            })
            .take(20)
            .collect();

        println!(
            "  {}{:<3} {:<5} {:<8} {:<24} {:<26}{}",
            GRAY, "#", "TYPE", "NATION", "GAIJIN DEFAULT (_1)", "WTIDE OUTPUT", RST
        );
        println!(
            "  {}──────────────────────────────────────────────────────────────────────────{}",
            DIM, RST
        );

        for (idx, a) in matches.iter().enumerate() {
            let kind = match a.category {
                VehicleCategory::Helicopter => "HELI",
                _ => "AIR",
            };
            let out_name = compute_preview_name(a, &state.profile);
            let is_ovr = state.profile.manual_overrides.contains_key(&a.unit_id);
            let out_color = if is_ovr { CYAN } else { TEXT };
            let tag = if is_ovr { " *" } else { "" };
            println!(
                "  {}{:<3}{} {}{:<5}{} {}{:<8}{} {}{:<24}{} {}{}{}{}",
                WHITE,
                idx + 1,
                RST,
                GRAY,
                kind,
                RST,
                GRAY,
                truncate_str(&a.nation.to_uppercase(), 7),
                RST,
                GRAY,
                truncate_str(&a.clean_name_1, 23),
                RST,
                out_color,
                truncate_str(&out_name, 24),
                tag,
                RST
            );
        }

        if matches.is_empty() {
            println!("  {}No vehicles matched '{}'.{}", YELLOW, query, RST);
        }

        println!();
        println!(
            "  {}Type a search term (e.g. f-16, ah-64, su-27), a row number (1-{}) to edit, or [0] back.{}",
            GRAY,
            matches.len(),
            RST
        );
        let input = prompt("  > ");
        if input == "0" || input.eq_ignore_ascii_case("q") || input.eq_ignore_ascii_case("back") {
            break;
        }
        if let Ok(num) = input.parse::<usize>() {
            if num >= 1 && num <= matches.len() {
                let unit = matches[num - 1].clone();
                edit_single_unit(state, &unit);
                continue;
            }
        }
        query = input;
    }
}

fn edit_single_unit(state: &mut CliState, unit: &AircraftEntry) {
    clear_screen();
    draw_header();
    println!();
    println!("  {}EDIT VEHICLE OVERRIDE{}", WHITE, RST);
    println!("  {}────────────────────────────────────────────────────────────{}", DIM, RST);
    println!("  {}Unit ID        :{} {}", GRAY, RST, unit.unit_id);
    println!("  {}Full Name (_0) :{} {}", GRAY, RST, unit.clean_name_0);
    println!("  {}Battle (_1)    :{} {}", GRAY, RST, unit.clean_name_1);
    println!(
        "  {}Current Output :{} {}{}{}",
        GRAY,
        RST,
        WHITE,
        compute_preview_name(unit, &state.profile),
        RST
    );
    println!();
    println!("  {}Enter new display name, type 'reset' to revert to default, or leave empty to cancel.{}", GRAY, RST);
    let val = prompt("  New name > ");
    if val.is_empty() {
        return;
    }
    if val.eq_ignore_ascii_case("reset") {
        state.profile.manual_overrides.remove(&unit.unit_id);
        let _ = state.save_profile();
        state.status_msg = Some((
            true,
            format!("Reset '{}' to preset default.", unit.unit_id),
        ));
        return;
    }

    state.profile.manual_overrides.insert(
        unit.unit_id.clone(),
        UnitOverrideEntry::unified(val.clone(), Some(unit.vanilla_0.clone())),
    );
    match state.save_profile() {
        Ok(_) => {
            state.status_msg = Some((
                true,
                format!(
                    "Saved override '{}' -> '{}'. Press [1] Apply Mod to sync.",
                    unit.unit_id, val
                ),
            ));
        }
        Err(e) => {
            state.status_msg = Some((false, format!("Failed to save override: {}", e)));
        }
    }
}

fn action_restore(state: &mut CliState) {
    let Some(root) = state.wt_root.clone() else {
        state.status_msg = Some((false, "No War Thunder folder selected.".into()));
        return;
    };
    if is_game_running() {
        state.status_msg = Some((
            false,
            "War Thunder is running! Close War Thunder before restoring default files.".into(),
        ));
        return;
    }

    let ans = prompt("  Restore original War Thunder localization (removes lang/)? [y/N]: ");
    if !ans.eq_ignore_ascii_case("y") && !ans.eq_ignore_ascii_case("yes") {
        state.status_msg = Some((true, "Restore cancelled.".into()));
        return;
    }

    let res = (|| -> Result<(), String> {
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
    })();

    match res {
        Ok(_) => {
            state.reload();
            state.status_msg = Some((true, "Restored original War Thunder localization.".into()));
        }
        Err(e) => {
            state.status_msg = Some((false, format!("Restore failed: {}", e)));
        }
    }
}

fn action_backups_and_logs(state: &CliState) {
    clear_screen();
    draw_header();
    println!();
    println!("  {}BACKUPS & SYNC HISTORY{}", WHITE, RST);
    println!("  {}──────────────────────────────────────────────────────────────────────────{}", DIM, RST);
    println!(
        "  {}Vault Directory :{} {}",
        GRAY,
        RST,
        state.vault_path.to_string_lossy()
    );
    println!("  {}Safety Backups  :{} {} snapshots", GRAY, RST, state.backup_count);
    println!(
        "  {}Archive Status  :{} lang.vromfs.bin is never modified (Read-Only)",
        GRAY, RST
    );
    println!();
    println!("  {}Recent Sync Logs:{}", WHITE, RST);
    if state.recent_logs.is_empty() {
        println!("  {}  (No sync history yet. Press [1] Apply Mod from the main menu.){}", GRAY, RST);
    } else {
        for log in &state.recent_logs {
            let desc = match &log.from_version {
                Some(from) => format!("v{} -> v{}", from, log.to_version),
                None => format!("Applied v{}", log.to_version),
            };
            println!(
                "    {}•{} {:<32}  {}{:>5} keys{}",
                GREEN, RST, desc, GRAY, log.applied_override_keys, RST
            );
        }
    }
    wait_enter();
}

fn action_change_folder(state: &mut CliState) {
    clear_screen();
    draw_header();
    println!();
    println!("  {}SELECT WAR THUNDER FOLDER{}", WHITE, RST);
    println!("  {}──────────────────────────────────────────────────────────────────────────{}", DIM, RST);

    let detected = detect_installations();
    if !detected.is_empty() {
        println!("  {}Detected installations:{}", GRAY, RST);
        for (i, inst) in detected.iter().enumerate() {
            println!(
                "    {}[{}]{} {} {}(v{}){}",
                WHITE,
                i + 1,
                RST,
                inst.path.to_string_lossy(),
                GRAY,
                inst.detected_version.as_deref().unwrap_or("?"),
                RST
            );
        }
        println!();
    }
    println!("  {}[B]{} Open Windows Folder Browser", WHITE, RST);
    println!("  {}[0]{} Cancel", GRAY, RST);
    println!("  {}Or paste the full path to your War Thunder folder directly.{}", GRAY, RST);
    println!();

    let input = prompt("  Selection or path > ");
    if input.is_empty() || input == "0" {
        return;
    }

    let chosen: Option<PathBuf> = if input.eq_ignore_ascii_case("b") {
        println!("  {}Opening folder dialog...{}", GRAY, RST);
        open_windows_folder_picker().map(PathBuf::from)
    } else if let Ok(n) = input.parse::<usize>() {
        if n >= 1 && n <= detected.len() {
            Some(detected[n - 1].path.clone())
        } else {
            None
        }
    } else {
        let cleaned = input.trim_matches('"');
        Some(PathBuf::from(cleaned))
    };

    if let Some(path) = chosen {
        match state.load_folder(&path) {
            Ok(_) => {
                state.status_msg = Some((
                    true,
                    format!("Loaded {} vehicles from {}", state.catalog.len(), path.to_string_lossy()),
                ));
            }
            Err(e) => {
                state.status_msg = Some((false, format!("Invalid War Thunder folder: {}", e)));
            }
        }
    }
}

fn action_export_import(state: &mut CliState) {
    clear_screen();
    draw_header();
    println!();
    println!("  {}EXPORT / IMPORT PRESET JSON{}", WHITE, RST);
    println!("  {}──────────────────────────────────────────────────────────────────────────{}", DIM, RST);
    println!("  {}[1]{} Export current profile to JSON file", WHITE, RST);
    println!("  {}[2]{} Import profile from JSON file", WHITE, RST);
    println!("  {}[0]{} Back", GRAY, RST);
    println!();

    let choice = prompt("  > ");
    match choice.as_str() {
        "1" => {
            let path = prompt("  Destination path (e.g. wtide_preset.json): ");
            if path.is_empty() {
                return;
            }
            let cleaned = path.trim_matches('"');
            match open_vault().and_then(|v| {
                v.export_profile_json(&state.profile, Path::new(cleaned))
                    .map_err(|e| e.to_string())
            }) {
                Ok(_) => state.status_msg = Some((true, format!("Exported preset to {}", cleaned))),
                Err(e) => state.status_msg = Some((false, format!("Export failed: {}", e))),
            }
        }
        "2" => {
            let path = prompt("  Source JSON path: ");
            if path.is_empty() {
                return;
            }
            let cleaned = path.trim_matches('"');
            match open_vault().and_then(|v| {
                v.import_profile_json(Path::new(cleaned))
                    .map_err(|e| e.to_string())
            }) {
                Ok(imported) => {
                    state.profile = imported;
                    let _ = state.save_profile();
                    state.status_msg = Some((
                        true,
                        format!("Imported preset '{}'. Press [1] Apply Mod to sync.", state.profile.name),
                    ));
                }
                Err(e) => state.status_msg = Some((false, format!("Import failed: {}", e))),
            }
        }
        _ => {}
    }
}

fn run_interactive() {
    let mut state = match CliState::boot() {
        Ok(s) => s,
        Err(e) => {
            eprintln!("{}[ERROR]{} Failed to initialize WTIDE CLI: {}", RED, RST, e);
            wait_enter();
            std::process::exit(1);
        }
    };

    loop {
        draw_main_screen(&state);
        let choice = prompt("  Select an option [0-8]: ");
        match choice.as_str() {
            "1" => action_apply(&mut state),
            "2" => action_toggle_aircraft(&mut state),
            "3" => action_toggle_helicopters(&mut state),
            "4" => action_search_and_edit(&mut state),
            "5" => action_restore(&mut state),
            "6" => action_backups_and_logs(&state),
            "7" => action_change_folder(&mut state),
            "8" => action_export_import(&mut state),
            "0" | "q" | "exit" => {
                println!("\n  {}Goodbye!{}", GRAY, RST);
                break;
            }
            _ => {
                state.status_msg = Some((false, format!("Unknown option '{}'. Enter 0-8.", choice)));
            }
        }
    }
}

fn main() {
    enable_windows_console();
    let args: Vec<String> = std::env::args().collect();
    if args.len() <= 1 {
        run_interactive();
        return;
    }

    let cmd = args[1].as_str();
    match cmd {
        "interactive" | "ui" | "menu" => run_interactive(),
        "apply" => {
            let root = args
                .get(2)
                .map(PathBuf::from)
                .or_else(|| detect_installations().into_iter().next().map(|i| i.path));
            let Some(root) = root else {
                eprintln!("[ERROR] War Thunder folder not found. Pass it as: wtide-cli apply <path>");
                std::process::exit(1);
            };
            if is_game_running() {
                eprintln!("[ERROR] Close War Thunder before applying.");
                std::process::exit(1);
            }
            let vault = open_vault().unwrap_or_else(|e| {
                eprintln!("[ERROR] {}", e);
                std::process::exit(1);
            });
            let mut profile = load_or_create_profile(&vault).unwrap_or_else(|e| {
                eprintln!("[ERROR] {}", e);
                std::process::exit(1);
            });
            let engine = AutoSyncEngine::new(&root, &vault).unwrap_or_else(|e| {
                eprintln!("[ERROR] {}", e);
                std::process::exit(1);
            });
            let provider = LocalVromfsProvider {
                wt_root: root.clone(),
                metadata: Vec::new(),
            };
            match engine.sync_with_provider(&provider, &mut profile, SyncOptions::default()) {
                Ok(r) => println!(
                    "{}[OK]{} Applied WTIDE Mod to War Thunder v{} ({} keys written in {} ms).",
                    GREEN, RST, r.to_version, r.override_keys_written, r.duration_ms
                ),
                Err(e) => {
                    eprintln!("[ERROR] {}", e);
                    std::process::exit(1);
                }
            }
        }
        "restore" => {
            let root = args
                .get(2)
                .map(PathBuf::from)
                .or_else(|| detect_installations().into_iter().next().map(|i| i.path));
            let Some(root) = root else {
                eprintln!("[ERROR] War Thunder folder not found. Pass it as: wtide-cli restore <path>");
                std::process::exit(1);
            };
            if is_game_running() {
                eprintln!("[ERROR] Close War Thunder before restoring.");
                std::process::exit(1);
            }
            let lang_dir = root.join("lang");
            if lang_dir.exists() {
                if let Err(e) = fs::remove_dir_all(&lang_dir) {
                    eprintln!("[ERROR] Failed to remove lang/: {}", e);
                    std::process::exit(1);
                }
            }
            let cfg_path = root.join("config.blk");
            if cfg_path.exists() {
                if let Ok(raw) = fs::read_to_string(&cfg_path) {
                    let updated = ensure_test_localization_in_config_blk(&raw, false);
                    let _ = atomic_write_bytes(&cfg_path, updated.as_bytes());
                }
            }
            println!("{}[OK]{} Restored original War Thunder localization.", GREEN, RST);
        }
        "poc-demo" => {
            if let Err(e) = run_poc_demo() {
                eprintln!("[ERRO] {}", e);
                std::process::exit(1);
            }
        }
        "detect" => run_detect(),
        "status" => {
            if let Some(dir) = args.get(2) {
                run_status(Path::new(dir));
            } else {
                eprintln!("Usage: wtide-cli status <war_thunder_path>");
                std::process::exit(1);
            }
        }
        "inspect-vromfs" => {
            if let Some(dir) = args.get(2) {
                run_inspect_vromfs(Path::new(dir));
            } else {
                eprintln!("Usage: wtide-cli inspect-vromfs <war_thunder_path>");
                std::process::exit(1);
            }
        }
        "--help" | "-h" | "help" => {
            println!("{}WTIDE Mod CLI v{}{}", BOLD, CLI_VERSION, RST);
            println!("  wtide-cli                         - Launch interactive terminal UI");
            println!("  wtide-cli apply [path]            - Apply mod to War Thunder");
            println!("  wtide-cli restore [path]          - Restore original War Thunder localization");
            println!("  wtide-cli detect                  - Detect War Thunder installations");
            println!("  wtide-cli status <path>           - Inspect installation status JSON");
            println!("  wtide-cli inspect-vromfs <path>   - Test read-only lang.vromfs.bin parsing");
        }
        _ => {
            eprintln!("Unknown command '{}'. Run 'wtide-cli --help' for usage.", cmd);
            std::process::exit(1);
        }
    }
}

fn run_detect() {
    println!("Searching for War Thunder installations (read-only)...");
    let found = detect_installations();
    if found.is_empty() {
        println!("No installations found in default Steam / Gaijin paths.");
    } else {
        for inst in &found {
            println!(
                "- {:?} | Launcher: {:?} | Version: {} | CustomLoc: {} | Updating: {}",
                inst.path,
                inst.launcher,
                inst.detected_version.as_deref().unwrap_or("unknown"),
                inst.custom_localization_enabled,
                inst.update_in_progress
            );
        }
    }
    println!("Game running: {}", is_game_running());
}

fn run_status(path: &Path) {
    match inspect_installation(path, LauncherKind::Custom) {
        Ok(info) => {
            println!("{}", serde_json::to_string_pretty(&info).unwrap_or_default());
            println!("Game running: {}", is_game_running());
        }
        Err(e) => {
            eprintln!("[ERROR] {}", e);
            std::process::exit(1);
        }
    }
}

fn run_inspect_vromfs(path: &Path) {
    let t0 = std::time::Instant::now();
    let provider = LocalVromfsProvider {
        wt_root: path.to_path_buf(),
        metadata: Vec::new(),
    };
    match provider.fetch_vanilla() {
        Ok(bundle) => {
            let units_raw = bundle.files.get("units.csv").unwrap();
            let csv = DagorCsv::parse(units_raw).unwrap();
            let aircraft = discover_units_from_csv(&csv, "<English>");
            println!(
                "LocalVromfsProvider OK in {} ms! Version: {} | Files: {} | Vehicles: {}",
                t0.elapsed().as_millis(),
                bundle.version,
                bundle.files.len(),
                aircraft.len()
            );
        }
        Err(e) => {
            eprintln!("[ERROR LocalVromfsProvider] {}", e);
            std::process::exit(1);
        }
    }
}

fn run_poc_demo() -> wtlm_core::error::Result<()> {
    let sandbox = TempSandbox::new("cli_demo")?;
    let wt_root = sandbox.path().join("WarThunder_Sandbox");
    let vault_root = sandbox.path().join("WTLM_Vault");

    init_sandbox_wt_root(&wt_root)?;
    let factory_cfg_hash = hash_file_blake3(&wt_root.join("config.blk"))?;
    let vault = JsonVault::open(&vault_root)?;
    let engine = AutoSyncEngine::new(&wt_root, &vault)?;

    let provider_v1 = SandboxMockProvider::war_thunder_v1();
    let bundle_v1 = provider_v1.fetch_vanilla()?;
    let csv_v1 = DagorCsv::parse(bundle_v1.files.get("units.csv").unwrap())?;
    let catalog_v1 = build_aircraft_catalog(&csv_v1, &bundle_v1.metadata, "<English>");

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
    vault.save_profile(&profile)?;

    let r1 = engine.sync_with_provider(&provider_v1, &mut profile, SyncOptions::default())?;
    let factory_backup_id = r1.backup_id.clone();

    let provider_v2 = SandboxMockProvider::war_thunder_v2_updated();
    let _ = engine.sync_with_provider(&provider_v2, &mut profile, SyncOptions::default())?;

    let pre_fault_hashes = hash_directory_blake3(&wt_root.join("lang"))?;
    let _ = engine.sync_with_provider(
        &provider_v2,
        &mut profile,
        SyncOptions {
            inject_commit_fault: true,
        },
    );
    let post_rollback_hashes = hash_directory_blake3(&wt_root.join("lang"))?;
    assert_eq!(pre_fault_hashes, post_rollback_hashes);

    engine.restore_factory_vanilla(&factory_backup_id)?;
    let restored_cfg_hash = hash_file_blake3(&wt_root.join("config.blk"))?;
    assert_eq!(factory_cfg_hash, restored_cfg_hash);

    println!("POC demo completed successfully.");
    Ok(())
}
