import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { NationFlag } from "./components/NationFlag";
import { WikiUnitCard } from "./components/WikiUnitCard";
import type {
  AircraftEntry,
  AircraftPreset,
  UnitOverrideEntry,
  UserProfile,
  VehicleCategory,
  WorkspacePayload,
} from "./types";

const APP_VERSION = "0.2.0";
const GITHUB_REPO_URL = "https://github.com/samuelffer/wtide-mod";
const UPDATE_MANIFEST_URL =
  "https://raw.githubusercontent.com/samuelffer/wtide-mod/antigravity/build/version.json";

type CategoryTab = "all" | "aircraft" | "helicopter";
type ViewMode = "list" | "cards";
type ShellTheme = "dark" | "light";

interface UpdateInfo {
  version: string;
  download_url: string;
}

const NATIONS = [
  { id: "all", label: "All" },
  { id: "usa", label: "USA" },
  { id: "germany", label: "Germany" },
  { id: "ussr", label: "USSR" },
  { id: "britain", label: "Britain" },
  { id: "japan", label: "Japan" },
  { id: "china", label: "China" },
  { id: "italy", label: "Italy" },
  { id: "france", label: "France" },
  { id: "sweden", label: "Sweden" },
  { id: "israel", label: "Israel" },
];

const CATEGORY_LABEL: Record<string, string> = {
  aircraft: "Air",
  helicopter: "Heli",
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
  const [tab, setTab] = useState<CategoryTab>("all");
  const [nation, setNation] = useState("all");
  const [search, setSearch] = useState("");
  const [onlyModified, setOnlyModified] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [theme, setTheme] = useState<ShellTheme>("dark");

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

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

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
      `Saved override for ${selectedVehicle.clean_name_0}. Click Apply to write changes.`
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

  async function handleClickApply() {
    if (!(await ensureGameClosed())) return;
    setShowActivateConfirm(true);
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
        `Mod applied to War Thunder v${res.to_version} (${res.override_keys_written} keys written).`
      );
    } catch (e) {
      notify("err", String(e));
    } finally {
      setBusy(false);
    }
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
      notify("ok", `Preset "${imported.name}" imported. Click Apply to activate.`);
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

  const nationCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0 };
    if (!workspace) return counts;
    for (const v of workspace.aircraft) {
      if (tab === "aircraft" && v.category !== "aircraft") continue;
      if (tab === "helicopter" && v.category !== "helicopter") continue;
      counts.all = (counts.all ?? 0) + 1;
      counts[v.nation] = (counts[v.nation] ?? 0) + 1;
    }
    return counts;
  }, [workspace, tab]);

  const filteredVehicles = useMemo(() => {
    if (!workspace) return [];
    const q = search.trim().toLowerCase();
    return workspace.aircraft.filter((a) => {
      if (tab === "aircraft" && a.category !== "aircraft") return false;
      if (tab === "helicopter" && a.category !== "helicopter") return false;
      if (nation !== "all" && a.nation !== nation) return false;
      if (onlyModified) {
        const ovr = workspace.profile.manual_overrides[a.unit_id];
        if (!ovr) return false;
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
    workspace &&
      selectedVehicle &&
      workspace.profile.manual_overrides[selectedVehicle.unit_id]
  );

  return (
    <div className="wt-app-shell">
      {/* Sticky Wiki Header (50px, var(--wt-bg-header)) */}
      <header className="wt-app-header">
        <div className="wt-app-brand">
          <span className="wt-app-brand-name">WTIDE Mod</span>
          <span className="wt-app-brand-sub">War Thunder Localization</span>
        </div>

        <div className="wt-app-header-actions">
          {pendingUpdate && (
            <button
              onClick={() => setShowUpdatePrompt(true)}
              className="wt-btn wt-btn--header"
              title="Click to update WTIDE Mod"
            >
              <i className="bi bi-arrow-clockwise" />
              Update v{pendingUpdate.version}
            </button>
          )}

          <button
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            className="wt-btn wt-btn--header"
            title="Switch shell theme (unit browser stays dark)"
          >
            <i className={theme === "dark" ? "bi bi-sun" : "bi bi-moon-stars"} />
            {theme === "dark" ? "Light" : "Dark"}
          </button>

          <button
            onClick={() => void api.openExternalUrl(GITHUB_REPO_URL)}
            className="wt-btn wt-btn--header"
            title="github.com/samuelffer/wtide-mod"
          >
            <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
            Powered by GitHub
          </button>

          {workspace && (
            <button
              onClick={() => void handleClickApply()}
              disabled={busy}
              className="wt-btn wt-btn--apply"
            >
              {busy ? "Applying..." : "Apply"}
            </button>
          )}
        </div>
      </header>

      {/* Main Content Body */}
      {loadingBoot ? (
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--wt-text-secondary)",
            fontSize: "14px",
          }}
        >
          Loading War Thunder vehicle catalog...
        </div>
      ) : !workspace ? (
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px",
          }}
        >
          <div
            style={{
              maxWidth: "420px",
              width: "100%",
              backgroundColor: "var(--wt-bg-block)",
              border: "1px solid var(--wt-border-color)",
              borderRadius: "var(--wt-radius)",
              padding: "20px",
            }}
          >
            <h2
              style={{
                fontSize: "20px",
                fontWeight: 500,
                margin: "0 0 8px 0",
              }}
            >
              Select War Thunder folder
            </h2>
            <p
              style={{
                fontSize: "14px",
                color: "var(--wt-text-secondary)",
                margin: "0 0 16px 0",
                lineHeight: "20px",
              }}
            >
              Choose your main War Thunder directory containing{" "}
              <strong style={{ fontWeight: 500, color: "var(--wt-text-primary)" }}>
                lang.vromfs.bin
              </strong>
              . WTIDE Mod reads it in read-only mode without modifying original game files.
            </p>
            <button
              onClick={() => void handleSelectFolder()}
              className="wt-btn wt-btn--apply"
            >
              Choose Game Folder
            </button>
          </div>
        </div>
      ) : (
        <div className="wt-app-body">
          {/* Left Wiki Sidebar (.wt-nav) */}
          <aside className="wt-sidebar">
            <div className="wt-sidebar-group">Categories</div>
            {(
              [
                ["all", "All Vehicles", categoryCounts.all],
                ["aircraft", "Aircraft", categoryCounts.aircraft],
                ["helicopter", "Helicopters", categoryCounts.helicopter],
              ] as [CategoryTab, string, number][]
            ).map(([id, label, count]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`wt-nav__item ${tab === id ? "active" : ""}`}
              >
                <span>{label}</span>
                <span className="wt-nav__item-count">{count}</span>
              </button>
            ))}

            <div className="wt-sidebar-divider" />

            <div className="wt-sidebar-group">Naming Mode</div>
            <button
              onClick={() => void handleModeChange("full_designation")}
              className={`wt-nav__item ${
                currentScopePreset === "full_designation" ? "active" : ""
              }`}
            >
              <span>Full Detailed Names</span>
            </button>
            <button
              onClick={() => void handleModeChange("vanilla")}
              className={`wt-nav__item ${
                currentScopePreset === "vanilla" ? "active" : ""
              }`}
            >
              <span>Gaijin Default</span>
            </button>

            <div className="wt-sidebar-divider" />

            <div className="wt-sidebar-group">Installation</div>
            <div className="wt-sidebar-meta">
              <div>
                Game:{" "}
                <strong>v{workspace.installation.detected_version ?? "?"}</strong>
              </div>
              <div>
                Synced:{" "}
                <strong>
                  {workspace.last_synced_version
                    ? `v${workspace.last_synced_version}`
                    : "None"}
                </strong>
              </div>
              <div>
                Layer:{" "}
                <strong
                  style={{
                    color: workspace.needs_sync
                      ? "var(--wt-accent-premium)"
                      : workspace.mod_active
                      ? "var(--wt-accent-squad)"
                      : "var(--wt-text-primary)",
                  }}
                >
                  {workspace.needs_sync
                    ? "Outdated"
                    : workspace.mod_active
                    ? "Active"
                    : "Vanilla"}
                </strong>
              </div>
              <div>
                Snapshots: <strong>{workspace.backup_count}</strong>
              </div>
            </div>

            <div className="wt-sidebar-actions">
              <button onClick={() => void handleSelectFolder()} className="wt-btn">
                Select Game Folder
              </button>
              {workspace.mod_active && (
                <button
                  onClick={() => void handleRestore()}
                  disabled={busy}
                  className="wt-btn"
                >
                  Restore Default
                </button>
              )}
              <button onClick={() => void handleImport()} className="wt-btn">
                Import Preset JSON
              </button>
              <button onClick={() => void handleExport()} className="wt-btn">
                Export Preset JSON
              </button>
            </div>
          </aside>

          {/* Center Main Column */}
          <section className="wt-main-col">
            {/* War Thunder Update Alert */}
            {workspace.needs_sync && (
              <div className="wt-update-alert">
                <div>
                  <div className="wt-update-alert-title">
                    War Thunder update detected
                    {workspace.last_synced_version &&
                    workspace.installation.detected_version &&
                    workspace.last_synced_version !==
                      workspace.installation.detected_version
                      ? ` (v${workspace.last_synced_version} -> v${workspace.installation.detected_version})`
                      : ""}
                  </div>
                  <div className="wt-update-alert-desc">
                    Re-apply the mod to refresh base localization files and prevent
                    missing key bugs like{" "}
                    <span style={{ fontFamily: "Consolas, monospace" }}>
                      aircraft/f4s
                    </span>
                    .
                  </div>
                </div>
                <button
                  onClick={() => void handleClickApply()}
                  disabled={busy}
                  className="wt-btn wt-btn--apply"
                >
                  Re-Apply Mod
                </button>
              </div>
            )}

            {/* Feedback Bar */}
            {banner && (
              <div
                className={`wt-feedback-bar ${
                  banner.kind === "ok"
                    ? "wt-feedback-bar--ok"
                    : "wt-feedback-bar--err"
                }`}
              >
                {banner.text}
              </div>
            )}

            {/* Nation Nav Tabs (.navtabs_wrapper + .navtabs_item) */}
            <div className="wt-navtabs-bar">
              <div className="navtabs_wrapper">
                {NATIONS.map((n) => {
                  const cnt = nationCounts[n.id] ?? 0;
                  if (n.id !== "all" && cnt === 0) return null;
                  return (
                    <button
                      key={n.id}
                      onClick={() => setNation(n.id)}
                      className={`navtabs_item ${nation === n.id ? "active" : ""}`}
                      style={{ background: "transparent", border: 0 }}
                    >
                      <span className="navtabs_item-label">{n.label}</span>
                      <span className="navtabs_item-counter">{cnt}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Filter Bar (.unit-filters_line + .unit-filters_panel + .unit-filters_result) */}
            <div className="wt-filters-block">
              <div className="unit-filters_line" />
              <div className="unit-filters_panel">
                <div className="unit-filters_wrapper">
                  <div className="wt-search-wrap">
                    <i className="bi bi-search" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search vehicle or unit_id..."
                      className="wt-search-input"
                    />
                  </div>

                  <button
                    onClick={() => setOnlyModified((v) => !v)}
                    className={`unit-filter ${onlyModified ? "active" : ""}`}
                  >
                    <i
                      className={
                        onlyModified ? "bi bi-funnel-fill" : "bi bi-funnel"
                      }
                    />
                    Customized ({modifiedCount})
                  </button>

                  {(search || nation !== "all" || onlyModified) && (
                    <button
                      onClick={() => {
                        setSearch("");
                        setNation("all");
                        setOnlyModified(false);
                      }}
                      className="unit-filters_clear"
                    >
                      <i className="bi bi-x-lg" /> Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="unit-filters_result">
                <span>
                  <span className="unit-filters_amount">
                    {filteredVehicles.length}
                  </span>{" "}
                  vehicles
                </span>
                <div style={{ marginLeft: "auto", display: "flex", gap: "6px" }}>
                  <button
                    onClick={() => setViewMode("cards")}
                    className={`unit-filters_view ${
                      viewMode === "cards" ? "active" : ""
                    }`}
                  >
                    <i className="bi bi-grid-3x3-gap" />
                    Cards
                  </button>
                  <button
                    onClick={() => setViewMode("list")}
                    className={`unit-filters_view ${
                      viewMode === "list" ? "active" : ""
                    }`}
                  >
                    <i className="bi bi-list-ul" />
                    List
                  </button>
                </div>
              </div>
            </div>

            {/* Dark Unit Browser Surface (ALWAYS #242e33) */}
            <div className="wt-browser-surface">
              {viewMode === "list" ? (
                <div className="wt-ulist">
                  <table className="wt-ulist_instance">
                    <thead>
                      <tr className="wt-ulist_header">
                        <th style={{ textAlign: "left", paddingLeft: "25px" }}>
                          Vehicle
                        </th>
                        <th style={{ width: "64px" }}>Type</th>
                        <th style={{ textAlign: "left", paddingLeft: "10px" }}>
                          Unit ID
                        </th>
                        <th style={{ textAlign: "left", paddingLeft: "10px" }}>
                          Gaijin Default
                        </th>
                        <th style={{ textAlign: "left", paddingLeft: "10px" }}>
                          WTIDE Output
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredVehicles.slice(0, 300).map((a) => {
                        const ovr = workspace.profile.manual_overrides[a.unit_id];
                        const modName = computePreviewName(
                          a,
                          workspace.profile,
                          ovr
                        );
                        const isSelected = selectedVehicle?.unit_id === a.unit_id;
                        const tierClass = ovr
                          ? "wt-ulist_unit--squad"
                          : a.category === "helicopter"
                          ? "wt-ulist_unit--prem"
                          : "wt-ulist_unit--regular";

                        return (
                          <tr
                            key={a.unit_id}
                            onClick={() => setSelectedUnitId(a.unit_id)}
                            className={`wt-ulist_unit ${tierClass} ${
                              isSelected ? "selected" : ""
                            }`}
                          >
                            <td className="wt-ulist_unit-name">
                              <div className="wt-ulist_unit-name-wrap">
                                <NationFlag nation={a.nation} />
                                <span>{a.clean_name_0}</span>
                              </div>
                            </td>
                            <td
                              style={{
                                fontSize: "13px",
                                color: "var(--wt-tree-subheader-text)",
                              }}
                            >
                              {CATEGORY_LABEL[a.category] ?? "Unit"}
                            </td>
                            <td className="wt-ulist_unit-id">{a.unit_id}</td>
                            <td
                              style={{
                                textAlign: "left",
                                color: "var(--wt-tree-subheader-text)",
                                fontFamily: "var(--wt-font-unit)",
                              }}
                            >
                              {a.clean_name_1}
                            </td>
                            <td className="wt-ulist_unit-output">
                              {modName}
                              {ovr && (
                                <span
                                  style={{
                                    marginLeft: "8px",
                                    fontSize: "11px",
                                    color: "var(--wt-accent-squad)",
                                  }}
                                >
                                  (Custom)
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div>
                  <div className="wt-cards-header">
                    <span>
                      {tab === "aircraft"
                        ? "Aircraft"
                        : tab === "helicopter"
                        ? "Helicopters"
                        : "Aircraft & Helicopters"}
                    </span>
                    <span style={{ fontSize: "12px", color: "var(--wt-tree-subheader-text)" }}>
                      Showing {Math.min(filteredVehicles.length, 300)} of{" "}
                      {filteredVehicles.length}
                    </span>
                  </div>
                  <div className="wt-cards-grid">
                    {filteredVehicles.slice(0, 300).map((a) => {
                      const ovr = workspace.profile.manual_overrides[a.unit_id];
                      const modName = computePreviewName(
                        a,
                        workspace.profile,
                        ovr
                      );
                      const isSelected = selectedVehicle?.unit_id === a.unit_id;
                      const variant = ovr
                        ? "squad"
                        : a.category === "helicopter"
                        ? "prem"
                        : "regular";

                      return (
                        <div
                          key={a.unit_id}
                          onClick={() => setSelectedUnitId(a.unit_id)}
                          className={`wt-card-slot ${isSelected ? "selected" : ""}`}
                          title={`${a.clean_name_0} (${a.unit_id})`}
                        >
                          <WikiUnitCard
                            unitId={a.unit_id}
                            imageSlug={a.image_slug}
                            displayName={modName}
                            badgeText={CATEGORY_LABEL[a.category]}
                            variant={variant}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {filteredVehicles.length === 0 && (
                <div
                  style={{
                    padding: "32px",
                    textAlign: "center",
                    fontSize: "14px",
                    color: "var(--wt-tree-subheader-text)",
                  }}
                >
                  No vehicles match the current filter.
                </div>
              )}
            </div>
          </section>

          {/* Right Unit Inspector Pane */}
          <aside className="wt-inspector">
            <div className="wt-inspector-section">
              {selectedVehicle ? (
                <>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      marginBottom: "12px",
                    }}
                  >
                    <WikiUnitCard
                      unitId={selectedVehicle.unit_id}
                      imageSlug={selectedVehicle.image_slug}
                      displayName={computePreviewName(
                        selectedVehicle,
                        workspace.profile,
                        workspace.profile.manual_overrides[
                          selectedVehicle.unit_id
                        ]
                      )}
                      badgeText={CATEGORY_LABEL[selectedVehicle.category]}
                      variant={
                        selectedHasOverride
                          ? "squad"
                          : selectedVehicle.category === "helicopter"
                          ? "prem"
                          : "regular"
                      }
                    />
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "6px",
                        }}
                      >
                        <NationFlag nation={selectedVehicle.nation} />
                        <span
                          style={{
                            fontSize: "13px",
                            color: "var(--wt-text-secondary)",
                          }}
                        >
                          {CATEGORY_LABEL[selectedVehicle.category]}
                        </span>
                      </div>
                      <div
                        style={{
                          fontFamily: "Consolas, monospace",
                          fontSize: "12px",
                          color: "var(--wt-text-secondary)",
                          marginTop: "4px",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {selectedVehicle.unit_id}
                      </div>
                    </div>
                  </div>

                  <h2 className="wt-inspector-title">
                    {selectedVehicle.clean_name_0}
                  </h2>
                  <p className="wt-inspector-sub">
                    Gaijin Battle Name: {selectedVehicle.clean_name_1}
                  </p>

                  <div
                    style={{
                      display: "flex",
                      gap: "6px",
                      marginBottom: "12px",
                    }}
                  >
                    <button
                      onClick={() => setSimpleMode(true)}
                      className={`unit-filters_view ${
                        simpleMode ? "active" : ""
                      }`}
                      style={{ flex: 1, justifyContent: "center" }}
                    >
                      Simple (1 Name)
                    </button>
                    <button
                      onClick={() => setSimpleMode(false)}
                      className={`unit-filters_view ${
                        !simpleMode ? "active" : ""
                      }`}
                      style={{ flex: 1, justifyContent: "center" }}
                    >
                      Per-Distance
                    </button>
                  </div>

                  {simpleMode ? (
                    <div style={{ marginBottom: "12px" }}>
                      <label className="wt-field-label">
                        Display name (Hangar &amp; Battle)
                      </label>
                      <input
                        value={draftUnified}
                        onChange={(e) => setDraftUnified(e.target.value)}
                        className="wt-field-input"
                      />
                    </div>
                  ) : (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                        marginBottom: "12px",
                      }}
                    >
                      {[
                        ["Hangar / Tech Tree (_shop)", draftShop, setDraftShop],
                        ["Close Range (_0)", draft0, setDraft0],
                        ["Medium Range / HUD (_1)", draft1, setDraft1],
                        ["Short Marker (_2)", draft2, setDraft2],
                      ].map(([label, val, setter]) => (
                        <div key={label as string}>
                          <label className="wt-field-label">
                            {label as string}
                          </label>
                          <input
                            value={val as string}
                            onChange={(e) =>
                              (setter as (v: string) => void)(e.target.value)
                            }
                            className="wt-field-input"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "8px",
                    }}
                  >
                    <button
                      onClick={() =>
                        void clearOverride(selectedVehicle.unit_id)
                      }
                      disabled={!selectedHasOverride}
                      className="wt-btn"
                    >
                      Reset Unit
                    </button>
                    <button
                      onClick={() => void saveInspector()}
                      className="wt-btn wt-btn--apply"
                    >
                      Save Override
                    </button>
                  </div>
                </>
              ) : (
                <div
                  style={{
                    fontSize: "13px",
                    color: "var(--wt-text-secondary)",
                    padding: "12px 0",
                  }}
                >
                  Select a vehicle to customize its localization.
                </div>
              )}
            </div>

            {/* Sync History */}
            <div className="wt-inspector-section" style={{ borderBottom: 0 }}>
              <div
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  color: "#676767",
                  letterSpacing: "1px",
                  marginBottom: "8px",
                }}
              >
                Sync History
              </div>
              {workspace.recent_logs.length === 0 ? (
                <div
                  style={{
                    fontSize: "13px",
                    color: "var(--wt-text-secondary)",
                  }}
                >
                  No sync history yet.
                </div>
              ) : (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                    fontSize: "13px",
                  }}
                >
                  {workspace.recent_logs.slice(0, 8).map((log, i) => (
                    <div
                      key={i}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        paddingBottom: "5px",
                        borderBottom: "1px solid var(--wt-border-color)",
                      }}
                    >
                      <span>
                        {log.from_version
                          ? `v${log.from_version} -> v${log.to_version}`
                          : `Applied v${log.to_version}`}
                      </span>
                      <span style={{ color: "var(--wt-text-secondary)" }}>
                        {log.applied_override_keys} keys
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Bottom Status Bar */}
      <footer className="wt-footer">
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {workspace ? (
            <>
              <span
                style={{
                  color: workspace.game_running
                    ? "var(--wt-accent-play)"
                    : workspace.needs_sync
                    ? "var(--wt-accent-premium)"
                    : workspace.mod_active
                    ? "var(--wt-accent-squad)"
                    : "#969c9d",
                  fontWeight: 500,
                }}
              >
                {workspace.game_running
                  ? "Close War Thunder To Edit"
                  : workspace.needs_sync
                  ? "War Thunder Updated — Re-Apply Mod"
                  : workspace.mod_active
                  ? "Mod Active"
                  : "Original Game"}
              </span>
              <span>|</span>
              <span
                style={{
                  fontFamily: "Consolas, monospace",
                  fontSize: "11px",
                }}
              >
                {wtRoot}
              </span>
            </>
          ) : (
            <span>No game folder loaded</span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {workspace && (
            <>
              <span>lang.vromfs.bin Read-Only</span>
              <span>|</span>
              <span>WT v{workspace.installation.detected_version ?? "?"}</span>
              <span>|</span>
            </>
          )}
          <span style={{ color: "#ffffff", fontWeight: 500 }}>
            WTIDE v{APP_VERSION}
          </span>
        </div>
      </footer>

      {/* Auto-Update Popup */}
      {showUpdatePrompt && pendingUpdate && (
        <div className="wt-modal-backdrop">
          <div className="wt-modal">
            <h3 className="wt-modal-title">WTIDE Mod update available</h3>
            <p className="wt-modal-sub">
              v{APP_VERSION} -&gt; v{pendingUpdate.version}
            </p>
            <div className="wt-modal-box">
              A new version of WTIDE Mod is available on GitHub. Download and
              install automatically now? Your saved profiles and backups remain
              untouched.
            </div>
            <div className="wt-modal-actions">
              <button
                onClick={() => setShowUpdatePrompt(false)}
                disabled={updatingApp}
                className="wt-btn"
              >
                Later
              </button>
              <button
                onClick={() => void handleRunSelfUpdate()}
                disabled={updatingApp}
                className="wt-btn wt-btn--apply"
              >
                {updatingApp ? "Downloading..." : "Update Now"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Apply Confirmation Popup */}
      {showActivateConfirm && workspace && (
        <div className="wt-modal-backdrop">
          <div className="wt-modal">
            <h3 className="wt-modal-title">
              Apply localization mod to War Thunder?
            </h3>
            <p className="wt-modal-sub">
              War Thunder v{workspace.installation.detected_version} • Aircraft
              &amp; Helicopters
            </p>
            <div className="wt-modal-box">
              <div>
                <strong style={{ fontWeight: 500 }}>1. Automatic backup:</strong>{" "}
                a snapshot is saved outside the game folder before writing.
              </div>
              <div>
                <strong style={{ fontWeight: 500 }}>
                  2. Core files untouched:
                </strong>{" "}
                no executables or VROMFS archives are modified.
              </div>
              <div>
                <strong style={{ fontWeight: 500 }}>3. Update-safe:</strong>{" "}
                base files are refreshed from{" "}
                <span style={{ fontFamily: "Consolas, monospace" }}>
                  lang.vromfs.bin
                </span>{" "}
                so new vehicles never show raw keys.
              </div>
            </div>
            <div className="wt-modal-actions">
              <button
                onClick={() => setShowActivateConfirm(false)}
                className="wt-btn"
              >
                Cancel
              </button>
              <button
                onClick={() => void confirmAndApplyMod()}
                className="wt-btn wt-btn--apply"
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
