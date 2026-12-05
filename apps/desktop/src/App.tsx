import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FolderOpen,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
} from "lucide-react";
import { api } from "./api";
import { AircraftThumb } from "./components/AircraftThumb";
import { NationFlag } from "./components/NationFlag";
import type {
  AircraftEntry,
  AircraftPreset,
  UnitOverrideEntry,
  UserProfile,
  VehicleCategory,
  WorkspacePayload,
} from "./types";

const APP_VERSION = "0.1.9";
const GITHUB_REPO_URL = "https://github.com/samuelffer/wtide-mod";
const UPDATE_MANIFEST_URL =
  "https://raw.githubusercontent.com/samuelffer/wtide-mod/antigravity/build/version.json";

type ActiveTab = "all" | "aircraft" | "helicopter";

interface UpdateInfo {
  version: string;
  download_url: string;
}

const NATIONS = [
  { id: "all", label: "All Nations" },
  { id: "usa", label: "USA" },
  { id: "germany", label: "Germany" },
  { id: "ussr", label: "USSR" },
  { id: "britain", label: "Great Britain" },
  { id: "japan", label: "Japan" },
  { id: "china", label: "China" },
  { id: "italy", label: "Italy" },
  { id: "france", label: "France" },
  { id: "sweden", label: "Sweden" },
  { id: "israel", label: "Israel" },
];

const CATEGORY_SHORT: Record<string, string> = {
  aircraft: "AIR",
  helicopter: "HELI",
};

function isNewerVersion(remote: string, current: string): boolean {
  const r = remote.split(".").map((n) => parseInt(n, 10) || 0);
  const c = current.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(r.length, c.length); i++) {
    const rv = r[i] ?? 0;
    const cv = c[i] ?? 0;
    if (rv > cv) return true;
    if (rv < cv) return false;
  }
  return false;
}

function getPresetForCategory(
  profile: UserProfile,
  category: VehicleCategory
): AircraftPreset {
  if (category === "helicopter") {
    return profile.helicopter_preset ?? profile.global_aircraft_preset;
  }
  return profile.global_aircraft_preset;
}

function computePreviewName(
  a: AircraftEntry,
  profile: UserProfile,
  override?: UnitOverrideEntry
): string {
  if (override?.medium_1) return override.medium_1;
  if (override?.short_0) return override.short_0;
  const preset = getPresetForCategory(profile, a.category);
  return preset === "full_designation" ? a.clean_name_0 : a.clean_name_1;
}

