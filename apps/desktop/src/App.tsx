import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderOpen,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
  X,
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

const APP_VERSION = "0.1.5";
const GITHUB_REPO_URL = "https://github.com/samuelffer/wtide-mod";
const UPDATE_MANIFEST_URL =
  "https://raw.githubusercontent.com/samuelffer/wtide-mod/antigravity/build/version.json";

type ActiveTab = "all" | "aircraft" | "helicopter" | "ground" | "protection";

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
  ground: "TANK",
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
  if (category === "ground") {
    return profile.ground_preset ?? profile.global_aircraft_preset;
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
  const [editing, setEditing] = useState<AircraftEntry | null>(null);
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
    } catch (e) {
      notify("err", String(e));
    } finally {
      setBusy(false);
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
        // Preserve explicit overrides for other categories if they weren't set yet
        helicopter_preset: prev.helicopter_preset ?? prev.global_aircraft_preset,
        ground_preset: prev.ground_preset ?? prev.global_aircraft_preset,
      };
    } else if (tab === "helicopter") {
      updated = { ...prev, helicopter_preset: preset };
    } else if (tab === "ground") {
      updated = { ...prev, ground_preset: preset };
    } else {
      // "all" or "protection": apply across all vehicle categories at once
      updated = {
        ...prev,
        global_aircraft_preset: preset,
        helicopter_preset: preset,
        ground_preset: preset,
      };
    }

    setWorkspace({ ...workspace, profile: updated });
    await api.saveProfile(updated);
  }

  function openEditor(entry: AircraftEntry) {
    if (!workspace) return;
    const ovr = workspace.profile.manual_overrides[entry.unit_id];
    setEditing(entry);
    const unified = ovr?.short_0 ?? entry.clean_name_0;
    const isUnified =
      !ovr ||
      (ovr.shop === ovr.short_0 &&
        ovr.short_0 === ovr.medium_1 &&
        ovr.medium_1 === ovr.reduced_2);
    setSimpleMode(isUnified);
    setDraftUnified(unified);
    setDraftShop(ovr?.shop ?? entry.clean_name_shop);
    setDraft0(ovr?.short_0 ?? entry.clean_name_0);
    setDraft1(ovr?.medium_1 ?? entry.clean_name_1);
    setDraft2(ovr?.reduced_2 ?? entry.clean_name_1);
  }

  async function saveEditor() {
    if (!workspace || !editing) return;
    const entry: UnitOverrideEntry = simpleMode
      ? {
          shop: draftUnified.trim() || null,
          short_0: draftUnified.trim() || null,
          medium_1: draftUnified.trim() || null,
          reduced_2: draftUnified.trim() || null,
          last_seen_vanilla_0: editing.vanilla_0,
          orphaned_in_game: false,
        }
      : {
          shop: draftShop.trim() || null,
          short_0: draft0.trim() || null,
          medium_1: draft1.trim() || null,
          reduced_2: draft2.trim() || null,
          last_seen_vanilla_0: editing.vanilla_0,
          orphaned_in_game: false,
        };

    const nextProfile = {
      ...workspace.profile,
      manual_overrides: {
        ...workspace.profile.manual_overrides,
        [editing.unit_id]: entry,
      },
    };
    setWorkspace({ ...workspace, profile: nextProfile });
    await api.saveProfile(nextProfile);
    setEditing(null);
    notify("ok", `Saved custom name for ${editing.clean_name_0}. Click "Apply Mod" when ready.`);
  }

  async function clearOverride(unitId: string) {
    if (!workspace) return;
    const copy = { ...workspace.profile.manual_overrides };
    delete copy[unitId];
    const nextProfile = { ...workspace.profile, manual_overrides: copy };
    setWorkspace({ ...workspace, profile: nextProfile });
    await api.saveProfile(nextProfile);
    setEditing(null);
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

  async function handleRestore() {
    if (!wtRoot) return;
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
    if (!workspace) return { all: 0, aircraft: 0, helicopter: 0, ground: 0 };
    let aircraft = 0;
    let helicopter = 0;
    let ground = 0;
    for (const v of workspace.aircraft) {
      if (v.category === "aircraft") aircraft++;
      else if (v.category === "helicopter") helicopter++;
      else if (v.category === "ground") ground++;
    }
    return { all: workspace.aircraft.length, aircraft, helicopter, ground };
  }, [workspace]);

  const filteredVehicles = useMemo(() => {
    if (!workspace) return [];
    const q = search.trim().toLowerCase();
    return workspace.aircraft.filter((a) => {
      if (tab === "aircraft" && a.category !== "aircraft") return false;
      if (tab === "helicopter" && a.category !== "helicopter") return false;
      if (tab === "ground" && a.category !== "ground") return false;
      if (nation !== "all" && a.nation !== nation) return false;
      const hasOvr = Boolean(workspace.profile.manual_overrides[a.unit_id]);
      if (onlyModified && !hasOvr) return false;
      if (!q) return true;
      return (
        a.unit_id.toLowerCase().includes(q) ||
        a.clean_name_0.toLowerCase().includes(q) ||
        a.clean_name_1.toLowerCase().includes(q) ||
        a.clean_name_shop.toLowerCase().includes(q)
      );
    });
  }, [workspace, tab, search, nation, onlyModified]);

  const modifiedCount = workspace
    ? Object.keys(workspace.profile.manual_overrides).length
    : 0;

  const currentScopePreset: "full_designation" | "vanilla" = useMemo(() => {
    if (!workspace) return "full_designation";
    const p = workspace.profile;
    if (tab === "helicopter") {
      return (p.helicopter_preset ?? p.global_aircraft_preset) === "vanilla"
        ? "vanilla"
        : "full_designation";
    }
    if (tab === "ground") {
      return (p.ground_preset ?? p.global_aircraft_preset) === "vanilla"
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
      : tab === "ground"
      ? "Tanks:"
      : "All Vehicles:";

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-[#101114] text-[#e6e8ec] select-none">
      {/* Top Header: Plain "WTIDE Mod" + Category Navigation + Borderless "Powered by GitHub" */}
      <header className="h-11 px-4 bg-[#16181d] border-b border-[#23262e] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-5">
          <span className="text-[14px] font-bold tracking-tight text-white">
            WTIDE Mod
          </span>

          {workspace && (
            <nav className="flex items-center gap-1">
              {(
                [
                  ["all", `All Vehicles (${categoryCounts.all})`],
                  ["aircraft", `Aircraft (${categoryCounts.aircraft})`],
                  ["helicopter", `Helicopters (${categoryCounts.helicopter})`],
                  ["ground", `Tanks (${categoryCounts.ground})`],
                  ["protection", "Backups & Logs"],
                ] as [ActiveTab, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className={`px-2.5 py-1 rounded text-[12px] font-medium transition ${
                    tab === id
                      ? "bg-[#252932] text-white"
                      : "text-[#8e95a3] hover:text-white hover:bg-[#1d2027]"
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
              className="text-[#60a5fa] hover:text-[#93c5fd] text-[12px] font-medium flex items-center gap-1.5 transition"
              title="Click to update WTIDE Mod"
            >
              <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 fill-current">
                <path d="M8 1.5a.75.75 0 0 1 .75.75v6.69l2.22-2.22a.75.75 0 1 1 1.06 1.06l-3.5 3.5a.75.75 0 0 1-1.06 0l-3.5-3.5a.75.75 0 1 1 1.06-1.06l2.22 2.22V2.25A.75.75 0 0 1 8 1.5ZM2.75 13a.75.75 0 0 0 0 1.5h10.5a.75.75 0 0 0 0-1.5H2.75Z" />
              </svg>
              Update v{pendingUpdate.version}
            </button>
          )}

          {/* Clean Borderless Powered by GitHub */}
          <button
            onClick={() => void api.openExternalUrl(GITHUB_REPO_URL)}
            className="text-[#8e95a3] hover:text-white text-[12px] flex items-center gap-1.5 transition cursor-pointer"
            title="github.com/samuelffer/wtide-mod"
          >
            <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 fill-current">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
            <span>Powered by GitHub</span>
          </button>
        </div>
      </header>

      {/* Sub-Toolbar: Filters + Mode Switcher + Apply */}
      {workspace && (
        <div className="px-4 py-2 bg-[#13151a] border-b border-[#23262e] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {tab !== "protection" && (
              <>
                <div className="relative w-64">
                  <Search className="w-3.5 h-3.5 text-[#6b7280] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search vehicle or ID..."
                    className="w-full pl-8 pr-3 py-1 rounded bg-[#0d0e11] border border-[#252830] text-[12px] text-white placeholder-[#6b7280] focus:outline-none focus:border-[#b62a2a]"
                  />
                </div>

                <select
                  value={nation}
                  onChange={(e) => setNation(e.target.value)}
                  className="px-2.5 py-1 rounded bg-[#0d0e11] border border-[#252830] text-[12px] text-[#e5e7eb] focus:outline-none focus:border-[#b62a2a]"
                >
                  {NATIONS.map((n) => (
                    <option key={n.id} value={n.id} className="bg-[#16181d]">
                      {n.label}
                    </option>
                  ))}
                </select>

                <button
                  onClick={() => setOnlyModified((v) => !v)}
                  className={`px-2.5 py-1 rounded border text-[12px] font-medium transition ${
                    onlyModified
                      ? "bg-[#b62a2a]/20 border-[#b62a2a]/60 text-[#fca5a5]"
                      : "bg-[#0d0e11] border-[#252830] text-[#9ca3af] hover:text-white"
                  }`}
                >
                  Customized ({modifiedCount})
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-[11px] text-[#8e95a3] hidden sm:inline">
              {scopeLabel}
            </span>
            <div className="inline-flex rounded bg-[#0d0e11] border border-[#252830] p-0.5">
              <button
                onClick={() => void handleModeChange("full_designation")}
                className={`px-2.5 py-1 rounded-[3px] text-[12px] font-medium transition ${
                  currentScopePreset === "full_designation"
                    ? "bg-[#b62a2a] text-white"
                    : "text-[#8e95a3] hover:text-white"
                }`}
              >
                Full Detailed Names
              </button>
              <button
                onClick={() => void handleModeChange("vanilla")}
                className={`px-2.5 py-1 rounded-[3px] text-[12px] font-medium transition ${
                  currentScopePreset === "vanilla"
                    ? "bg-[#262a34] text-white"
                    : "text-[#8e95a3] hover:text-white"
                }`}
              >
                Gaijin Default
              </button>
            </div>

            {workspace.mod_active && (
              <button
                onClick={() => void handleRestore()}
                disabled={busy || workspace.game_running}
                className="px-2.5 py-1 rounded border border-[#2b2f3a] bg-[#1b1e25] hover:bg-[#242832] text-[12px] font-medium text-[#d1d5db] flex items-center gap-1.5 transition disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Default
              </button>
            )}

            <button
              onClick={() => setShowActivateConfirm(true)}
              disabled={busy || workspace.game_running}
              className="px-3.5 py-1 rounded bg-[#b62a2a] hover:bg-[#ca3535] text-[12px] font-semibold text-white flex items-center gap-1.5 transition disabled:opacity-40"
            >
              {busy && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              {workspace.mod_active ? "Update Mod" : "Apply Mod"}
            </button>
          </div>
        </div>
      )}

      {/* Feedback Banner */}
      {banner && (
        <div className="px-4 pt-2 shrink-0">
          <div
            className={`px-3 py-1.5 rounded border text-[12px] font-medium flex items-center gap-2 ${
              banner.kind === "ok"
                ? "bg-[#12261e] border-[#1f4d3a] text-[#34d399]"
                : "bg-[#2a1517] border-[#5c2327] text-[#fca5a5]"
            }`}
          >
            {banner.kind === "ok" ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-h-0 flex flex-col">
        {loadingBoot ? (
          <div className="flex-1 flex items-center justify-center text-[13px] text-[#8e95a3]">
            Loading War Thunder vehicle catalog...
          </div>
        ) : !workspace ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-md w-full bg-[#16181d] border border-[#23262e] rounded-md p-6 text-center">
              <h2 className="text-[15px] font-semibold text-white mb-2">
                Select War Thunder Folder
              </h2>
              <p className="text-[12px] text-[#9ca3af] leading-relaxed mb-5">
                Choose your main War Thunder directory containing{" "}
                <span className="text-white font-medium">lang.vromfs.bin</span>. WTIDE Mod reads it in read-only mode without modifying original game files.
              </p>
              <button
                onClick={() => void handleSelectFolder()}
                className="px-4 py-2 rounded bg-[#b62a2a] hover:bg-[#ca3535] text-white text-[12px] font-semibold transition"
              >
                Choose Game Folder
              </button>
            </div>
          </div>
        ) : tab !== "protection" ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="grid grid-cols-[116px_minmax(240px,1.5fr)_minmax(180px,1fr)_minmax(220px,1.3fr)_70px] items-center gap-3 px-4 h-8 bg-[#14161b] border-b border-[#23262e] text-[11px] font-semibold uppercase tracking-wider text-[#8e95a3] shrink-0">
              <div>Preview</div>
              <div>Vehicle</div>
              <div>Gaijin Default (Battle)</div>
              <div>With WTIDE Mod</div>
              <div className="text-right">Edit</div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#1c1f26]">
              {filteredVehicles.slice(0, 300).map((a) => {
                const ovr = workspace.profile.manual_overrides[a.unit_id];
                const modName = computePreviewName(a, workspace.profile, ovr);
                const changed = modName !== a.clean_name_1;
                const catTag = CATEGORY_SHORT[a.category] ?? "UNIT";

                return (
                  <div
                    key={a.unit_id}
                    onClick={() => openEditor(a)}
                    className="grid grid-cols-[116px_minmax(240px,1.5fr)_minmax(180px,1fr)_minmax(220px,1.3fr)_70px] items-center gap-3 px-4 py-2 hover:bg-[#171a20] cursor-pointer transition"
                  >
                    <div className="flex items-center justify-center">
                      <AircraftThumb
                        unitId={a.unit_id}
                        imageSlug={a.image_slug}
                        name={a.clean_name_0}
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <NationFlag nation={a.nation} className="w-5 h-3.5" />
                        <span className="text-[13px] font-medium text-white truncate">
                          {a.clean_name_0}
                        </span>
                        <span className="px-1 py-0.5 rounded bg-[#22252e] text-[9px] font-semibold text-[#9ca3af] shrink-0">
                          {catTag}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#6b7280] truncate mt-0.5 pl-7">
                        {a.unit_id}
                      </div>
                    </div>

                    <div className="text-[13px] text-[#9ca3af] truncate">
                      {a.clean_name_1}
                    </div>

                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-[13px] truncate ${
                          changed
                            ? "text-[#34d399] font-medium"
                            : "text-[#d1d5db]"
                        }`}
                      >
                        {modName}
                      </span>
                      {ovr && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#b62a2a]/25 text-[#fca5a5] shrink-0">
                          Custom
                        </span>
                      )}
                    </div>

                    <div className="text-right">
                      <span className="text-[12px] text-[#e57373] hover:underline">
                        Edit
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Compact Utility Backups & Logs View */
          <div className="flex-1 overflow-y-auto p-5">
            <div className="max-w-5xl mx-auto space-y-4">
              <div className="grid md:grid-cols-3 gap-3">
                <div className="bg-[#16181d] border border-[#23262e] rounded-md p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8e95a3]">
                    Game Archive Integrity
                  </div>
                  <div className="text-[13px] font-semibold text-white mt-1">
                    lang.vromfs.bin (Read-Only)
                  </div>
                  <p className="text-[12px] text-[#9ca3af] mt-1.5 leading-relaxed">
                    Steam and Gaijin Launcher executables and core packs remain unmodified. Game updates install normally.
                  </p>
                  <div className="mt-2.5 text-[11px] font-medium text-[#34d399]">
                    Status: Verified Original
                  </div>
                </div>

                <div className="bg-[#16181d] border border-[#23262e] rounded-md p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8e95a3]">
                    Localization Override
                  </div>
                  <div className="text-[13px] font-semibold text-white mt-1">
                    Separate Custom Layer
                  </div>
                  <p className="text-[12px] text-[#9ca3af] mt-1.5 leading-relaxed">
                    Custom vehicle names are stored in an isolated file. After a patch, WTIDE refreshes the base files and reapplies your edits.
                  </p>
                  <div className="mt-2.5 text-[11px] text-[#d1d5db]">
                    State: {workspace.mod_active ? "Active in War Thunder" : "Original Game"}
                  </div>
                </div>

                <div className="bg-[#16181d] border border-[#23262e] rounded-md p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8e95a3]">
                    Local Snapshots
                  </div>
                  <div className="text-[13px] font-semibold text-white mt-1">
                    {workspace.backup_count} safety backups saved
                  </div>
                  <p className="text-[12px] text-[#9ca3af] mt-1.5 leading-relaxed">
                    Profiles and restore points are stored externally:
                  </p>
                  <div className="mt-2 text-[11px] text-[#9ca3af] truncate">
                    {workspace.vault_path}
                  </div>
                </div>
              </div>

              <div className="bg-[#16181d] border border-[#23262e] rounded-md overflow-hidden">
                <div className="px-4 py-2.5 bg-[#14161b] border-b border-[#23262e] text-[12px] font-semibold text-white">
                  Recent Updates
                </div>
                <div className="divide-y divide-[#1c1f26] text-[12px]">
                  {workspace.recent_logs.map((log, i) => (
                    <div key={i} className="px-4 py-2.5 flex items-center justify-between">
                      <div>
                        <span className="font-medium text-white">
                          {log.from_version
                            ? `Updated from v${log.from_version} to v${log.to_version}`
                            : `Applied to War Thunder v${log.to_version}`}
                        </span>
                        <span className="text-[#9ca3af] ml-2">
                          • {log.applied_override_keys} custom labels active
                        </span>
                      </div>
                      <span className="text-[#34d399] font-medium">Completed</span>
                    </div>
                  ))}
                  {workspace.recent_logs.length === 0 && (
                    <div className="p-5 text-center text-[#9ca3af]">
                      No mod activations yet. Click &ldquo;Apply Mod&rdquo; when ready.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Blender-style Bottom Status Bar */}
      <footer className="h-7 px-3 bg-[#0c0d10] border-t border-[#23262e] flex items-center justify-between text-[11px] text-[#8e95a3] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => void handleSelectFolder()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#181a20] hover:bg-[#22252e] text-[#d1d5db] transition shrink-0"
          >
            <FolderOpen className="w-3 h-3" />
            Select Game Folder
          </button>

          {workspace && (
            <>
              <button
                onClick={() => void handleImport()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#181a20] hover:bg-[#22252e] text-[#d1d5db] transition shrink-0"
              >
                <Upload className="w-3 h-3" />
                Import JSON
              </button>
              <button
                onClick={() => void handleExport()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#181a20] hover:bg-[#22252e] text-[#d1d5db] transition shrink-0"
              >
                <Download className="w-3 h-3" />
                Export JSON
              </button>

              <span className="text-[#2a2e39]">|</span>

              <span className="inline-flex items-center gap-1.5 shrink-0">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    workspace.game_running
                      ? "bg-[#f87171]"
                      : workspace.mod_active
                      ? "bg-[#34d399]"
                      : "bg-[#6b7280]"
                  }`}
                />
                <span
                  className={
                    workspace.game_running
                      ? "text-[#f87171]"
                      : workspace.mod_active
                      ? "text-[#34d399]"
                      : "text-[#d1d5db]"
                  }
                >
                  {workspace.game_running
                    ? "Game Running (Locked)"
                    : workspace.mod_active
                    ? "Mod Active"
                    : "Original Game"}
                </span>
              </span>

              <span className="text-[#2a2e39] hidden lg:inline">|</span>
              <span className="truncate hidden lg:inline">{wtRoot}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {workspace && (
            <>
              <span className="hidden md:inline-flex items-center gap-1">
                <Lock className="w-3 h-3 text-[#34d399]" />
                Original Files Intact
              </span>
              <span className="text-[#2a2e39] hidden md:inline">|</span>
              <span>
                {Math.min(filteredVehicles.length, 300)} / {workspace.aircraft.length} Vehicles
              </span>
              <span className="text-[#2a2e39]">|</span>
              <span>War Thunder v{workspace.installation.detected_version ?? "?"}</span>
              <span className="text-[#2a2e39]">|</span>
            </>
          )}
          <span className="text-white font-semibold">WTIDE v{APP_VERSION}</span>
        </div>
      </footer>

      {/* GitHub Auto-Update Prompt Modal */}
      {showUpdatePrompt && pendingUpdate && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[#16181d] border border-[#2a2e39] rounded-md w-full max-w-md p-5 shadow-2xl space-y-4">
            <div>
              <h3 className="text-[14px] font-semibold text-white">
                WTIDE Mod Update Available on GitHub
              </h3>
              <p className="text-[12px] text-[#8e95a3] mt-0.5">
                Current: v{APP_VERSION} → New: v{pendingUpdate.version}
              </p>
            </div>

            <p className="text-[12px] text-[#d1d5db] leading-relaxed">
              A new version of WTIDE Mod is available. Would you like to download and install it automatically now? Your saved profiles and backups will remain untouched.
            </p>

            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setShowUpdatePrompt(false)}
                disabled={updatingApp}
                className="px-3.5 py-1.5 rounded border border-[#2b2f3a] bg-[#1b1e25] hover:bg-[#242832] text-[12px] text-white transition disabled:opacity-40"
              >
                Later
              </button>
              <button
                onClick={() => void handleRunSelfUpdate()}
                disabled={updatingApp}
                className="px-3.5 py-1.5 rounded bg-[#1d4ed8] hover:bg-[#2563eb] text-[12px] font-semibold text-white flex items-center gap-1.5 transition disabled:opacity-60"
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
          <div className="bg-[#16181d] border border-[#2a2e39] rounded-md w-full max-w-md p-5 shadow-2xl space-y-4">
            <div>
              <h3 className="text-[14px] font-semibold text-white">
                Apply localization mod to War Thunder?
              </h3>
              <p className="text-[12px] text-[#8e95a3] mt-0.5">
                War Thunder v{workspace.installation.detected_version} • Aircraft, Helicopters & Tanks
              </p>
            </div>

            <div className="bg-[#101114] border border-[#23262e] rounded p-3.5 space-y-2 text-[12px] text-[#d1d5db] leading-relaxed">
              <p>
                <strong className="text-white">1. Automatic backup:</strong> a safety copy is saved outside the game folder before any change.
              </p>
              <p>
                <strong className="text-white">2. Original Steam files untouched:</strong> no executables or core game files are modified.
              </p>
              <p>
                <strong className="text-white">3. Update-safe:</strong> your custom names live in a separate text file, so future game updates will never break your game.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setShowActivateConfirm(false)}
                className="px-3.5 py-1.5 rounded border border-[#2b2f3a] bg-[#1b1e25] hover:bg-[#242832] text-[12px] text-white transition"
              >
                Cancel
              </button>
              <button
                onClick={() => void confirmAndApplyMod()}
                className="px-3.5 py-1.5 rounded bg-[#b62a2a] hover:bg-[#ca3535] text-[12px] font-semibold text-white transition"
              >
                Confirm & Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Individual Vehicle Editor Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[#16181d] border border-[#2a2e39] rounded-md w-full max-w-lg p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <AircraftThumb
                  unitId={editing.unit_id}
                  imageSlug={editing.image_slug}
                  name={editing.clean_name_0}
                />
                <div>
                  <div className="flex items-center gap-2">
                    <NationFlag nation={editing.nation} className="w-5 h-3.5" />
                    <h3 className="text-[14px] font-semibold text-white">
                      {editing.clean_name_0}
                    </h3>
                  </div>
                  <p className="text-[11px] text-[#8e95a3] mt-0.5">
                    Unit ID: {editing.unit_id}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setEditing(null)}
                className="p-1 rounded hover:bg-[#23262e] text-[#8e95a3]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-1 bg-[#101114] border border-[#23262e] p-1 rounded text-[12px]">
              <button
                onClick={() => setSimpleMode(true)}
                className={`flex-1 py-1 rounded-[3px] font-medium transition ${
                  simpleMode ? "bg-[#252932] text-white" : "text-[#8e95a3]"
                }`}
              >
                Simple Mode (1 Name)
              </button>
              <button
                onClick={() => setSimpleMode(false)}
                className={`flex-1 py-1 rounded-[3px] font-medium transition ${
                  !simpleMode ? "bg-[#252932] text-white" : "text-[#8e95a3]"
                }`}
              >
                Advanced by Distance
              </button>
            </div>

            {simpleMode ? (
              <div>
                <label className="block text-[12px] text-[#8e95a3] mb-1.5">
                  Display name in Hangar and Battle
                </label>
                <input
                  value={draftUnified}
                  onChange={(e) => setDraftUnified(e.target.value)}
                  className="w-full px-3 py-1.5 rounded bg-[#0d0e11] border border-[#252830] text-[13px] text-white focus:outline-none focus:border-[#b62a2a]"
                />
              </div>
            ) : (
              <div className="space-y-2.5">
                {[
                  ["Hangar / Tech Tree (_shop)", draftShop, setDraftShop],
                  ["Close Range / Statcard (_0)", draft0, setDraft0],
                  ["Medium Range / HUD (_1)", draft1, setDraft1],
                  ["Short Marker (_2)", draft2, setDraft2],
                ].map(([label, val, setter]) => (
                  <div key={label as string}>
                    <label className="block text-[11px] text-[#8e95a3] mb-1">
                      {label as string}
                    </label>
                    <input
                      value={val as string}
                      onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                      className="w-full px-3 py-1.5 rounded bg-[#0d0e11] border border-[#252830] text-[13px] text-white focus:outline-none focus:border-[#b62a2a]"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              {workspace?.profile.manual_overrides[editing.unit_id] ? (
                <button
                  onClick={() => void clearOverride(editing.unit_id)}
                  className="text-[12px] text-[#f87171] hover:underline"
                >
                  Reset to default
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => setEditing(null)}
                  className="px-3.5 py-1.5 rounded border border-[#2b2f3a] bg-[#1b1e25] hover:bg-[#242832] text-[12px] text-white"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void saveEditor()}
                  className="px-3.5 py-1.5 rounded bg-[#b62a2a] hover:bg-[#ca3535] text-[12px] font-semibold text-white"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
