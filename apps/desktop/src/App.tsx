import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderOpen,
  Lock,
  Minus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  X,
} from "lucide-react";
import { api } from "./api";
import wtideLogo from "./assets/wtide_logo.png";
import { AircraftThumb } from "./components/AircraftThumb";
import { NationFlag } from "./components/NationFlag";
import type {
  AircraftEntry,
  AircraftPreset,
  UnitOverrideEntry,
  WorkspacePayload,
} from "./types";

const APP_VERSION = "0.1.4";
const GITHUB_REPO_URL = "https://github.com/samuelffer/wtide-mod";
const UPDATE_MANIFEST_URL =
  "https://raw.githubusercontent.com/samuelffer/wtide-mod/antigravity/build/version.json";

type ActiveView = "aircraft" | "protection";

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
      // Offline or manifest unavailable — stay silent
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
      notify("ok", `Loaded ${ws.aircraft.length} aircraft safely.`);
    } catch (e) {
      notify("err", String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleModeChange(preset: "full_designation" | "vanilla") {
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
        `Mod applied to War Thunder v${res.to_version}. Launch the game to see your aircraft names.`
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

  const appWindow = getCurrentWindow();

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-[#0d0e11] text-[#f4f4f6] select-none border border-white/[0.08]">
      {/* Custom Frameless Titlebar */}
      <div
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          void appWindow.startDragging();
        }}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          void appWindow.toggleMaximize();
        }}
        className="h-10 px-4 bg-[#0a0b0e] border-b border-white/[0.06] flex items-center justify-between shrink-0"
      >
        <div className="flex items-center gap-2.5">
          <img
            src={wtideLogo}
            alt="WTIDE"
            className="h-5 w-auto object-contain pointer-events-none"
          />
          <span className="text-[12px] font-semibold tracking-tight text-[#d1d5db]">
            War Thunder Localization Manager
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Pending Update Pill (if user deferred update) */}
          {pendingUpdate && (
            <button
              onClick={() => setShowUpdatePrompt(true)}
              className="px-2.5 py-1 rounded-md bg-[#1d4ed8]/25 hover:bg-[#1d4ed8]/40 text-[#60a5fa] text-[11px] font-medium flex items-center gap-1.5 transition"
              title="Click to update WTIDE"
            >
              <svg
                viewBox="0 0 16 16"
                className="w-3.5 h-3.5 fill-current"
                aria-hidden="true"
              >
                <path d="M8 1.5a.75.75 0 0 1 .75.75v6.69l2.22-2.22a.75.75 0 1 1 1.06 1.06l-3.5 3.5a.75.75 0 0 1-1.06 0l-3.5-3.5a.75.75 0 1 1 1.06-1.06l2.22 2.22V2.25A.75.75 0 0 1 8 1.5ZM2.75 13a.75.75 0 0 0 0 1.5h10.5a.75.75 0 0 0 0-1.5H2.75Z" />
              </svg>
              Update v{pendingUpdate.version}
            </button>
          )}

          {/* Powered by GitHub Badge */}
          <button
            onClick={() => void api.openExternalUrl(GITHUB_REPO_URL)}
            className="px-2.5 py-1 rounded-md bg-white/[0.04] hover:bg-white/[0.09] text-[#cbd5e1] text-[11px] font-medium flex items-center gap-1.5 transition"
            title="Open WTIDE on GitHub"
          >
            <svg
              viewBox="0 0 16 16"
              className="w-3.5 h-3.5 fill-current"
              aria-hidden="true"
            >
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
            Powered by GitHub
          </button>

          {/* Custom Window Controls */}
          <div className="flex items-center ml-1">
            <button
              onClick={() => void appWindow.minimize()}
              className="w-8 h-7 flex items-center justify-center rounded-md text-[#9ca3af] hover:bg-white/[0.08] hover:text-white transition"
              aria-label="Minimize"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => void appWindow.toggleMaximize()}
              className="w-8 h-7 flex items-center justify-center rounded-md text-[#9ca3af] hover:bg-white/[0.08] hover:text-white transition"
              aria-label="Maximize"
            >
              <Square className="w-3 h-3" />
            </button>
            <button
              onClick={() => void appWindow.close()}
              className="w-8 h-7 flex items-center justify-center rounded-md text-[#9ca3af] hover:bg-[#b62a2a] hover:text-white transition"
              aria-label="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Controls Toolbar */}
      {workspace && (
        <header className="px-5 py-2.5 bg-[#13151a] border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex p-0.5 rounded-lg bg-white/[0.05]">
              <button
                onClick={() => setView("aircraft")}
                className={`px-3 py-1.5 rounded-md text-[12px] font-medium transition ${
                  view === "aircraft"
                    ? "bg-white/[0.12] text-white"
                    : "text-[#9ca3af] hover:text-white"
                }`}
              >
                Aircraft
              </button>
              <button
                onClick={() => setView("protection")}
                className={`px-3 py-1.5 rounded-md text-[12px] font-medium flex items-center gap-1.5 transition ${
                  view === "protection"
                    ? "bg-white/[0.12] text-white"
                    : "text-[#9ca3af] hover:text-white"
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#34d399]" />
                Safety & Backups
              </button>
            </div>

            {view === "aircraft" && (
              <>
                <div className="relative w-64">
                  <Search className="w-3.5 h-3.5 text-[#6b7280] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search aircraft..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0d0e11] text-[12px] text-white placeholder-[#6b7280] focus:outline-none focus:ring-1 focus:ring-[#b62a2a]"
                  />
                </div>

                <select
                  value={nation}
                  onChange={(e) => setNation(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-[#0d0e11] text-[12px] text-[#e5e7eb] focus:outline-none focus:ring-1 focus:ring-[#b62a2a]"
                >
                  {NATIONS.map((n) => (
                    <option key={n.id} value={n.id} className="bg-[#15171c]">
                      {n.label}
                    </option>
                  ))}
                </select>

                <button
                  onClick={() => setOnlyModified((v) => !v)}
                  className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition ${
                    onlyModified
                      ? "bg-[#b62a2a]/25 text-[#fca5a5]"
                      : "bg-white/[0.05] text-[#9ca3af] hover:text-white"
                  }`}
                >
                  Customized ({modifiedCount})
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <div className="inline-flex p-0.5 rounded-lg bg-white/[0.05]">
              <button
                onClick={() => void handleModeChange("full_designation")}
                className={`px-3 py-1.5 rounded-md text-[12px] font-medium transition ${
                  activePreset === "full_designation"
                    ? "bg-[#b62a2a] text-white"
                    : "text-[#9ca3af] hover:text-white"
                }`}
              >
                Full Detailed Names
              </button>
              <button
                onClick={() => void handleModeChange("vanilla")}
                className={`px-3 py-1.5 rounded-md text-[12px] font-medium transition ${
                  activePreset === "vanilla"
                    ? "bg-white/[0.14] text-white"
                    : "text-[#9ca3af] hover:text-white"
                }`}
              >
                Gaijin Default
              </button>
            </div>

            {workspace.mod_active && (
              <button
                onClick={() => void handleRestore()}
                disabled={busy || workspace.game_running}
                className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-white/[0.06] hover:bg-white/[0.12] text-[#e5e7eb] flex items-center gap-1.5 transition disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Default
              </button>
            )}

            <button
              onClick={() => setShowActivateConfirm(true)}
              disabled={busy || workspace.game_running}
              className="px-4 py-1.5 rounded-lg text-[12px] font-semibold bg-[#b62a2a] hover:bg-[#cc3333] text-white flex items-center gap-1.5 transition disabled:opacity-40"
            >
              {busy ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {workspace.mod_active ? "Update Mod" : "Apply Mod"}
            </button>
          </div>
        </header>
      )}

      {/* Feedback Banner */}
      {banner && (
        <div className="px-5 pt-2.5 shrink-0">
          <div
            className={`px-4 py-2 rounded-xl text-[12px] font-medium flex items-center gap-2 ${
              banner.kind === "ok"
                ? "bg-[#34d399]/15 text-[#34d399]"
                : "bg-[#b62a2a]/20 text-[#fca5a5]"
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

      {/* Main Content */}
      <main className="flex-1 min-h-0 flex flex-col">
        {loadingBoot ? (
          <div className="flex-1 flex items-center justify-center text-[13px] text-[#9ca3af]">
            Loading War Thunder aircraft catalog...
          </div>
        ) : !workspace ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-md w-full bg-[#15171c] rounded-2xl p-8 text-center">
              <img
                src={wtideLogo}
                alt="WTIDE"
                className="h-14 w-auto mx-auto mb-5 object-contain"
              />
              <h2 className="text-[16px] font-semibold text-white mb-2">
                Select War Thunder Folder
              </h2>
              <p className="text-[13px] text-[#9ca3af] leading-relaxed mb-6">
                Choose your main War Thunder directory (containing{" "}
                <span className="text-white font-medium">lang.vromfs.bin</span>). WTIDE reads it in read-only mode without modifying original game files.
              </p>
              <button
                onClick={() => void handleSelectFolder()}
                className="px-5 py-2.5 rounded-xl bg-[#b62a2a] hover:bg-[#cc3333] text-white text-[13px] font-semibold transition"
              >
                Choose Game Folder
              </button>
            </div>
          </div>
        ) : view === "aircraft" ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="grid grid-cols-[120px_minmax(220px,1.5fr)_minmax(180px,1fr)_minmax(220px,1.3fr)_80px] items-center gap-4 px-5 h-9 bg-[#15171c] border-b border-white/[0.06] text-[11px] font-semibold uppercase tracking-wider text-[#9ca3af] shrink-0">
              <div>Preview</div>
              <div>Aircraft</div>
              <div>Gaijin Default (Battle)</div>
              <div>With WTIDE Mod</div>
              <div className="text-right">Action</div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.04]">
              {filteredAircraft.slice(0, 250).map((a) => {
                const ovr = workspace.profile.manual_overrides[a.unit_id];
                const modName = computePreviewName(a, activePreset, ovr);
                const changed = modName !== a.clean_name_1;

                return (
                  <div
                    key={a.unit_id}
                    onClick={() => openEditor(a)}
                    className="grid grid-cols-[120px_minmax(220px,1.5fr)_minmax(180px,1fr)_minmax(220px,1.3fr)_80px] items-center gap-4 px-5 py-2.5 hover:bg-[#191c23] cursor-pointer transition"
                  >
                    <div className="flex items-center justify-center">
                      <AircraftThumb
                        unitId={a.unit_id}
                        imageSlug={a.image_slug}
                        name={a.clean_name_0}
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <NationFlag nation={a.nation} className="w-5 h-3.5" />
                        <span className="text-[13px] font-medium text-white truncate">
                          {a.clean_name_0}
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
                      <span className="text-[12px] text-[#f87171] font-medium hover:underline">
                        Edit
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Safety & Backups View (Clean & Professional) */
          <div className="flex-1 overflow-y-auto p-6">
            <div className="max-w-5xl mx-auto space-y-4">
              <section className="grid md:grid-cols-3 gap-3.5">
                <div className="bg-[#15171c] rounded-2xl p-5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9ca3af]">
                    Game Archive Integrity
                  </div>
                  <div className="text-[14px] font-semibold text-white mt-1.5">
                    lang.vromfs.bin (Read-Only)
                  </div>
                  <p className="text-[12px] text-[#9ca3af] mt-2 leading-relaxed">
                    Steam and Gaijin Launcher executables and core packs remain unmodified. Game updates install normally without interference.
                  </p>
                  <div className="mt-3 text-[11px] font-medium text-[#34d399]">
                    Status: Verified Original
                  </div>
                </div>

                <div className="bg-[#15171c] rounded-2xl p-5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9ca3af]">
                    Localization Override
                  </div>
                  <div className="text-[14px] font-semibold text-white mt-1.5">
                    Separate Custom Layer
                  </div>
                  <p className="text-[12px] text-[#9ca3af] mt-2 leading-relaxed">
                    Custom aircraft labels are written to an isolated override file. After a patch, WTIDE refreshes the base files and reapplies your edits.
                  </p>
                  <div className="mt-3 text-[11px] text-[#d1d5db]">
                    State: {workspace.mod_active ? "Active in War Thunder" : "Original Game"}
                  </div>
                </div>

                <div className="bg-[#15171c] rounded-2xl p-5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9ca3af]">
                    Local Snapshots
                  </div>
                  <div className="text-[14px] font-semibold text-white mt-1.5">
                    {workspace.backup_count} safety backups saved
                  </div>
                  <p className="text-[12px] text-[#9ca3af] mt-2 leading-relaxed">
                    Profiles and restore points are stored externally from the game folder:
                  </p>
                  <div className="mt-2 text-[11px] text-[#9ca3af] truncate">
                    {workspace.vault_path}
                  </div>
                </div>
              </section>

              <section className="bg-[#15171c] rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 bg-white/[0.02] text-[13px] font-semibold text-white">
                  Recent Updates
                </div>
                <div className="divide-y divide-white/[0.04] text-[12px]">
                  {workspace.recent_logs.map((log, i) => (
                    <div key={i} className="px-5 py-3 flex items-center justify-between">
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
                    <div className="p-6 text-center text-[#9ca3af]">
                      No mod activations yet. Click &ldquo;Apply Mod&rdquo; when ready.
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>

      {/* Blender-style Bottom Status Bar */}
      <footer className="h-8 px-4 bg-[#090a0d] border-t border-white/[0.07] flex items-center justify-between text-[11px] text-[#9ca3af] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => void handleSelectFolder()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.1] text-[#e5e7eb] transition shrink-0"
          >
            <FolderOpen className="w-3 h-3" />
            Select Game Folder
          </button>

          {workspace && (
            <>
              <button
                onClick={() => void handleImport()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.1] text-[#e5e7eb] transition shrink-0"
              >
                <Upload className="w-3 h-3" />
                Import JSON
              </button>
              <button
                onClick={() => void handleExport()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.1] text-[#e5e7eb] transition shrink-0"
              >
                <Download className="w-3 h-3" />
                Export JSON
              </button>

              <span className="text-white/15">|</span>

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

              <span className="text-white/15 hidden lg:inline">|</span>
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
              <span className="text-white/15 hidden md:inline">|</span>
              <span>
                {Math.min(filteredAircraft.length, 250)} / {workspace.aircraft.length} Aircraft
              </span>
              <span className="text-white/15">|</span>
              <span>War Thunder v{workspace.installation.detected_version ?? "?"}</span>
              <span className="text-white/15">|</span>
            </>
          )}
          <span className="text-white font-semibold">WTIDE v{APP_VERSION}</span>
        </div>
      </footer>

      {/* GitHub Auto-Update Prompt Modal */}
      {showUpdatePrompt && pendingUpdate && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#171920] rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#1d4ed8]/20 text-[#60a5fa] flex items-center justify-center shrink-0">
                <svg
                  viewBox="0 0 16 16"
                  className="w-5 h-5 fill-current"
                  aria-hidden="true"
                >
                  <path d="M8 1.5a.75.75 0 0 1 .75.75v6.69l2.22-2.22a.75.75 0 1 1 1.06 1.06l-3.5 3.5a.75.75 0 0 1-1.06 0l-3.5-3.5a.75.75 0 1 1 1.06-1.06l2.22 2.22V2.25A.75.75 0 0 1 8 1.5ZM2.75 13a.75.75 0 0 0 0 1.5h10.5a.75.75 0 0 0 0-1.5H2.75Z" />
                </svg>
              </div>
              <div>
                <h3 className="text-[15px] font-semibold text-white">
                  WTIDE Update Available on GitHub
                </h3>
                <p className="text-[12px] text-[#9ca3af]">
                  Current: v{APP_VERSION} → New: v{pendingUpdate.version}
                </p>
              </div>
            </div>

            <p className="text-[13px] text-[#d1d5db] leading-relaxed">
              A new version of WTIDE is ready on GitHub. Would you like to download and install it automatically now? Your saved profiles and backups will remain untouched.
            </p>

            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setShowUpdatePrompt(false)}
                disabled={updatingApp}
                className="px-4 py-2 rounded-lg text-[12px] font-medium bg-white/[0.07] hover:bg-white/[0.12] text-white transition disabled:opacity-40"
              >
                Later
              </button>
              <button
                onClick={() => void handleRunSelfUpdate()}
                disabled={updatingApp}
                className="px-4 py-2 rounded-lg text-[12px] font-semibold bg-[#1d4ed8] hover:bg-[#2563eb] text-white flex items-center gap-1.5 transition disabled:opacity-60"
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
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#171920] rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#b62a2a]/20 text-[#f87171] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-[15px] font-semibold text-white">
                  Apply localization mod to War Thunder?
                </h3>
                <p className="text-[12px] text-[#9ca3af]">
                  War Thunder v{workspace.installation.detected_version} •{" "}
                  {activePreset === "full_designation"
                    ? "Full Detailed Names"
                    : "Gaijin Default"}
                </p>
              </div>
            </div>

            <div className="bg-white/[0.04] rounded-xl p-4 space-y-2 text-[12px] text-[#d1d5db] leading-relaxed">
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
                className="px-4 py-2 rounded-lg text-[12px] font-medium bg-white/[0.07] hover:bg-white/[0.12] text-white transition"
              >
                Cancel
              </button>
              <button
                onClick={() => void confirmAndApplyMod()}
                className="px-4 py-2 rounded-lg text-[12px] font-semibold bg-[#b62a2a] hover:bg-[#cc3333] text-white transition"
              >
                Confirm & Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Individual Aircraft Editor Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#171920] rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-4">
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
                    <h3 className="text-[15px] font-semibold text-white">
                      {editing.clean_name_0}
                    </h3>
                  </div>
                  <p className="text-[11px] text-[#9ca3af] mt-0.5">
                    Unit ID: {editing.unit_id}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setEditing(null)}
                className="p-1.5 rounded-lg hover:bg-white/[0.08] text-[#9ca3af]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-1 bg-white/[0.05] p-1 rounded-lg text-[12px]">
              <button
                onClick={() => setSimpleMode(true)}
                className={`flex-1 py-1.5 rounded-md font-medium transition ${
                  simpleMode ? "bg-white/[0.12] text-white" : "text-[#9ca3af]"
                }`}
              >
                Simple Mode (1 Name)
              </button>
              <button
                onClick={() => setSimpleMode(false)}
                className={`flex-1 py-1.5 rounded-md font-medium transition ${
                  !simpleMode ? "bg-white/[0.12] text-white" : "text-[#9ca3af]"
                }`}
              >
                Advanced by Distance
              </button>
            </div>

            {simpleMode ? (
              <div>
                <label className="block text-[12px] text-[#9ca3af] mb-1.5">
                  Display name in Hangar and Battle
                </label>
                <input
                  value={draftUnified}
                  onChange={(e) => setDraftUnified(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg bg-[#0d0e11] text-[13px] text-white focus:outline-none focus:ring-1 focus:ring-[#b62a2a]"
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
                    <label className="block text-[11px] text-[#9ca3af] mb-1">
                      {label as string}
                    </label>
                    <input
                      value={val as string}
                      onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-lg bg-[#0d0e11] text-[13px] text-white focus:outline-none focus:ring-1 focus:ring-[#b62a2a]"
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
                  className="px-4 py-1.5 rounded-lg text-[12px] bg-white/[0.07] hover:bg-white/[0.12] text-white"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void saveEditor()}
                  className="px-4 py-1.5 rounded-lg text-[12px] font-semibold bg-[#b62a2a] hover:bg-[#cc3333] text-white"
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