export default function App() {
  const [wtRoot, setWtRoot] = useState<string>("");
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [tab, setTab] = useState<ActiveTab>("all");
  const [search, setSearch] = useState("");
  const [nation, setNation] = useState("all");
  const [onlyModified, setOnlyModified] = useState(false);

  const [showActivateConfirm, setShowActivateConfirm] = useState(false);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [simpleMode, setSimpleMode] = useState(true);
  const [draftUnified, setDraftUnified] = useState("");
  const [draftShop, setDraftShop] = useState("");
  const [draft0, setDraft0] = useState("");
  const [draft1, setDraft1] = useState("");
  const [draft2, setDraft2] = useState("");

  const [pendingUpdate, setPendingUpdate] = useState<UpdateInfo | null>(null);
  const [showUpdatePrompt, setShowUpdatePrompt] = useState(false);
  const [updatingApp, setUpdatingApp] = useState(false);

  const [busy, setBusy] = useState(false);
  const [loadingBoot, setLoadingBoot] = useState(true);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null
  );

  const notify = (kind: "ok" | "err", text: string) => {
    setBanner({ kind, text });
    window.setTimeout(() => setBanner(null), 5000);
  };

  async function checkUpdates() {
    try {
      const res = await fetch(`${UPDATE_MANIFEST_URL}?t=${Date.now()}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as UpdateInfo;
      if (data.version && isNewerVersion(data.version, APP_VERSION)) {
        setPendingUpdate(data);
        setShowUpdatePrompt(true);
      }
    } catch {
      // Offline or manifest unavailable
    }
  }

  async function bootDetect() {
    setLoadingBoot(true);
    try {
      const det = await api.detectInstallations();
      if (det.installations.length > 0) {
        const firstPath = det.installations[0].path;
        setWtRoot(firstPath);
        const ws = await api.loadWorkspace(firstPath);
        setWorkspace(ws);
        if (ws.game_running) {
          void api.showWarningDialog(
            "War Thunder is currently running.\n\nPlease close War Thunder before editing or applying localization changes.",
            "Close War Thunder To Edit"
          );
        }
      }
    } catch (e) {
      notify("err", `Failed to read War Thunder folder: ${String(e)}`);
    } finally {
      setLoadingBoot(false);
    }
  }

  useEffect(() => {
    void bootDetect();
    void checkUpdates();
  }, []);

  async function handleRunSelfUpdate() {
    if (!pendingUpdate) return;
    setUpdatingApp(true);
    try {
      await api.performSelfUpdate(pendingUpdate.download_url);
    } catch (e) {
      setUpdatingApp(false);
      setShowUpdatePrompt(false);
      notify("err", `Update failed: ${String(e)}`);
    }
  }

  async function handleSelectFolder() {
    const picked = await api.pickGameFolder();
    if (!picked) return;
    setBusy(true);
    try {
      setWtRoot(picked);
      const ws = await api.loadWorkspace(picked);
      setWorkspace(ws);
      notify("ok", `Loaded ${ws.aircraft.length} vehicles safely.`);
      if (ws.game_running) {
        void api.showWarningDialog(
          "War Thunder is currently running.\n\nPlease close War Thunder before editing or applying localization changes.",
          "Close War Thunder To Edit"
        );
      }
    } catch (e) {
      notify("err", String(e));
    } finally {
      setBusy(false);
    }
  }

  async function ensureGameClosed(): Promise<boolean> {
    if (!workspace || !wtRoot) return false;
    try {
      const refreshed = await api.loadWorkspace(wtRoot);
      setWorkspace(refreshed);
      if (refreshed.game_running) {
        await api.showWarningDialog(
          "War Thunder is currently running.\n\nPlease close War Thunder before editing or applying localization changes.",
          "Close War Thunder To Edit"
        );
        return false;
      }
      return true;
    } catch {
      if (workspace.game_running) {
        await api.showWarningDialog(
          "War Thunder is currently running.\n\nPlease close War Thunder before editing or applying localization changes.",
          "Close War Thunder To Edit"
        );
        return false;
      }
      return true;
    }
  }

  async function handleModeChange(preset: "full_designation" | "vanilla") {
    if (!workspace) return;
    const prev = workspace.profile;
    let updated: UserProfile;

    if (tab === "aircraft") {
      updated = {
        ...prev,
        global_aircraft_preset: preset,
        helicopter_preset: prev.helicopter_preset ?? prev.global_aircraft_preset,
      };
    } else if (tab === "helicopter") {
      updated = { ...prev, helicopter_preset: preset };
    } else {
      updated = {
        ...prev,
        global_aircraft_preset: preset,
        helicopter_preset: preset,
      };
    }

    setWorkspace({ ...workspace, profile: updated });
    await api.saveProfile(updated);
  }

  async function saveInspector() {
    if (!workspace || !selectedVehicle) return;
    if (!(await ensureGameClosed())) return;
    const entry: UnitOverrideEntry = simpleMode
      ? {
          shop: draftUnified.trim() || null,
          short_0: draftUnified.trim() || null,
          medium_1: draftUnified.trim() || null,
          reduced_2: draftUnified.trim() || null,
          last_seen_vanilla_0: selectedVehicle.vanilla_0,
          orphaned_in_game: false,
        }
      : {
          shop: draftShop.trim() || null,
          short_0: draft0.trim() || null,
          medium_1: draft1.trim() || null,
          reduced_2: draft2.trim() || null,
          last_seen_vanilla_0: selectedVehicle.vanilla_0,
          orphaned_in_game: false,
        };

    const nextProfile = {
      ...workspace.profile,
      manual_overrides: {
        ...workspace.profile.manual_overrides,
        [selectedVehicle.unit_id]: entry,
      },
    };
    setWorkspace({ ...workspace, profile: nextProfile });
    await api.saveProfile(nextProfile);
    notify(
      "ok",
      `Saved override for ${selectedVehicle.clean_name_0}. Click "Apply Mod" to sync.`
    );
  }

  async function clearOverride(unitId: string) {
    if (!workspace) return;
    const copy = { ...workspace.profile.manual_overrides };
    delete copy[unitId];
    const nextProfile = { ...workspace.profile, manual_overrides: copy };
    setWorkspace({ ...workspace, profile: nextProfile });
    await api.saveProfile(nextProfile);
    notify("ok", `Reset ${unitId} to preset default.`);
  }

  async function confirmAndApplyMod() {
    if (!workspace || !wtRoot) return;
    setShowActivateConfirm(false);
    setBusy(true);
    try {
      const res = await api.applySync(wtRoot, workspace.profile);
      const refreshed = await api.loadWorkspace(wtRoot);
      setWorkspace(refreshed);
      notify(
        "ok",
        `Mod applied to War Thunder v${res.to_version}. Launch the game to see your changes.`
      );
    } catch (e) {
      notify("err", String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleClickApply() {
    if (!(await ensureGameClosed())) return;
    setShowActivateConfirm(true);
  }

  async function handleRestore() {
    if (!wtRoot) return;
    if (!(await ensureGameClosed())) return;
    setBusy(true);
    try {
      await api.restoreOriginal(wtRoot);
      const refreshed = await api.loadWorkspace(wtRoot);
      setWorkspace(refreshed);
      notify("ok", "Restored original War Thunder localization.");
    } catch (e) {
      notify("err", String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleExport() {
    if (!workspace) return;
    const ok = await api.exportPreset(workspace.profile);
    if (ok) notify("ok", "Preset exported to JSON.");
  }

  async function handleImport() {
    if (!workspace) return;
    try {
      const imported = await api.importPreset();
      if (!imported) return;
      setWorkspace({ ...workspace, profile: imported });
      notify("ok", `Preset "${imported.name}" imported. Click "Apply Mod" to activate.`);
    } catch (e) {
      notify("err", String(e));
    }
  }

  const categoryCounts = useMemo(() => {
    if (!workspace) return { all: 0, aircraft: 0, helicopter: 0 };
    let aircraft = 0;
    let helicopter = 0;
    for (const v of workspace.aircraft) {
      if (v.category === "aircraft") aircraft++;
      else if (v.category === "helicopter") helicopter++;
    }
    return { all: workspace.aircraft.length, aircraft, helicopter };
  }, [workspace]);

  const filteredVehicles = useMemo(() => {
    if (!workspace) return [];
    const q = search.trim().toLowerCase();
    return workspace.aircraft.filter((a) => {
      if (tab === "aircraft" && a.category !== "aircraft") return false;
      if (tab === "helicopter" && a.category !== "helicopter") return false;
      if (nation !== "all" && a.nation !== nation) return false;
      if (onlyModified) {
        const ovr = workspace.profile.manual_overrides[a.unit_id];
        const preview = computePreviewName(a, workspace.profile, ovr);
        if (!ovr && preview === a.clean_name_1) return false;
      }
      if (!q) return true;
      return (
        a.clean_name_0.toLowerCase().includes(q) ||
        a.clean_name_1.toLowerCase().includes(q) ||
        a.unit_id.toLowerCase().includes(q)
      );
    });
  }, [workspace, tab, search, nation, onlyModified]);

  const modifiedCount = useMemo(() => {
    if (!workspace) return 0;
    return Object.keys(workspace.profile.manual_overrides).length;
  }, [workspace]);

  const currentScopePreset = useMemo<"full_designation" | "vanilla">(() => {
    if (!workspace) return "full_designation";
    const p = workspace.profile;
    if (tab === "helicopter") {
      return (p.helicopter_preset ?? p.global_aircraft_preset) === "vanilla"
        ? "vanilla"
        : "full_designation";
    }
    return p.global_aircraft_preset === "vanilla" ? "vanilla" : "full_designation";
  }, [workspace, tab]);

  const scopeLabel =
    tab === "aircraft"
      ? "Aircraft:"
      : tab === "helicopter"
      ? "Helicopters:"
      : "All Vehicles:";

  const selectedVehicle = useMemo(() => {
    if (!workspace) return null;
    if (selectedUnitId) {
      const found = workspace.aircraft.find((v) => v.unit_id === selectedUnitId);
      if (found) return found;
    }
    return filteredVehicles[0] ?? workspace.aircraft[0] ?? null;
  }, [workspace, selectedUnitId, filteredVehicles]);

  useEffect(() => {
    if (!workspace || !selectedVehicle) return;
    const ovr = workspace.profile.manual_overrides[selectedVehicle.unit_id];
    const unified = ovr?.short_0 ?? selectedVehicle.clean_name_0;
    const isUnified =
      !ovr ||
      (ovr.shop === ovr.short_0 &&
        ovr.short_0 === ovr.medium_1 &&
        ovr.medium_1 === ovr.reduced_2);
    setSimpleMode(isUnified);
    setDraftUnified(unified);
    setDraftShop(ovr?.shop ?? selectedVehicle.clean_name_shop);
    setDraft0(ovr?.short_0 ?? selectedVehicle.clean_name_0);
    setDraft1(ovr?.medium_1 ?? selectedVehicle.clean_name_1);
    setDraft2(ovr?.reduced_2 ?? selectedVehicle.clean_name_1);
  }, [workspace, selectedVehicle?.unit_id]);

  const selectedHasOverride = Boolean(
    workspace && selectedVehicle && workspace.profile.manual_overrides[selectedVehicle.unit_id]
  );

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-[#141414] text-[#e5e5e5] select-none">
      {/* Top Bar: Flat Utilitarian Title + Tabs + GitHub */}
      <header className="h-9 px-3 bg-[#1c1c1c] border-b border-[#2a2a2a] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-4 h-full">
          <span className="text-[13px] font-semibold tracking-tight text-white">
            WTIDE Mod
          </span>

          {workspace && (
            <nav className="flex items-stretch h-full border-l border-[#2a2a2a]">
              {(
                [
                  ["all", `All Vehicles (${categoryCounts.all})`],
                  ["aircraft", `Aircraft (${categoryCounts.aircraft})`],
                  ["helicopter", `Helicopters (${categoryCounts.helicopter})`],
                ] as [ActiveTab, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className={`px-3 h-full text-[12px] font-medium border-r border-[#2a2a2a] border-b-2 transition ${
                    tab === id
                      ? "bg-[#141414] text-white border-b-[#9e2424]"
                      : "bg-[#1c1c1c] text-[#9a9a9a] border-b-transparent hover:text-white hover:bg-[#222222]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>
          )}
        </div>

        <div className="flex items-center gap-4">
          {pendingUpdate && (
            <button
              onClick={() => setShowUpdatePrompt(true)}
              className="text-[#d4d4d4] hover:text-white text-[11px] font-medium flex items-center gap-1.5 border border-[#3a3a3a] bg-[#242424] px-2 py-0.5 transition"
              title="Click to update WTIDE Mod"
            >
              Update v{pendingUpdate.version}
            </button>
          )}

          <button
            onClick={() => void api.openExternalUrl(GITHUB_REPO_URL)}
            className="text-[#9a9a9a] hover:text-white text-[11px] flex items-center gap-1.5 transition cursor-pointer"
            title="github.com/samuelffer/wtide-mod"
          >
            <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 fill-current">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
            <span>Powered by GitHub</span>
          </button>
        </div>
      </header>

      {/* Toolbar: Flat Filter Strip + Mode Selector + Apply */}
      {workspace && (
        <div className="px-3 py-1.5 bg-[#181818] border-b border-[#2a2a2a] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative w-60">
              <Search className="w-3.5 h-3.5 text-[#737373] absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter vehicle or unit_id..."
                className="w-full pl-7 pr-2 py-1 bg-[#111111] border border-[#2c2c2c] text-[12px] text-[#e5e5e5] placeholder-[#6b6b6b] focus:outline-none focus:border-[#9e2424]"
              />
            </div>

            <select
              value={nation}
              onChange={(e) => setNation(e.target.value)}
              className="px-2 py-1 bg-[#111111] border border-[#2c2c2c] text-[12px] text-[#d4d4d4] focus:outline-none focus:border-[#9e2424]"
            >
              {NATIONS.map((n) => (
                <option key={n.id} value={n.id} className="bg-[#181818]">
                  {n.label}
                </option>
              ))}
            </select>

            <button
              onClick={() => setOnlyModified((v) => !v)}
              className={`px-2.5 py-1 border text-[12px] font-medium transition ${
                onlyModified
                  ? "bg-[#262626] border-[#9e2424] text-white"
                  : "bg-[#111111] border-[#2c2c2c] text-[#9a9a9a] hover:text-white"
              }`}
            >
              Customized ({modifiedCount})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[#8a8a8a] hidden sm:inline">
              {scopeLabel}
            </span>
            <div className="inline-flex bg-[#111111] border border-[#2c2c2c]">
              <button
                onClick={() => void handleModeChange("full_designation")}
                className={`px-2.5 py-1 text-[12px] font-medium border-r border-[#2c2c2c] transition ${
                  currentScopePreset === "full_designation"
                    ? "bg-[#9e2424] text-white"
                    : "text-[#9a9a9a] hover:text-white"
                }`}
              >
                Full Detailed Names
              </button>
              <button
                onClick={() => void handleModeChange("vanilla")}
                className={`px-2.5 py-1 text-[12px] font-medium transition ${
                  currentScopePreset === "vanilla"
                    ? "bg-[#2c2c2c] text-white"
                    : "text-[#9a9a9a] hover:text-white"
                }`}
              >
                Gaijin Default
              </button>
            </div>

            {workspace.mod_active && (
              <button
                onClick={() => void handleRestore()}
                disabled={busy}
                className="px-2.5 py-1 border border-[#333333] bg-[#202020] hover:bg-[#2a2a2a] text-[12px] font-medium text-[#d4d4d4] flex items-center gap-1.5 transition disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Default
              </button>
            )}

            <button
              onClick={() => void handleClickApply()}
              disabled={busy}
              className="px-3.5 py-1 bg-[#1f7a3e] hover:bg-[#25904a] border border-[#2b9950] text-[12px] font-semibold text-white flex items-center gap-1.5 transition disabled:opacity-40"
            >
              {busy && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              Apply
            </button>
          </div>
        </div>
      )}

      {/* War Thunder Game Update Alert (Prevents stale lang/ key bugs like aircraft/f4s) */}
      {workspace && workspace.needs_sync && (
        <div className="px-3 py-2 bg-[#2a2114] border-b border-[#6b4c1a] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[#f3b659] shrink-0 mt-0.5" />
            <div className="text-[12px] leading-snug min-w-0">
              <div className="font-semibold text-[#f8ddb0]">
                War Thunder Update Detected
                {workspace.last_synced_version &&
                workspace.installation.detected_version &&
                workspace.last_synced_version !== workspace.installation.detected_version
                  ? ` (v${workspace.last_synced_version} -> v${workspace.installation.detected_version})`
                  : workspace.installation.detected_version
                  ? ` (v${workspace.installation.detected_version} localization files changed)`
                  : ""}
              </div>
              <div className="text-[#e0c392]">
                Re-apply WTIDE Mod to refresh base localization files and prevent missing vehicle key bugs (such as{" "}
                <span className="font-mono text-[#f8ddb0]">aircraft/f4s</span>).
              </div>
            </div>
          </div>
          <button
            onClick={() => void handleClickApply()}
            disabled={busy}
            className="px-3 py-1 bg-[#1f7a3e] hover:bg-[#25904a] border border-[#2b9950] text-[12px] font-semibold text-white flex items-center gap-1.5 transition shrink-0 disabled:opacity-40"
          >
            {busy && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
            Re-Apply Mod Now
          </button>
        </div>
      )}

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`px-3 py-1.5 border-b text-[12px] font-medium flex items-center gap-2 shrink-0 ${
            banner.kind === "ok"
              ? "bg-[#1a1f1c] border-[#2d3b32] text-[#d4d4d4]"
              : "bg-[#261919] border-[#4d2626] text-[#f0b4b4]"
          }`}
        >
          {banner.kind === "ok" ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-[#a3a3a3] shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 text-[#e57373] shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Main Split-Pane Workspace */}
      <main className="flex-1 min-h-0 flex">
        {loadingBoot ? (
          <div className="flex-1 flex items-center justify-center text-[13px] text-[#8a8a8a]">
            Loading War Thunder vehicle catalog...
          </div>
        ) : !workspace ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-md w-full bg-[#1a1a1a] border border-[#2c2c2c] p-6 text-center">
              <h2 className="text-[14px] font-semibold text-white mb-2">
                Select War Thunder Folder
              </h2>
              <p className="text-[12px] text-[#a3a3a3] leading-relaxed mb-5">
                Choose your main War Thunder directory containing{" "}
                <span className="text-white font-medium">lang.vromfs.bin</span>. WTIDE Mod reads it in read-only mode without modifying original game files.
              </p>
              <button
                onClick={() => void handleSelectFolder()}
                className="px-4 py-1.5 bg-[#9e2424] hover:bg-[#b52a2a] text-white text-[12px] font-semibold transition"
              >
                Choose Game Folder
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex">
            {/* Left Pane: Dense Spreadsheet Table */}
            <section className="flex-1 min-w-0 min-h-0 flex flex-col border-r border-[#2a2a2a]">
              <div className="grid grid-cols-[104px_48px_175px_minmax(190px,1.25fr)_minmax(140px,0.9fr)_minmax(190px,1.25fr)] items-center h-7 bg-[#1a1a1a] border-b border-[#2a2a2a] divide-x divide-[#242424] text-[11px] font-semibold uppercase tracking-wide text-[#9a9a9a] shrink-0">
                <div className="px-2">Preview</div>
                <div className="px-2 text-center">Type</div>
                <div className="px-2">Unit ID</div>
                <div className="px-2">Full Name (_0)</div>
                <div className="px-2">Gaijin Default (_1)</div>
                <div className="px-2">Active Output</div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-[#222222]">
                {filteredVehicles.slice(0, 300).map((a) => {
                  const ovr = workspace.profile.manual_overrides[a.unit_id];
                  const modName = computePreviewName(a, workspace.profile, ovr);
                  const isSelected = selectedVehicle?.unit_id === a.unit_id;
                  const catTag = CATEGORY_SHORT[a.category] ?? "UNIT";

                  return (
                    <div
                      key={a.unit_id}
                      onClick={() => setSelectedUnitId(a.unit_id)}
                      className={`grid grid-cols-[104px_48px_175px_minmax(190px,1.25fr)_minmax(140px,0.9fr)_minmax(190px,1.25fr)] items-center divide-x divide-[#222222] cursor-pointer text-[12px] ${
                        isSelected
                          ? "bg-[#262626] text-white"
                          : "odd:bg-[#141414] even:bg-[#171717] hover:bg-[#1f1f1f]"
                      }`}
                    >
                      <div className="px-1.5 py-1 flex items-center justify-center">
                        <AircraftThumb
                          unitId={a.unit_id}
                          imageSlug={a.image_slug}
                          name={a.clean_name_0}
                        />
                      </div>

                      <div className="px-1.5 py-1 text-center font-mono text-[10px] text-[#8a8a8a]">
                        {catTag}
                      </div>

                      <div className="px-2 py-1 font-mono text-[11px] text-[#9a9a9a] truncate">
                        {a.unit_id}
                      </div>

                      <div className="px-2 py-1 flex items-center gap-1.5 min-w-0">
                        <NationFlag nation={a.nation} className="w-4 h-3" />
                        <span className="truncate text-[#e5e5e5]">{a.clean_name_0}</span>
                      </div>

                      <div className="px-2 py-1 text-[#8a8a8a] truncate">
                        {a.clean_name_1}
                      </div>

                      <div className="px-2 py-1 flex items-center justify-between gap-1 min-w-0">
                        <span
                          className={`truncate ${
                            ovr ? "text-white font-semibold" : "text-[#d4d4d4]"
                          }`}
                        >
                          {modName}
                        </span>
                        {ovr && (
                          <span className="text-[10px] font-mono text-[#a3a3a3] shrink-0">
                            [OVR]
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
                {filteredVehicles.length === 0 && (
                  <div className="p-6 text-center text-[12px] text-[#737373]">
                    No vehicles match the current filter.
                  </div>
                )}
              </div>
            </section>

            {/* Right Pane: Fixed Unit Inspector + System & Snapshots */}
            <aside className="w-[320px] shrink-0 min-h-0 flex flex-col bg-[#181818]">
              {/* Top Section: Selected Unit Inspector */}
              <div className="p-3 border-b border-[#2a2a2a] space-y-3 shrink-0">
                <div className="flex items-center justify-between border-b border-[#262626] pb-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#9a9a9a]">
                    Unit Inspector
                  </span>
                  {selectedVehicle && (
                    <span className="text-[10px] font-mono text-[#737373]">
                      {CATEGORY_SHORT[selectedVehicle.category] ?? "UNIT"}
                    </span>
                  )}
                </div>

                {selectedVehicle ? (
                  <>
                    <div className="flex items-center gap-2.5 bg-[#141414] border border-[#262626] p-2">
                      <AircraftThumb
                        unitId={selectedVehicle.unit_id}
                        imageSlug={selectedVehicle.image_slug}
                        name={selectedVehicle.clean_name_0}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <NationFlag
                            nation={selectedVehicle.nation}
                            className="w-4 h-3"
                          />
                          <div className="text-[12px] font-semibold text-white truncate">
                            {selectedVehicle.clean_name_0}
                          </div>
                        </div>
                        <div className="text-[11px] font-mono text-[#737373] truncate mt-0.5">
                          {selectedVehicle.unit_id}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 bg-[#111111] border border-[#2a2a2a] text-[11px]">
                      <button
                        onClick={() => setSimpleMode(true)}
                        className={`py-1 font-medium border-r border-[#2a2a2a] transition ${
                          simpleMode
                            ? "bg-[#262626] text-white"
                            : "text-[#8a8a8a] hover:text-white"
                        }`}
                      >
                        Simple (1 Name)
                      </button>
                      <button
                        onClick={() => setSimpleMode(false)}
                        className={`py-1 font-medium transition ${
                          !simpleMode
                            ? "bg-[#262626] text-white"
                            : "text-[#8a8a8a] hover:text-white"
                        }`}
                      >
                        Per-Distance
                      </button>
                    </div>

                    {simpleMode ? (
                      <div>
                        <label className="block text-[11px] text-[#9a9a9a] mb-1">
                          Display Name (Hangar &amp; Battle)
                        </label>
                        <input
                          value={draftUnified}
                          onChange={(e) => setDraftUnified(e.target.value)}
                          className="w-full px-2 py-1 bg-[#111111] border border-[#2c2c2c] text-[12px] text-white focus:outline-none focus:border-[#9e2424]"
                        />
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {[
                          ["Hangar / Tech Tree (_shop)", draftShop, setDraftShop],
                          ["Close Range (_0)", draft0, setDraft0],
                          ["Medium Range / HUD (_1)", draft1, setDraft1],
                          ["Short Marker (_2)", draft2, setDraft2],
                        ].map(([label, val, setter]) => (
                          <div key={label as string}>
                            <label className="block text-[10px] text-[#8a8a8a] mb-0.5">
                              {label as string}
                            </label>
                            <input
                              value={val as string}
                              onChange={(e) =>
                                (setter as (v: string) => void)(e.target.value)
                              }
                              className="w-full px-2 py-1 bg-[#111111] border border-[#2c2c2c] text-[12px] text-white focus:outline-none focus:border-[#9e2424]"
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        onClick={() => void clearOverride(selectedVehicle.unit_id)}
                        disabled={!selectedHasOverride}
                        className="px-2.5 py-1 border border-[#2e2e2e] bg-[#141414] hover:bg-[#222222] text-[11px] text-[#a3a3a3] hover:text-white disabled:opacity-35 transition"
                      >
                        Reset Unit
                      </button>
                      <button
                        onClick={() => void saveInspector()}
                        className="px-3 py-1 bg-[#9e2424] hover:bg-[#b52a2a] text-[12px] font-semibold text-white transition"
                      >
                        Save Override
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="text-[12px] text-[#737373] py-4 text-center">
                    Select a vehicle row to inspect or override.
                  </div>
                )}
              </div>

              {/* Bottom Section: System & Snapshots Property Table + Sync Logs */}
              <div className="flex-1 min-h-0 flex flex-col p-3 space-y-3 overflow-y-auto">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#9a9a9a] border-b border-[#262626] pb-1 mb-2">
                    System &amp; Snapshots
                  </div>
                  <table className="w-full text-[11px] border border-[#262626] bg-[#141414]">
                    <tbody className="divide-y divide-[#222222]">
                      <tr>
                        <td className="px-2 py-1 text-[#8a8a8a] w-24 border-r border-[#222222]">
                          Archive
                        </td>
                        <td className="px-2 py-1 text-[#d4d4d4]">
                          lang.vromfs.bin (Read-Only)
                        </td>
                      </tr>
                      <tr>
                        <td className="px-2 py-1 text-[#8a8a8a] border-r border-[#222222]">
                          Layer
                        </td>
                        <td
                          className={`px-2 py-1 ${
                            workspace.needs_sync
                              ? "text-[#f3b659] font-semibold"
                              : "text-[#d4d4d4]"
                          }`}
                        >
                          {workspace.needs_sync
                            ? "Outdated (Re-Apply Required)"
                            : workspace.mod_active
                            ? "Active Override"
                            : "Vanilla Base"}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-2 py-1 text-[#8a8a8a] border-r border-[#222222]">
                          Synced WT
                        </td>
                        <td className="px-2 py-1 font-mono text-[#d4d4d4]">
                          {workspace.last_synced_version
                            ? `v${workspace.last_synced_version}`
                            : "Not synced"}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-2 py-1 text-[#8a8a8a] border-r border-[#222222]">
                          Snapshots
                        </td>
                        <td className="px-2 py-1 font-mono text-[#d4d4d4]">
                          {workspace.backup_count} saved
                        </td>
                      </tr>
                      <tr>
                        <td className="px-2 py-1 text-[#8a8a8a] border-r border-[#222222]">
                          Vault
                        </td>
                        <td
                          className="px-2 py-1 font-mono text-[#9a9a9a] truncate max-w-[180px]"
                          title={workspace.vault_path}
                        >
                          {workspace.vault_path}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="flex-1 min-h-0 flex flex-col">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#9a9a9a] border-b border-[#262626] pb-1 mb-2">
                    Sync History
                  </div>
                  <div className="border border-[#262626] bg-[#141414] divide-y divide-[#222222] text-[11px]">
                    {workspace.recent_logs.map((log, i) => (
                      <div
                        key={i}
                        className="px-2 py-1.5 flex items-center justify-between gap-2"
                      >
                        <span className="text-[#d4d4d4] truncate">
                          {log.from_version
                            ? `v${log.from_version} -> v${log.to_version}`
                            : `Applied v${log.to_version}`}
                        </span>
                        <span className="font-mono text-[#8a8a8a] shrink-0">
                          {log.applied_override_keys} keys
                        </span>
                      </div>
                    ))}
                    {workspace.recent_logs.length === 0 && (
                      <div className="px-2 py-3 text-center text-[#737373]">
                        No sync history yet.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>

      {/* Bottom Status Bar */}
      <footer className="h-6 px-2.5 bg-[#101010] border-t border-[#2a2a2a] flex items-center justify-between text-[11px] text-[#8a8a8a] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => void handleSelectFolder()}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#1a1a1a] hover:bg-[#242424] border border-[#2a2a2a] text-[#d4d4d4] transition shrink-0"
          >
            <FolderOpen className="w-3 h-3" />
            Select Game Folder
          </button>

          {workspace && (
            <>
              <button
                onClick={() => void handleImport()}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#1a1a1a] hover:bg-[#242424] border border-[#2a2a2a] text-[#d4d4d4] transition shrink-0"
              >
                <Upload className="w-3 h-3" />
                Import JSON
              </button>
              <button
                onClick={() => void handleExport()}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#1a1a1a] hover:bg-[#242424] border border-[#2a2a2a] text-[#d4d4d4] transition shrink-0"
              >
                <Download className="w-3 h-3" />
                Export JSON
              </button>

              <span className="text-[#2e2e2e]">|</span>

              <span className="inline-flex items-center gap-1.5 shrink-0">
                <span
                  className={`w-1.5 h-1.5 ${
                    workspace.game_running
                      ? "bg-[#b52a2a]"
                      : workspace.needs_sync
                      ? "bg-[#f3b659]"
                      : workspace.mod_active
                      ? "bg-[#d4d4d4]"
                      : "bg-[#6b6b6b]"
                  }`}
                />
                <span
                  className={
                    workspace.needs_sync && !workspace.game_running
                      ? "text-[#f3b659] font-semibold"
                      : "text-[#d4d4d4]"
                  }
                >
                  {workspace.game_running
                    ? "Close War Thunder To Edit"
                    : workspace.needs_sync
                    ? "War Thunder Updated — Re-Apply Mod"
                    : workspace.mod_active
                    ? "Mod Active"
                    : "Original Game"}
                </span>
              </span>

              <span className="text-[#2e2e2e] hidden lg:inline">|</span>
              <span className="truncate hidden lg:inline font-mono text-[10px]">
                {wtRoot}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {workspace && (
            <>
              <span className="hidden md:inline-flex items-center gap-1">
                <Lock className="w-3 h-3 text-[#8a8a8a]" />
                Original Files Intact
              </span>
              <span className="text-[#2e2e2e] hidden md:inline">|</span>
              <span>
                {Math.min(filteredVehicles.length, 300)} / {workspace.aircraft.length}{" "}
                Vehicles
              </span>
              <span className="text-[#2e2e2e]">|</span>
              <span>WT v{workspace.installation.detected_version ?? "?"}</span>
              <span className="text-[#2e2e2e]">|</span>
            </>
          )}
          <span className="text-white font-semibold">WTIDE v{APP_VERSION}</span>
        </div>
      </footer>

      {/* GitHub Auto-Update Prompt Modal */}
      {showUpdatePrompt && pendingUpdate && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[#1a1a1a] border border-[#333333] w-full max-w-md p-5 space-y-4">
            <div>
              <h3 className="text-[14px] font-semibold text-white">
                WTIDE Mod Update Available on GitHub
              </h3>
              <p className="text-[12px] text-[#9a9a9a] mt-0.5">
                Current: v{APP_VERSION} -&gt; New: v{pendingUpdate.version}
              </p>
            </div>

            <p className="text-[12px] text-[#d4d4d4] leading-relaxed">
              A new version of WTIDE Mod is available. Download and install automatically now? Saved profiles and backups remain untouched.
            </p>

            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setShowUpdatePrompt(false)}
                disabled={updatingApp}
                className="px-3.5 py-1.5 border border-[#333333] bg-[#222222] hover:bg-[#2a2a2a] text-[12px] text-white transition disabled:opacity-40"
              >
                Later
              </button>
              <button
                onClick={() => void handleRunSelfUpdate()}
                disabled={updatingApp}
                className="px-3.5 py-1.5 bg-[#9e2424] hover:bg-[#b52a2a] text-[12px] font-semibold text-white flex items-center gap-1.5 transition disabled:opacity-60"
              >
                {updatingApp && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                {updatingApp ? "Downloading & Installing..." : "Update Now"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {showActivateConfirm && workspace && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[#1a1a1a] border border-[#333333] w-full max-w-md p-5 space-y-4">
            <div>
              <h3 className="text-[14px] font-semibold text-white">
                Apply localization mod to War Thunder?
              </h3>
              <p className="text-[12px] text-[#9a9a9a] mt-0.5">
                War Thunder v{workspace.installation.detected_version} • Aircraft &amp; Helicopters
              </p>
            </div>

            <div className="bg-[#141414] border border-[#2a2a2a] p-3 space-y-1.5 text-[12px] text-[#d4d4d4] leading-relaxed">
              <p>
                <strong className="text-white">1. Automatic backup:</strong> snapshot saved outside the game folder before writing.
              </p>
              <p>
                <strong className="text-white">2. Core files untouched:</strong> no executables or VROMFS archives are modified.
              </p>
              <p>
                <strong className="text-white">3. Update-safe:</strong> custom names live in a separate localization layer.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setShowActivateConfirm(false)}
                className="px-3.5 py-1.5 border border-[#333333] bg-[#222222] hover:bg-[#2a2a2a] text-[12px] text-white transition"
              >
                Cancel
              </button>
              <button
                onClick={() => void confirmAndApplyMod()}
                className="px-3.5 py-1.5 bg-[#1f7a3e] hover:bg-[#25904a] text-[12px] font-semibold text-white transition"
              >
                Confirm &amp; Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
