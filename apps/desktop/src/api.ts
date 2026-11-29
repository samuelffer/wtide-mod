import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type {
  DetectionResponse,
  DiffPreviewItem,
  SyncResponse,
  UserProfile,
  WorkspacePayload,
} from "./types";

export const api = {
  detectInstallations: () => invoke<DetectionResponse>("detect_game_installations"),

  loadWorkspace: (wtRoot: string) =>
    invoke<WorkspacePayload>("load_workspace", { wtRoot }),

  saveProfile: (profile: UserProfile) =>
    invoke<void>("save_user_profile", { profile }),

  previewSync: (wtRoot: string, profile: UserProfile) =>
    invoke<DiffPreviewItem[]>("preview_sync", { wtRoot, profile }),

  applySync: (wtRoot: string, profile: UserProfile) =>
    invoke<SyncResponse>("apply_sync", { wtRoot, profile }),

  restoreOriginal: (wtRoot: string) =>
    invoke<void>("restore_original", { req: { wt_root: wtRoot } }),

  exportPreset: async (profile: UserProfile) => {
    const dest = await save({
      defaultPath: `${profile.id}_preset.json`,
      filters: [{ name: "WTLM Preset JSON", extensions: ["json"] }],
    });
    if (!dest) return false;
    await invoke<void>("export_preset_file", { profile, destPath: dest });
    return true;
  },

  importPreset: async () => {
    const src = await open({
      multiple: false,
      filters: [{ name: "WTLM Preset JSON", extensions: ["json"] }],
    });
    if (!src || Array.isArray(src)) return null;
    return invoke<UserProfile>("import_preset_file", { srcPath: src });
  },

  pickGameFolder: async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Selecione a pasta principal do War Thunder",
    });
    if (!selected || Array.isArray(selected)) return null;
    return selected;
  },
};
