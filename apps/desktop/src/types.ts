export type AircraftPreset =
  | "vanilla"
  | "full_designation"
  | "tactical_short"
  | "generic_family";

export type VehicleCategory =
  | "aircraft"
  | "helicopter"
  | "ground"
  | "naval"
  | "unknown";

export type AircraftRole = "fighter" | "strike" | "bomber" | "interceptor";

export interface DetectedInstallation {
  path: string;
  launcher: "steam" | "gaijin_standalone" | "custom";
  has_config_blk: boolean;
  has_lang_vromfs: boolean;
  has_lang_dir: boolean;
  custom_localization_enabled: boolean;
  detected_version: string | null;
  lang_vromfs_blake3: string | null;
  update_in_progress: boolean;
}

export interface AircraftEntry {
  unit_id: string;
  image_slug: string;
  category: VehicleCategory;
  nation: string;
  rank: number;
  battle_rating: number;
  role: AircraftRole;
  vanilla_shop: string;
  vanilla_0: string;
  vanilla_1: string;
  vanilla_2: string;
  clean_name_shop: string;
  clean_name_0: string;
  clean_name_1: string;
  prefix_symbol: string | null;
}

export interface UnitOverrideEntry {
  shop: string | null;
  short_0: string | null;
  medium_1: string | null;
  reduced_2: string | null;
  last_seen_vanilla_0: string | null;
  orphaned_in_game: boolean;
}

export interface UserProfile {
  schema_version: number;
  id: string;
  name: string;
  global_aircraft_preset: AircraftPreset;
  helicopter_preset?: AircraftPreset | null;
  ground_preset?: AircraftPreset | null;
  manual_overrides: Record<string, UnitOverrideEntry>;
  updated_at_ms: number;
}

export interface SyncLogEntry {
  timestamp_ms: number;
  from_version: string | null;
  to_version: string;
  provider_used: string;
  new_aircraft_detected: string[];
  vanilla_changed_conflicts: string[];
  orphaned_overrides: string[];
  applied_override_keys: number;
  duration_ms: number;
  status: string;
}

export interface DetectionResponse {
  installations: DetectedInstallation[];
  game_running: boolean;
}

export interface WorkspacePayload {
  installation: DetectedInstallation;
  aircraft: AircraftEntry[];
  profile: UserProfile;
  mod_active: boolean;
  needs_sync: boolean;
  last_synced_version: string | null;
  game_running: boolean;
  recent_logs: SyncLogEntry[];
  backup_count: number;
  vault_path: string;
  vromfs_hash_short: string;
}

export interface DiffPreviewItem {
  unit_id: string;
  suffix: string;
  before: string;
  after: string;
}

export interface SyncResponse {
  from_version: string | null;
  to_version: string;
  aircraft_total: number;
  new_aircraft: string[];
  vanilla_conflicts: string[];
  orphaned_overrides: string[];
  override_keys_written: number;
  duration_ms: number;
}
