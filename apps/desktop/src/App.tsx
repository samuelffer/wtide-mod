import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FolderOpen,
  Lock,
  Plane,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "./api";
import { AircraftThumb } from "./components/AircraftThumb";
import { NationFlag } from "./components/NationFlag";
import type {
  AircraftEntry,
  AircraftPreset,
  UnitOverrideEntry,
  WorkspacePayload,
} from "./types";

type ActiveView = "aircraft" | "protection";
type OpenMenu = "file" | "mode" | "view" | "help" | null;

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

function computePreviewName(
  a: AircraftEntry,
  preset: AircraftPreset,
  override?: UnitOverrideEntry
): string {
  if (override?.medium_1) return override.medium_1;
  if (override?.short_0) return override.short_0;
  return preset === "full_designation" ? a.clean_name_0 : a.clean_name_1;
}

export default function App() {
  const [wtRoot, setWtRoot] = useState<string>("");
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [view, setView] = useState<ActiveView>("aircraft");
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [search, setSearch] = useState("");
  const [nation, setNation] = useState("all");
  const [onlyModified, setOnlyModified] = useState(false);

  const [showActivateConfirm, setShowActivateConfirm] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [editing, setEditing] = useState<AircraftEntry | null>(null);
  const [simpleMode, setSimpleMode] = useState(true);
  const [draftUnified, setDraftUnified] = useState("");
  const [draftShop, setDraftShop] = useState("");
  const [draft0, setDraft0] = useState("");
  const [draft1, setDraft1] = useState("");
  const [draft2, setDraft2] = useState("");

  const [busy, setBusy] = useState(false);
  const [loadingBoot, setLoadingBoot] = useState(true);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null
  );

  const menuBarRef = useRef<HTMLDivElement>(null);

  const notify = (kind: "ok" | "err", text: string) => {
    setBanner({ kind, text });
    window.setTimeout(() => setBanner(null), 5000);
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener("mousedown", onDocClick);
    return () => window.removeEventListener("mousedown", onDocClick);
  }, []);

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
  }, []);

  async function handleSelectFolder() {
    setOpenMenu(null);
    const picked = await api.pickGameFolder();
    if (!picked) return;
    setBusy(true);
    try {
      setWtRoot(picked);
      const ws = await api.loadWorkspace(picked);
      setWorkspace(ws);
      notify("ok", `Loaded ${ws.aircraft.length} aircraft safely in read-only mode.`);
    } catch (e) {
      notify("err", String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleModeChange(preset: "full_designation" | "vanilla") {
    setOpenMenu(null);
    if (!workspace) return;
    const updated = { ...workspace.profile, global_aircraft_preset: preset };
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
        `Mod applied to War Thunder v${res.to_version} (${res.override_keys_written} entries in ${res.duration_ms} ms).`
      );
    } catch (e) {
      notify("err", String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleRestore() {
    setOpenMenu(null);
    if (!wtRoot) return;
    setBusy(true);
    try {
      await api.restoreOriginal(wtRoot);
      const refreshed = await api.loadWorkspace(wtRoot);
      setWorkspace(refreshed);
      notify("ok", "Restored 100% original War Thunder localization.");
    } catch (e) {
      notify("err", String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleExport() {
    setOpenMenu(null);
    if (!workspace) return;
    const ok = await api.exportPreset(workspace.profile);
    if (ok) notify("ok", "Preset exported to JSON.");
  }

  async function handleImport() {
    setOpenMenu(null);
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

  const filteredAircraft = useMemo(() => {
    if (!workspace) return [];
    const q = search.trim().toLowerCase();
    return workspace.aircraft.filter((a) => {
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
  }, [workspace, search, nation, onlyModified]);

  const modifiedCount = workspace
    ? Object.keys(workspace.profile.manual_overrides).length
    : 0;

  const activePreset: "full_designation" | "vanilla" =
    workspace?.profile.global_aircraft_preset === "vanilla"
      ? "vanilla"
      : "full_designation";

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-[#0a0b0e] text-[#f5f5f7] select-none">
      {/* 1. Antigravity-style Top Menu Bar */}
      <div
        ref={menuBarRef}
        className="h-9 px-3 bg-[#0d0f14] border-b border-white/[0.06] flex items-center justify-between text-[12px] shrink-0 relative z-40"
      >
        <div className="flex items-center gap-1">
          <div className="flex items-center gap-2 pr-2 mr-1 border-r border-white/[0.08]">
            <Plane className="w-3.5 h-3.5 text-[#0a84ff]" />
            <span className="font-semibold tracking-tight text-white">WTIDE</span>
          </div>

          {/* File Menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === "file" ? null : "file")}
              className={`px-2.5 py-1 rounded-md transition ${
                openMenu === "file"
                  ? "bg-white/[0.1] text-white"
                  : "text-[#c7c7cc] hover:bg-white/[0.06] hover:text-white"
              }`}
            >
              File
            </button>
            {openMenu === "file" && (
              <div className="absolute left-0 top-full mt-1 w-56 rounded-xl bg-[#181b23] border border-white/[0.08] shadow-2xl py-1.5 z-50">
                <button
                  onClick={() => void handleSelectFolder()}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#e5e5ea] hover:bg-[#0a84ff] hover:text-white transition"
                >
                  Select Game Folder...
                </button>
                <button
                  onClick={() => void handleImport()}
                  disabled={!workspace}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#e5e5ea] hover:bg-[#0a84ff] hover:text-white transition disabled:opacity-40"
                >
                  Import Preset (JSON)...
                </button>
                <button
                  onClick={() => void handleExport()}
                  disabled={!workspace}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#e5e5ea] hover:bg-[#0a84ff] hover:text-white transition disabled:opacity-40"
                >
                  Export Preset (JSON)...
                </button>
                <div className="my-1 border-t border-white/[0.06]" />
                <button
                  onClick={() => void handleRestore()}
                  disabled={!workspace?.mod_active || busy}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#ff453a] hover:bg-[#ff453a]/15 transition disabled:opacity-40"
                >
                  Restore Default Game
                </button>
              </div>
            )}
          </div>

          {/* Mode Menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === "mode" ? null : "mode")}
              className={`px-2.5 py-1 rounded-md transition ${
                openMenu === "mode"
                  ? "bg-white/[0.1] text-white"
                  : "text-[#c7c7cc] hover:bg-white/[0.06] hover:text-white"
              }`}
            >
              Mode
            </button>
            {openMenu === "mode" && (
              <div className="absolute left-0 top-full mt-1 w-56 rounded-xl bg-[#181b23] border border-white/[0.08] shadow-2xl py-1.5 z-50">
                <button
                  onClick={() => void handleModeChange("full_designation")}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#e5e5ea] hover:bg-[#0a84ff] hover:text-white flex items-center justify-between transition"
                >
                  <span>Full Detailed Names</span>
                  {activePreset === "full_designation" && (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  onClick={() => void handleModeChange("vanilla")}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#e5e5ea] hover:bg-[#0a84ff] hover:text-white flex items-center justify-between transition"
                >
                  <span>Gaijin Default</span>
                  {activePreset === "vanilla" && (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* View Menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === "view" ? null : "view")}
              className={`px-2.5 py-1 rounded-md transition ${
                openMenu === "view"
                  ? "bg-white/[0.1] text-white"
                  : "text-[#c7c7cc] hover:bg-white/[0.06] hover:text-white"
              }`}
            >
              View
            </button>
            {openMenu === "view" && (
              <div className="absolute left-0 top-full mt-1 w-56 rounded-xl bg-[#181b23] border border-white/[0.08] shadow-2xl py-1.5 z-50">
                <button
                  onClick={() => {
                    setView("aircraft");
                    setOpenMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#e5e5ea] hover:bg-[#0a84ff] hover:text-white transition"
                >
                  Aircraft Catalog
                </button>
                <button
                  onClick={() => {
                    setView("protection");
                    setOpenMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#e5e5ea] hover:bg-[#0a84ff] hover:text-white transition"
                >
                  Protection & Backups
                </button>
                <div className="my-1 border-t border-white/[0.06]" />
                <button
                  onClick={() => {
                    setOnlyModified((v) => !v);
                    setView("aircraft");
                    setOpenMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#e5e5ea] hover:bg-[#0a84ff] hover:text-white transition"
                >
                  {onlyModified ? "Show All Aircraft" : "Show Customized Only"}
                </button>
              </div>
            )}
          </div>

          {/* Help Menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === "help" ? null : "help")}
              className={`px-2.5 py-1 rounded-md transition ${
                openMenu === "help"
                  ? "bg-white/[0.1] text-white"
                  : "text-[#c7c7cc] hover:bg-white/[0.06] hover:text-white"
              }`}
            >
              Help
            </button>
            {openMenu === "help" && (
              <div className="absolute left-0 top-full mt-1 w-60 rounded-xl bg-[#181b23] border border-white/[0.08] shadow-2xl py-1.5 z-50">
                <button
                  onClick={() => {
                    setShowHelpModal(true);
                    setOpenMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#e5e5ea] hover:bg-[#0a84ff] hover:text-white transition"
                >
                  How Update Protection Works
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Breadcrumb */}
        <div className="text-[12px] text-[#8e8e93] hidden sm:flex items-center gap-1.5">
          <span className="text-[#c7c7cc]">WTIDE</span>
          <span>/</span>
          <span>
            {view === "aircraft" ? "Aircraft Localization" : "Protection & Backups"}
          </span>
        </div>
      </div>

      {/* 2. Workspace Action Bar */}
      {workspace && (
        <div className="px-5 py-2.5 bg-[#111319] border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3 shrink-0">
          {/* Left: View & Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex p-0.5 rounded-lg bg-white/[0.05]">
              <button
                onClick={() => setView("aircraft")}
                className={`px-3 py-1 rounded-md text-[12px] font-medium transition ${
                  view === "aircraft"
                    ? "bg-white/[0.12] text-white"
                    : "text-[#8e8e93] hover:text-white"
                }`}
              >
                Aircraft
              </button>
              <button
                onClick={() => setView("protection")}
                className={`px-3 py-1 rounded-md text-[12px] font-medium flex items-center gap-1.5 transition ${
                  view === "protection"
                    ? "bg-white/[0.12] text-white"
                    : "text-[#8e8e93] hover:text-white"
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#30d158]" />
                Protection
              </button>
            </div>

            {view === "aircraft" && (
              <>
                <div className="relative w-64">
                  <Search className="w-3.5 h-3.5 text-[#636366] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search aircraft or ID..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0a0b0e] text-[12px] text-white placeholder-[#636366] focus:outline-none focus:ring-1 focus:ring-[#0a84ff]"
                  />
                </div>

                <select
                  value={nation}
                  onChange={(e) => setNation(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-[#0a0b0e] text-[12px] text-[#e5e5ea] focus:outline-none focus:ring-1 focus:ring-[#0a84ff]"
                >
                  {NATIONS.map((n) => (
                    <option key={n.id} value={n.id} className="bg-[#13151b]">
                      {n.label}
                    </option>
                  ))}
                </select>

                <button
                  onClick={() => setOnlyModified((v) => !v)}
                  className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition ${
                    onlyModified
                      ? "bg-[#0a84ff]/20 text-[#0a84ff]"
                      : "bg-white/[0.05] text-[#a1a1aa] hover:text-white"
                  }`}
                >
                  Customized ({modifiedCount})
                </button>
              </>
            )}
          </div>

          {/* Right: 2-Option Mode Switcher + Apply Action */}
          <div className="flex items-center gap-2.5">
            <div className="inline-flex p-0.5 rounded-lg bg-white/[0.05]">
              <button
                onClick={() => void handleModeChange("full_designation")}
                className={`px-3 py-1 rounded-md text-[12px] font-medium transition ${
                  activePreset === "full_designation"
                    ? "bg-[#0a84ff]/25 text-[#58a6ff]"
                    : "text-[#8e8e93] hover:text-white"
                }`}
              >
                Full Detailed Names
              </button>
              <button
                onClick={() => void handleModeChange("vanilla")}
                className={`px-3 py-1 rounded-md text-[12px] font-medium transition ${
                  activePreset === "vanilla"
                    ? "bg-white/[0.12] text-white"
                    : "text-[#8e8e93] hover:text-white"
                }`}
              >
                Gaijin Default
              </button>
            </div>

            {workspace.mod_active && (
              <button
                onClick={() => void handleRestore()}
                disabled={busy || workspace.game_running}
                className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-white/[0.06] hover:bg-[#ff453a]/15 hover:text-[#ff453a] text-[#d1d1d6] flex items-center gap-1.5 transition disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Default
              </button>
            )}

            <button
              onClick={() => setShowActivateConfirm(true)}
              disabled={busy || workspace.game_running}
              className="px-3.5 py-1.5 rounded-lg text-[12px] font-semibold bg-[#0a84ff] hover:bg-[#2994ff] text-white flex items-center gap-1.5 transition disabled:opacity-40"
            >
              {busy ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {workspace.mod_active ? "Update Mod" : "Apply Mod"}
            </button>
          </div>
        </div>
      )}

      {/* Feedback Banner */}
      {banner && (
        <div className="px-5 pt-2.5 shrink-0">
          <div
            className={`px-4 py-2 rounded-xl text-[12px] font-medium flex items-center gap-2 ${
              banner.kind === "ok"
                ? "bg-[#30d158]/15 text-[#30d158]"
                : "bg-[#ff453a]/15 text-[#ff453a]"
            }`}
          >
            {banner.kind === "ok" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
        </div>
      )}

      {/* 3. Main Scrollable Workspace */}
      <main className="flex-1 min-h-0 flex flex-col">
        {loadingBoot ? (
          <div className="flex-1 flex items-center justify-center text-[13px] text-[#8e8e93]">
            Loading War Thunder aircraft catalog...
          </div>
        ) : !workspace ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-md w-full bg-[#13151b] rounded-2xl p-8 text-center">
              <div className="w-11 h-11 rounded-xl bg-[#0a84ff]/15 text-[#0a84ff] flex items-center justify-center mx-auto mb-4">
                <FolderOpen className="w-5 h-5" />
              </div>
              <h2 className="text-[16px] font-semibold text-white mb-2">
                Select War Thunder Folder
              </h2>
              <p className="text-[13px] text-[#8e8e93] leading-relaxed mb-6">
                Choose your main War Thunder directory (containing{" "}
                <span className="text-[#e5e5ea] font-medium">lang.vromfs.bin</span>). WTIDE reads it in strict read-only mode and never alters original game files.
              </p>
              <button
                onClick={() => void handleSelectFolder()}
                className="px-5 py-2 rounded-xl bg-[#0a84ff] hover:bg-[#2994ff] text-white text-[13px] font-semibold transition"
              >
                Choose Game Folder
              </button>
            </div>
          </div>
        ) : view === "aircraft" ? (
          <div className="flex-1 min-h-0 flex flex-col">
            {/* Fixed Aligned Table Header */}
            <div className="grid grid-cols-[112px_minmax(220px,1.5fr)_minmax(180px,1fr)_minmax(220px,1.3fr)_88px] items-center gap-3 px-5 h-9 bg-[#13151b] border-b border-white/[0.06] text-[11px] font-medium uppercase tracking-wider text-[#8e8e93] shrink-0">
              <div>Preview</div>
              <div>Aircraft</div>
              <div>Gaijin Default (HUD)</div>
              <div>With WTIDE Mod</div>
              <div className="text-right">Action</div>
            </div>

            {/* Scrollable Rows */}
            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.04]">
              {filteredAircraft.slice(0, 250).map((a) => {
                const ovr = workspace.profile.manual_overrides[a.unit_id];
                const modName = computePreviewName(a, activePreset, ovr);
                const changed = modName !== a.clean_name_1;

                return (
                  <div
                    key={a.unit_id}
                    onClick={() => openEditor(a)}
                    className="grid grid-cols-[112px_minmax(220px,1.5fr)_minmax(180px,1fr)_minmax(220px,1.3fr)_88px] items-center gap-3 px-5 py-2 hover:bg-white/[0.03] cursor-pointer transition"
                  >
                    <div className="flex items-center">
                      <AircraftThumb unitId={a.unit_id} name={a.clean_name_0} />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <NationFlag nation={a.nation} className="w-5 h-3.5" />
                        <span className="text-[13px] font-medium text-white truncate">
                          {a.clean_name_0}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#636366] truncate mt-0.5 pl-7">
                        {a.unit_id}
                      </div>
                    </div>

                    <div className="text-[13px] text-[#8e8e93] truncate">
                      {a.clean_name_1}
                    </div>

                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-[13px] truncate ${
                          changed
                            ? "text-[#30d158] font-medium"
                            : "text-[#a1a1aa]"
                        }`}
                      >
                        {modName}
                      </span>
                      {ovr && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#0a84ff]/20 text-[#58a6ff] shrink-0">
                          Custom
                        </span>
                      )}
                    </div>

                    <div className="text-right">
                      <span className="text-[12px] text-[#0a84ff] font-medium">
                        Edit
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Protection & Backups View */
          <div className="flex-1 overflow-y-auto p-6">
            <div className="max-w-5xl mx-auto space-y-4">
              <section className="grid md:grid-cols-3 gap-3">
                <div className="bg-[#13151b] rounded-2xl p-5">
                  <div className="text-[11px] uppercase tracking-wider text-[#8e8e93]">
                    Original Steam Archive
                  </div>
                  <div className="text-[14px] font-semibold text-white mt-1">
                    lang.vromfs.bin (Untouched)
                  </div>
                  <p className="text-[12px] text-[#8e8e93] mt-1.5 leading-relaxed">
                    WTIDE only reads this file in read-only mode. Steam updates it normally on every game patch.
                  </p>
                  <div className="mt-3 text-[11px] font-mono text-[#30d158]">
                    BLAKE3: {workspace.vromfs_hash_short}...
                  </div>
                </div>

                <div className="bg-[#13151b] rounded-2xl p-5">
                  <div className="text-[11px] uppercase tracking-wider text-[#8e8e93]">
                    Isolated Override Layer
                  </div>
                  <div className="text-[14px] font-semibold text-white mt-1">
                    lang/zz_wtlm_overrides.csv
                  </div>
                  <p className="text-[12px] text-[#8e8e93] mt-1.5 leading-relaxed">
                    Customizations live in a separate override file loaded last by localization.blk. After an update, WTIDE refreshes base CSVs and reapplies your changes.
                  </p>
                  <div className="mt-3 text-[11px] text-[#a1a1aa]">
                    Status: {workspace.mod_active ? "Active in game" : "Inactive"}
                  </div>
                </div>

                <div className="bg-[#13151b] rounded-2xl p-5">
                  <div className="text-[11px] uppercase tracking-wider text-[#8e8e93]">
                    External Vault & Backups
                  </div>
                  <div className="text-[14px] font-semibold text-white mt-1">
                    {workspace.backup_count} backups stored externally
                  </div>
                  <p className="text-[12px] text-[#8e8e93] mt-1.5 leading-relaxed">
                    Your preferences and snapshots stay safe outside the game directory at:
                  </p>
                  <div className="mt-2 text-[11px] font-mono text-[#a1a1aa] truncate">
                    {workspace.vault_path}
                  </div>
                </div>
              </section>

              <section className="bg-[#13151b] rounded-2xl overflow-hidden">
                <div className="px-5 py-3 bg-white/[0.02] text-[13px] font-semibold text-white">
                  Sync History
                </div>
                <div className="divide-y divide-white/[0.04] text-[12px]">
                  {workspace.recent_logs.map((log, i) => (
                    <div key={i} className="px-5 py-3 flex items-center justify-between">
                      <div>
                        <span className="font-medium text-white">
                          {log.from_version
                            ? `${log.from_version} → ${log.to_version}`
                            : `Version ${log.to_version}`}
                        </span>
                        <span className="text-[#8e8e93] ml-2">
                          • {log.applied_override_keys} keys applied • {log.duration_ms} ms
                        </span>
                      </div>
                      <span className="text-[#30d158] font-medium">Success</span>
                    </div>
                  ))}
                  {workspace.recent_logs.length === 0 && (
                    <div className="p-6 text-center text-[#8e8e93]">
                      No activations recorded yet. Click &ldquo;Apply Mod&rdquo; when ready.
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>

      {/* 4. Blender-style Rectangular Bottom Status Bar */}
      <footer className="h-7 px-4 bg-[#0b0d12] border-t border-white/[0.07] flex items-center justify-between text-[11px] text-[#8e8e93] tabular-nums shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {workspace ? (
            <>
              <span className="inline-flex items-center gap-1.5 shrink-0">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    workspace.game_running
                      ? "bg-[#ff453a]"
                      : workspace.mod_active
                      ? "bg-[#30d158]"
                      : "bg-[#71717a]"
                  }`}
                />
                <span
                  className={
                    workspace.game_running
                      ? "text-[#ff453a]"
                      : workspace.mod_active
                      ? "text-[#30d158]"
                      : "text-[#c7c7cc]"
                  }
                >
                  {workspace.game_running
                    ? "Game Running (Locked)"
                    : workspace.mod_active
                    ? "Mod Active"
                    : "Original Game"}
                </span>
              </span>
              <span className="text-white/15">|</span>
              <span className="truncate">{wtRoot}</span>
              <span className="text-white/15 hidden md:inline">|</span>
              <span className="hidden md:inline-flex items-center gap-1 shrink-0">
                <Lock className="w-3 h-3 text-[#30d158]" />
                lang.vromfs.bin: Intact (Read-Only)
              </span>
            </>
          ) : (
            <span>No War Thunder folder selected</span>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {workspace && (
            <>
              <span>
                Showing {Math.min(filteredAircraft.length, 250)} /{" "}
                {workspace.aircraft.length} Aircraft
              </span>
              <span className="text-white/15">|</span>
              <span>
                War Thunder v{workspace.installation.detected_version ?? "?"}
              </span>
              <span className="text-white/15">|</span>
            </>
          )}
          <span className="text-[#c7c7cc] font-medium">WTIDE v0.1.2</span>
        </div>
      </footer>

      {/* Confirmation Modal */}
      {showActivateConfirm && workspace && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#16181f] rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#0a84ff]/15 text-[#0a84ff] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-[15px] font-semibold text-white">
                  Apply localization mod to War Thunder?
                </h3>
                <p className="text-[12px] text-[#8e8e93]">
                  War Thunder v{workspace.installation.detected_version} •{" "}
                  {activePreset === "full_designation"
                    ? "Full Detailed Names"
                    : "Gaijin Default"}
                </p>
              </div>
            </div>

            <div className="bg-white/[0.04] rounded-xl p-4 space-y-2 text-[12px] text-[#d1d1d6] leading-relaxed">
              <p>
                <strong className="text-white">1. Automatic backup:</strong> a snapshot of your current configuration is saved outside the game folder.
              </p>
              <p>
                <strong className="text-white">2. Original Steam files untouched:</strong>{" "}
                <code className="text-[#a1a1aa]">lang.vromfs.bin</code> and executables are never modified.
              </p>
              <p>
                <strong className="text-white">3. Update-safe:</strong> changes are written to a separate{" "}
                <code className="text-[#a1a1aa]">zz_wtlm_overrides.csv</code> file. After future patches, open WTIDE and click Update Mod.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setShowActivateConfirm(false)}
                className="px-4 py-2 rounded-lg text-[12px] font-medium bg-white/[0.07] hover:bg-white/[0.12] text-white transition"
              >
                Cancel
              </button>
              <button
                onClick={() => void confirmAndApplyMod()}
                className="px-4 py-2 rounded-lg text-[12px] font-semibold bg-[#0a84ff] hover:bg-[#2994ff] text-white transition"
              >
                Confirm & Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Help Modal */}
      {showHelpModal && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#16181f] rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-white">
                How Update Protection Works
              </h3>
              <button
                onClick={() => setShowHelpModal(false)}
                className="p-1 rounded-md hover:bg-white/[0.08] text-[#8e8e93]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[12px] text-[#d1d1d6] leading-relaxed">
              Steam and the Gaijin Launcher update <code className="text-[#a1a1aa]">lang.vromfs.bin</code> on every patch. WTIDE reads that updated archive in read-only mode, refreshes the base CSVs inside <code className="text-[#a1a1aa]">lang/</code>, and writes your names into a separate <code className="text-[#a1a1aa]">zz_wtlm_overrides.csv</code> file.
            </p>
            <div className="flex justify-end pt-2">
              <button
                onClick={() => setShowHelpModal(false)}
                className="px-4 py-1.5 rounded-lg text-[12px] font-semibold bg-[#0a84ff] text-white"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Individual Aircraft Editor Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#16181f] rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <AircraftThumb unitId={editing.unit_id} name={editing.clean_name_0} />
                <div>
                  <div className="flex items-center gap-2">
                    <NationFlag nation={editing.nation} className="w-5 h-3.5" />
                    <h3 className="text-[15px] font-semibold text-white">
                      {editing.clean_name_0}
                    </h3>
                  </div>
                  <p className="text-[11px] text-[#8e8e93] mt-0.5">
                    Unit ID: {editing.unit_id}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setEditing(null)}
                className="p-1.5 rounded-lg hover:bg-white/[0.08] text-[#8e8e93]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-1 bg-white/[0.05] p-1 rounded-lg text-[12px]">
              <button
                onClick={() => setSimpleMode(true)}
                className={`flex-1 py-1.5 rounded-md font-medium transition ${
                  simpleMode ? "bg-white/[0.12] text-white" : "text-[#8e8e93]"
                }`}
              >
                Simple Mode (1 Name)
              </button>
              <button
                onClick={() => setSimpleMode(false)}
                className={`flex-1 py-1.5 rounded-md font-medium transition ${
                  !simpleMode ? "bg-white/[0.12] text-white" : "text-[#8e8e93]"
                }`}
              >
                Advanced by Distance
              </button>
            </div>

            {simpleMode ? (
              <div>
                <label className="block text-[12px] text-[#8e8e93] mb-1.5">
                  Display name in Hangar and Battle
                </label>
                <input
                  value={draftUnified}
                  onChange={(e) => setDraftUnified(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg bg-[#0a0b0e] text-[13px] text-white focus:outline-none focus:ring-1 focus:ring-[#0a84ff]"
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
                    <label className="block text-[11px] text-[#8e8e93] mb-1">
                      {label as string}
                    </label>
                    <input
                      value={val as string}
                      onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-lg bg-[#0a0b0e] text-[13px] text-white focus:outline-none focus:ring-1 focus:ring-[#0a84ff]"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              {workspace?.profile.manual_overrides[editing.unit_id] ? (
                <button
                  onClick={() => void clearOverride(editing.unit_id)}
                  className="text-[12px] text-[#ff453a] hover:underline"
                >
                  Reset to default
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => setEditing(null)}
                  className="px-4 py-1.5 rounded-lg text-[12px] bg-white/[0.07] hover:bg-white/[0.12] text-white"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void saveEditor()}
                  className="px-4 py-1.5 rounded-lg text-[12px] font-semibold bg-[#0a84ff] hover:bg-[#2994ff] text-white"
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
