// crates/wtlm-core/src/catalog.rs
use crate::parser::DagorCsv;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VehicleCategory {
    Aircraft,
    Ground,
    Helicopter,
    Naval,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AircraftRole {
    Fighter,
    Strike,
    Bomber,
    Interceptor,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MarkerSuffix {
    Shop,
    Short0,
    Medium1,
    Reduced2,
}

impl MarkerSuffix {
    pub fn as_str(&self) -> &'static str {
        match self {
            MarkerSuffix::Shop => "_shop",
            MarkerSuffix::Short0 => "_0",
            MarkerSuffix::Medium1 => "_1",
            MarkerSuffix::Reduced2 => "_2",
        }
    }

    pub fn all() -> [MarkerSuffix; 4] {
        [
            MarkerSuffix::Shop,
            MarkerSuffix::Short0,
            MarkerSuffix::Medium1,
            MarkerSuffix::Reduced2,
        ]
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AircraftPreset {
    /// Mantém exatamente os valores originais da Gaijin.
    Vanilla,
    /// Usa a designação completa (_0) de forma consistente em todos os marcadores (_shop, _0, _1, _2).
    FullDesignation,
    /// Designação tática abreviada limpa para leitura rápida em combate aéreo.
    TacticalShort,
    /// Designação genérica por família de célula (ex.: "F-16", "MiG-29", "Su-27").
    GenericFamily,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnitMetadata {
    pub unit_id: String,
    pub category: VehicleCategory,
    pub nation: String,
    pub rank: u8,
    pub battle_rating: f32,
    pub role: Option<AircraftRole>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AircraftEntry {
    pub unit_id: String,
    pub image_slug: String,
    pub category: VehicleCategory,
    pub nation: String,
    pub rank: u8,
    pub battle_rating: f32,
    pub role: AircraftRole,
    pub vanilla_shop: String,
    pub vanilla_0: String,
    pub vanilla_1: String,
    pub vanilla_2: String,
    pub clean_name_shop: String,
    pub clean_name_0: String,
    pub clean_name_1: String,
    pub prefix_symbol: Option<String>,
}

/// Separa símbolos especiais internos da fonte do War Thunder (ex.: `␗`, `▀`, `▄`, `▃`, `▂`, `◄`, PUA)
/// e normaliza `\u{00A0}` em espaço comum para exibição limpa na UI.
pub fn split_wt_prefix_symbol(text: &str) -> (Option<char>, String) {
    let normalized = text.replace('\u{00A0}', " ");
    let trimmed = normalized.trim();
    let mut chars = trimmed.chars();
    if let Some(first) = chars.next() {
        if is_wt_symbol_char(first) {
            let rest = chars.as_str().trim_start().to_string();
            let cleaned = strip_wt_symbols(&rest);
            return (Some(first), cleaned);
        }
    }
    (None, strip_wt_symbols(trimmed))
}

fn is_wt_symbol_char(ch: char) -> bool {
    matches!(
        ch,
        '\u{2400}'..='\u{243F}' // Control Pictures (␗, ␙, ␠, etc.)
            | '\u{2580}'..='\u{259F}' // Block Elements (▀, ▄, ▃, ▂, etc.)
            | '\u{25A0}'..='\u{25FF}' // Geometric Shapes (◄, ►, ◊, etc.)
            | '\u{2600}'..='\u{27BF}' // Misc Symbols & Dingbats (☢, ★, ☆, ✠, etc.)
            | '\u{2B00}'..='\u{2BFF}' // Misc Symbols and Arrows
            | '\u{E000}'..='\u{F8FF}' // Private Use Area
    )
}

fn strip_wt_symbols(text: &str) -> String {
    text.replace('\u{00A0}', " ")
        .chars()
        .filter(|&c| !is_wt_symbol_char(c))
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

impl AircraftEntry {
    pub fn vanilla_for(&self, suffix: MarkerSuffix) -> &str {
        match suffix {
            MarkerSuffix::Shop => &self.vanilla_shop,
            MarkerSuffix::Short0 => &self.vanilla_0,
            MarkerSuffix::Medium1 => &self.vanilla_1,
            MarkerSuffix::Reduced2 => &self.vanilla_2,
        }
    }

    /// Calcula o rótulo algorítmico para um preset preservando o símbolo interno do jogo quando aplicável.
    pub fn compute_preset_label(&self, preset: AircraftPreset, suffix: MarkerSuffix) -> String {
        let with_prefix = |base_clean: &str| -> String {
            match &self.prefix_symbol {
                Some(sym) => format!("{}{}", sym, base_clean),
                None => base_clean.to_string(),
            }
        };

        match preset {
            AircraftPreset::Vanilla => self.vanilla_for(suffix).to_string(),
            AircraftPreset::FullDesignation => {
                // Garante designação completa detalhada em todos os marcadores (_shop, _0, _1, _2)
                with_prefix(&self.clean_name_0)
            }
            AircraftPreset::TacticalShort => match suffix {
                MarkerSuffix::Shop => self.vanilla_shop.clone(),
                MarkerSuffix::Short0 | MarkerSuffix::Medium1 => {
                    with_prefix(&shorten_tactical(&self.clean_name_0))
                }
                MarkerSuffix::Reduced2 => extract_family_name(&self.clean_name_1),
            },
            AircraftPreset::GenericFamily => match suffix {
                MarkerSuffix::Shop => self.vanilla_shop.clone(),
                MarkerSuffix::Short0 => self.vanilla_0.clone(),
                MarkerSuffix::Medium1 | MarkerSuffix::Reduced2 => {
                    extract_family_name(&self.clean_name_1)
                }
            },
        }
    }
}

/// Agrupa as 4 chaves (_shop, _0, _1, _2) de cada aeronave a partir de `units.csv` + catálogo de metadados.
pub fn build_aircraft_catalog(
    units_csv: &DagorCsv,
    metadata: &[UnitMetadata],
    primary_lang_col: &str,
) -> BTreeMap<String, AircraftEntry> {
    let mut catalog = BTreeMap::new();

    for meta in metadata {
        if meta.category != VehicleCategory::Aircraft {
            continue;
        }
        let k_shop = format!("{}_shop", meta.unit_id);
        let k_0 = format!("{}_0", meta.unit_id);
        let k_1 = format!("{}_1", meta.unit_id);
        let k_2 = format!("{}_2", meta.unit_id);

        let v_0 = match units_csv.get_value(&k_0, primary_lang_col) {
            Some(v) => v.to_string(),
            None => continue,
        };
        let v_shop = units_csv
            .get_value(&k_shop, primary_lang_col)
            .unwrap_or(&v_0)
            .to_string();
        let v_1 = units_csv
            .get_value(&k_1, primary_lang_col)
            .unwrap_or(&v_0)
            .to_string();
        let v_2 = units_csv
            .get_value(&k_2, primary_lang_col)
            .unwrap_or(&v_1)
            .to_string();

        let (sym_0, clean_0) = split_wt_prefix_symbol(&v_0);
        let (sym_shop, clean_shop) = split_wt_prefix_symbol(&v_shop);
        let (_, clean_1) = split_wt_prefix_symbol(&v_1);
        let prefix_symbol = sym_0.or(sym_shop).map(|c| c.to_string());

        catalog.insert(
            meta.unit_id.clone(),
            AircraftEntry {
                unit_id: meta.unit_id.clone(),
                image_slug: meta.unit_id.clone(),
                category: meta.category,
                nation: meta.nation.clone(),
                rank: meta.rank,
                battle_rating: meta.battle_rating,
                role: meta.role.unwrap_or(AircraftRole::Fighter),
                vanilla_shop: v_shop,
                vanilla_0: v_0,
                vanilla_1: v_1,
                vanilla_2: v_2,
                clean_name_shop: clean_shop,
                clean_name_0: clean_0,
                clean_name_1: clean_1,
                prefix_symbol,
            },
        );
    }

    catalog
}

/// Descoberta automática zero-manutenção: agrupa todos os veículos que possuem chaves `_shop` / `_0`
/// diretamente de qualquer `units.csv` oficial do War Thunder, classificando Aeronaves vs demais classes.
pub fn discover_units_from_csv(
    units_csv: &DagorCsv,
    primary_lang_col: &str,
) -> BTreeMap<String, AircraftEntry> {
    let mut base_ids = std::collections::BTreeSet::new();
    for row in &units_csv.rows {
        if let Some(base) = row.id.strip_suffix("_shop") {
            if !base.is_empty() && units_csv.contains_key(&format!("{}_0", base)) {
                base_ids.insert(base.to_string());
            }
        }
    }

    let mut catalog = BTreeMap::new();
    for unit_id in base_ids {
        let k_shop = format!("{}_shop", unit_id);
        let k_0 = format!("{}_0", unit_id);
        let k_1 = format!("{}_1", unit_id);
        let k_2 = format!("{}_2", unit_id);

        let v_0 = match units_csv.get_value(&k_0, primary_lang_col) {
            Some(v) if !v.trim().is_empty() => v.to_string(),
            _ => continue,
        };
        let v_shop = units_csv
            .get_value(&k_shop, primary_lang_col)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&v_0)
            .to_string();
        let v_1 = units_csv
            .get_value(&k_1, primary_lang_col)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&v_0)
            .to_string();
        let v_2 = units_csv
            .get_value(&k_2, primary_lang_col)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&v_1)
            .to_string();

        let (category, nation, image_slug) = resolve_unit_details(&unit_id, &v_shop);
        if !matches!(
            category,
            VehicleCategory::Aircraft | VehicleCategory::Helicopter | VehicleCategory::Ground
        ) {
            continue;
        }
        let role = infer_aircraft_role(&unit_id, &v_0);
        let (sym_0, clean_0) = split_wt_prefix_symbol(&v_0);
        let (sym_shop, clean_shop) = split_wt_prefix_symbol(&v_shop);
        let (_, clean_1) = split_wt_prefix_symbol(&v_1);
        let prefix_symbol = sym_0.or(sym_shop).map(|c| c.to_string());

        catalog.insert(
            unit_id.clone(),
            AircraftEntry {
                unit_id,
                image_slug,
                category,
                nation,
                rank: 0,
                battle_rating: 0.0,
                role,
                vanilla_shop: v_shop,
                vanilla_0: v_0,
                vanilla_1: v_1,
                vanilla_2: v_2,
                clean_name_shop: clean_shop,
                clean_name_0: clean_0,
                clean_name_1: clean_1,
                prefix_symbol,
            },
        );
    }

    catalog
}

fn classify_unit_id(id: &str) -> VehicleCategory {
    let lower = id.to_ascii_lowercase();

    // Unidades navais
    if lower.contains("_destroyer")
        || lower.contains("_cruiser")
        || lower.contains("_battleship")
        || lower.contains("_battlecruiser")
        || lower.contains("_frigate")
        || lower.contains("_corvette")
        || lower.contains("_gunboat")
        || lower.contains("_torpedo_boat")
        || lower.contains("_sub_chaser")
        || lower.contains("_minesweeper")
        || lower.contains("_mtb_")
        || lower.contains("_pt_")
        || lower.contains("_lcs_")
        || lower.starts_with("uss_")
        || lower.starts_with("hms_")
        || lower.starts_with("ijn_")
        || lower.starts_with("rn_")
    {
        return VehicleCategory::Naval;
    }

    // Helicópteros
    if lower.starts_with("ah_")
        || lower.starts_with("ah-")
        || lower.starts_with("uh_")
        || lower.starts_with("uh-")
        || lower.starts_with("mi_")
        || lower.starts_with("mi-")
        || lower.starts_with("ka_")
        || lower.starts_with("ka-")
        || lower.starts_with("oh_")
        || lower.starts_with("sa_")
        || lower.starts_with("ec_")
        || lower.starts_with("bo_105")
        || lower.starts_with("lynx_")
        || lower.starts_with("g_lynx")
        || lower.starts_with("scout_ah")
        || lower.starts_with("wasp_has")
        || lower.starts_with("z_9")
        || lower.starts_with("z_10")
        || lower.starts_with("z_11")
        || lower.starts_with("z_19")
        || lower.starts_with("a_129")
        || lower.starts_with("a129")
        || lower.starts_with("ab_205")
        || lower.starts_with("hkp")
        || lower.starts_with("ahs")
        || lower.starts_with("tiger_")
        || lower.starts_with("roovalk")
        || lower.starts_with("rooivalk")
        || lower.contains("_heli")
    {
        return VehicleCategory::Helicopter;
    }

    // Veículos terrestres no War Thunder quase sempre começam com prefixo de nação + '_'
    const GROUND_PREFIXES: &[&str] = &[
        "us_", "germ_", "ussr_", "uk_", "jp_", "cn_", "it_", "fr_", "sw_", "il_",
    ];
    if GROUND_PREFIXES.iter().any(|p| lower.starts_with(p)) {
        return VehicleCategory::Ground;
    }

    // Ignorar drones/IA/objetos auxiliares e clones não-jogáveis de killstreak/tutorial
    if lower.starts_with("ucav_")
        || lower.starts_with("uav_")
        || lower.starts_with("ai_")
        || lower.starts_with("structures/")
        || lower.ends_with("_killstreak")
        || lower.contains("_killstreak_")
        || lower.ends_with("_tutorial")
    {
        return VehicleCategory::Unknown;
    }

    VehicleCategory::Aircraft
}

fn parse_cat_str(cat: &str) -> VehicleCategory {
    match cat {
        "aircraft" => VehicleCategory::Aircraft,
        "helicopter" => VehicleCategory::Helicopter,
        "ground" => VehicleCategory::Ground,
        _ => VehicleCategory::Unknown,
    }
}

/// Resolve categoria (Aircraft / Helicopter / Ground), nação oficial e slug de imagem
/// usando o catálogo oficial `wpcost.blkx` (excluindo navais) com fallback automático para variantes legadas.
fn resolve_unit_details(unit_id: &str, shop_name: &str) -> (VehicleCategory, String, String) {
    use crate::wpcost_data::OFFICIAL_UNITS;

    let heuristic_cat = classify_unit_id(unit_id);
    if matches!(heuristic_cat, VehicleCategory::Naval | VehicleCategory::Unknown) {
        return (heuristic_cat, "other".into(), unit_id.to_ascii_lowercase());
    }

    let lower = unit_id.to_ascii_lowercase();
    if let Ok(idx) = OFFICIAL_UNITS.binary_search_by_key(&lower.as_str(), |&(k, _, _)| k) {
        let (slug, nat, cat) = OFFICIAL_UNITS[idx];
        return (parse_cat_str(cat), nat.to_string(), slug.to_string());
    }

    let hyphenated = lower.replace('_', "-");
    if let Ok(idx) = OFFICIAL_UNITS.binary_search_by_key(&hyphenated.as_str(), |&(k, _, _)| k) {
        let (slug, nat, cat) = OFFICIAL_UNITS[idx];
        return (parse_cat_str(cat), nat.to_string(), slug.to_string());
    }

    let underscored = lower.replace('-', "_");
    if let Ok(idx) = OFFICIAL_UNITS.binary_search_by_key(&underscored.as_str(), |&(k, _, _)| k) {
        let (slug, nat, cat) = OFFICIAL_UNITS[idx];
        return (parse_cat_str(cat), nat.to_string(), slug.to_string());
    }

    let p_us = format!("{}_", underscored);
    let p_hy = format!("{}-", hyphenated);
    let sibling = OFFICIAL_UNITS
        .iter()
        .filter(|&&(k, _, _)| {
            k.starts_with(&p_us)
                || k.starts_with(&p_hy)
                || k.starts_with(&format!("{}b_", underscored))
                || k.starts_with(&format!("{}j_", underscored))
        })
        .min_by_key(|&&(k, _, _)| k.len());

    if let Some(&(slug, nat, cat)) = sibling {
        return (parse_cat_str(cat), nat.to_string(), slug.to_string());
    }

    (heuristic_cat, infer_nation(unit_id, shop_name), lower)
}

fn infer_nation(id: &str, shop_name: &str) -> String {
    if shop_name.contains('␗') || id.contains("_china") {
        return "china".into();
    }
    if shop_name.contains('▄') || id.contains("_germany") {
        return "germany".into();
    }
    if shop_name.contains('▀') || id.contains("_britain") {
        return "britain".into();
    }
    if shop_name.contains('▂') || id.contains("_japan") {
        return "japan".into();
    }
    if shop_name.contains('▃') || id.contains("_italy") {
        return "italy".into();
    }
    if shop_name.contains('▄') || id.contains("_france") {
        return "france".into();
    }
    if shop_name.contains('◄') || id.contains("_israel") {
        return "israel".into();
    }
    if id.contains("_sweden") || id.contains("_finland") || id.starts_with("saab_") || id.starts_with("j29") || id.starts_with("j35") || id.starts_with("ja37") || id.starts_with("jas39") {
        return "sweden".into();
    }
    if id.starts_with("mig") || id.starts_with("su_") || id.starts_with("su-") || id.starts_with("yak") || id.starts_with("la-") || id.starts_with("il-") || id.starts_with("tu-") || id.starts_with("pe-") || id.starts_with("i-") {
        return "ussr".into();
    }
    if id.starts_with("bf-") || id.starts_with("bf_") || id.starts_with("fw-") || id.starts_with("fw_") || id.starts_with("me-") || id.starts_with("he-") || id.starts_with("ju-") || id.starts_with("do-") || id.starts_with("ta-") || id.starts_with("ar-") {
        return "germany".into();
    }
    if id.starts_with("spitfire") || id.starts_with("hurricane") || id.starts_with("typhoon") || id.starts_with("tempest") || id.starts_with("lancaster") || id.starts_with("meteor") || id.starts_with("hunter") || id.starts_with("harrier") || id.starts_with("tornado") || id.starts_with("ef_") {
        return "britain".into();
    }
    if id.starts_with("a5m") || id.starts_with("a6m") || id.starts_with("a7m") || id.starts_with("b5n") || id.starts_with("b6n") || id.starts_with("b7a") || id.starts_with("c6n") || id.starts_with("d3a") || id.starts_with("d4y") || id.starts_with("f1m") || id.starts_with("g4m") || id.starts_with("g5n") || id.starts_with("g8n") || id.starts_with("h6k") || id.starts_with("h8k") || id.starts_with("j1n") || id.starts_with("j2m") || id.starts_with("j5n") || id.starts_with("j6k") || id.starts_with("j7w") || id.starts_with("j8m") || id.starts_with("ki-") || id.starts_with("ki_") || id.starts_with("n1k") || id.starts_with("p1y") || id.starts_with("r2y") || id.starts_with("f-15j") || id.starts_with("f_15j") || id.starts_with("f-2") {
        return "japan".into();
    }
    if id.starts_with("mirage") || id.starts_with("rafale") || id.starts_with("etendard") || id.starts_with("mystere") || id.starts_with("ouragan") || id.starts_with("d520") || id.starts_with("vb_") {
        return "france".into();
    }
    if id.starts_with("g_5") || id.starts_with("mc-") || id.starts_with("mc_") || id.starts_with("re_") || id.starts_with("sm_") || id.starts_with("amx") {
        return "italy".into();
    }
    if id.starts_with("f-") || id.starts_with("f_") || id.starts_with("p-") || id.starts_with("p_") || id.starts_with("a-") || id.starts_with("a_") || id.starts_with("b-") || id.starts_with("b_") || id.starts_with("f4") || id.starts_with("f8") || id.starts_with("f14") || id.starts_with("f15") || id.starts_with("f16") || id.starts_with("f18") {
        return "usa".into();
    }
    "other".into()
}

fn infer_aircraft_role(id: &str, name: &str) -> AircraftRole {
    let lower_id = id.to_ascii_lowercase();
    let lower_name = name.to_ascii_lowercase();
    if lower_id.starts_with("b-")
        || lower_id.starts_with("b_")
        || lower_id.starts_with("tu-")
        || lower_id.starts_with("pe-")
        || lower_id.starts_with("he-111")
        || lower_id.starts_with("he-177")
        || lower_id.starts_with("ju-88")
        || lower_id.starts_with("ju-288")
        || lower_id.contains("lancaster")
        || lower_id.contains("halifax")
        || lower_id.contains("wellington")
        || lower_id.contains("b17")
        || lower_id.contains("b24")
        || lower_id.contains("b29")
    {
        return AircraftRole::Bomber;
    }
    if lower_id.starts_with("a-")
        || lower_id.starts_with("a_")
        || lower_id.starts_with("su-25")
        || lower_id.starts_with("su_25")
        || lower_id.starts_with("il-2")
        || lower_id.starts_with("il-10")
        || lower_id.starts_with("ju-87")
        || lower_id.contains("strike")
        || lower_id.contains("harrier")
        || lower_id.contains("av-8")
        || lower_id.contains("av_8")
        || lower_id.contains("amx")
        || lower_id.contains("a10")
        || lower_name.contains("thunderbolt ii")
    {
        return AircraftRole::Strike;
    }
    AircraftRole::Fighter
}

fn shorten_tactical(full: &str) -> String {
    let cleaned = full
        .replace("Block ", "Blk.")
        .replace("Fighting Falcon", "")
        .replace("Eagle", "")
        .replace("Flanker", "")
        .replace("Fulcrum", "")
        .replace("  ", " ");
    cleaned.trim().to_string()
}

fn extract_family_name(short: &str) -> String {
    let trimmed = short.trim();
    if let Some((head, _)) = trimmed.split_once(' ') {
        if head.len() >= 3 {
            return head.to_string();
        }
    }
    trimmed.to_string()
}
