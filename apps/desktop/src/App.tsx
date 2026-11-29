import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileDiff,
  FolderOpen,
  History,
  Plane,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Upload,
  X,
} from "lucide-react";
import { api } from "./api";
import type {
  AircraftEntry,
  AircraftPreset,
  DiffPreviewItem,
  UnitOverrideEntry,
  WorkspacePayload,
} from "./types";

type ActiveTab = "aircraft" | "preview" | "logs";

const PRESETS: { id: AircraftPreset; label: string; hint: string }[] = [
  { id: "vanilla", label: "Original", hint: "Nomes padrão da Gaijin" },
  {
    id: "full_designation",
    label: "Completo",
    hint: "Nome detalhado em todas as distâncias",
  },
  {
    id: "tactical_short",
    label: "Abreviado",
    hint: "Limpo e rápido para dogfight",
  },
  {
    id: "generic_family",
    label: "Genérico",
    hint: "Agrupado por família (ex.: F-16, MiG-29)",
  },
];

const NATIONS = [
  { id: "all", label: "Todas" },
  { id: "usa", label: "EUA" },
  { id: "germany", label: "Alemanha" },
  { id: "ussr", label: "URSS" },
  { id: "britain", label: "Reino Unido" },
  { id: "japan", label: "Japão" },
  { id: "china", label: "China" },
  { id: "italy", label: "Itália" },
  { id: "france", label: "França" },
  { id: "sweden", label: "Suécia" },
  { id: "israel", label: "Israel" },
];

export default function App() {
  const [wtRoot, setWtRoot] = useState<string>("");
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [tab, setTab] = useState<ActiveTab>("aircraft");
  const [search, setSearch] = useState("");
  const [nation, setNation] = useState("all");
  const [onlyModified, setOnlyModified] = useState(false);

  const [editing, setEditing] = useState<AircraftEntry | null>(null);
  const [simpleMode, setSimpleMode] = useState(true);
  const [draftUnified, setDraftUnified] = useState("");
  const [draftShop, setDraftShop] = useState("");
  const [draft0, setDraft0] = useState("");
  const [draft1, setDraft1] = useState("");
  const [draft2, setDraft2] = useState("");

  const [diffs, setDiffs] = useState<DiffPreviewItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const notify = (kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 5000);
  };

  async function bootDetect() {
    setBusy(true);
    try {
      const det = await api.detectInstallations();
      if (det.installations.length > 0) {
        const firstPath = det.installations[0].path;
        setWtRoot(firstPath);
        const ws = await api.loadWorkspace(firstPath);
        setWorkspace(ws);
      }
    } catch (e) {
      notify("err", `Não foi possível detectar automaticamente: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void bootDetect();
  }, []);

  async function handleSelectFolder() {
    const picked = await api.pickGameFolder();
    if (!picked) return;
    setBusy(true);
    try {
      setWtRoot(picked);
      const ws = await api.loadWorkspace(picked);
      setWorkspace(ws);
      notify("ok", `Instalação carregada (${ws.aircraft.length} aeronaves encontradas).`);
    } catch (e) {
      notify("err", String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handlePresetChange(preset: AircraftPreset) {
    if (!workspace) return;
    const updated = { ...workspace.profile, global_aircraft_preset: preset };
    setWorkspace({ ...workspace, profile: updated, needs_sync: true });
    await api.saveProfile(updated);
  }

  function openEditor(entry: AircraftEntry) {
    if (!workspace) return;
    const ovr = workspace.profile.manual_overrides[entry.unit_id];
    setEditing(entry);
    const unified = ovr?.short_0 ?? entry.vanilla_0;
    const isUnified =
      !ovr ||
      (ovr.shop === ovr.short_0 &&
        ovr.short_0 === ovr.medium_1 &&
        ovr.medium_1 === ovr.reduced_2);
    setSimpleMode(isUnified);
    setDraftUnified(unified);
    setDraftShop(ovr?.shop ?? entry.vanilla_shop);
    setDraft0(ovr?.short_0 ?? entry.vanilla_0);
    setDraft1(ovr?.medium_1 ?? entry.vanilla_1);
    setDraft2(ovr?.reduced_2 ?? entry.vanilla_2);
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
    setWorkspace({ ...workspace, profile: nextProfile, needs_sync: true });
    await api.saveProfile(nextProfile);
    setEditing(null);
    notify("ok", `Personalização salva para ${editing.unit_id}.`);
  }

  async function clearOverride(unitId: string) {
    if (!workspace) return;
    const copy = { ...workspace.profile.manual_overrides };
    delete copy[unitId];
    const nextProfile = { ...workspace.profile, manual_overrides: copy };
    setWorkspace({ ...workspace, profile: nextProfile, needs_sync: true });
    await api.saveProfile(nextProfile);
    setEditing(null);
  }

  async function openPreviewTab() {
    setTab("preview");
    if (!workspace || !wtRoot) return;
    try {
      const items = await api.previewSync(wtRoot, workspace.profile);
      setDiffs(items);
    } catch (e) {
      notify("err", String(e));
    }
  }

  async function handleSync() {
    if (!workspace || !wtRoot) return;
    setBusy(true);
    try {
      const res = await api.applySync(wtRoot, workspace.profile);
      const refreshed = await api.loadWorkspace(wtRoot);
      setWorkspace(refreshed);
      notify(
        "ok",
        `Sincronizado v${res.to_version} (${res.override_keys_written} chaves em ${res.duration_ms} ms).`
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
      notify("ok", "Localização original do War Thunder restaurada com segurança.");
    } catch (e) {
      notify("err", String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleExport() {
    if (!workspace) return;
    const ok = await api.exportPreset(workspace.profile);
    if (ok) notify("ok", "Preset exportado em JSON.");
  }

  async function handleImport() {
    if (!workspace) return;
    try {
      const imported = await api.importPreset();
      if (!imported) return;
      setWorkspace({ ...workspace, profile: imported, needs_sync: true });
      notify("ok", `Preset "${imported.name}" importado com sucesso.`);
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
        a.vanilla_0.toLowerCase().includes(q) ||
        a.vanilla_shop.toLowerCase().includes(q)
      );
    });
  }, [workspace, search, nation, onlyModified]);

  const modifiedCount = workspace
    ? Object.keys(workspace.profile.manual_overrides).length
    : 0;

  return (
    <div className="min-h-screen flex flex-col bg-[#111318] text-[#e3e5eb]">
      {/* Top Bar Material 3 */}
      <header className="border-b border-[#252a34] bg-[#161920] px-6 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-2xl bg-[#1f3354] text-[#a8c7fa] flex items-center justify-center shrink-0">
            <Plane className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold tracking-tight">
              WTIDE
              <span className="ml-2 text-xs font-normal text-[#8d96a6]">
                War Thunder Localization Manager
              </span>
            </h1>
            <p className="text-xs text-[#9aa3b2] truncate">
              {wtRoot ? wtRoot : "Nenhuma instalação selecionada"}
              {workspace?.installation.detected_version &&
                ` • Versão ${workspace.installation.detected_version}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleSelectFolder}
            className="px-3 py-2 rounded-full text-xs font-medium bg-[#232730] hover:bg-[#2c313d] text-[#d5dae3] flex items-center gap-1.5 transition"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Pasta do Jogo
          </button>
          <button
            onClick={handleRestore}
            disabled={!wtRoot || busy}
            className="px-3 py-2 rounded-full text-xs font-medium bg-[#232730] hover:bg-[#342429] hover:text-[#ffb4ab] text-[#c4cad6] flex items-center gap-1.5 transition disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restaurar Original
          </button>
          <button
            onClick={handleSync}
            disabled={!workspace || busy || workspace.game_running}
            className="px-4 py-2 rounded-full text-xs font-semibold bg-[#a8c7fa] hover:bg-[#bed5fb] text-[#062e6f] flex items-center gap-1.5 transition disabled:opacity-40"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} />
            {workspace?.needs_sync ? "Sincronizar Agora" : "Reaplicar"}
          </button>
        </div>
      </header>

      {/* Banner de Status */}
      {workspace && (
        <div className="px-6 py-2.5 bg-[#14171d] border-b border-[#222630] flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            {workspace.game_running ? (
              <span className="inline-flex items-center gap-1.5 text-[#ffb4ab]">
                <AlertTriangle className="w-3.5 h-3.5" />
                War Thunder está aberto — feche o jogo para sincronizar com segurança.
              </span>
            ) : workspace.needs_sync ? (
              <span className="inline-flex items-center gap-1.5 text-[#f6c96c]">
                <AlertTriangle className="w-3.5 h-3.5" />
                Sincronização pendente (nova versão detectada ou edições ainda não aplicadas).
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[#87d99b]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Sincronizado com a versão {workspace.last_synced_version} •{" "}
                {modifiedCount} edições individuais salvas externamente.
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 bg-[#1b1f27] p-1 rounded-full">
            {(
              [
                ["aircraft", "Aeronaves", Plane],
                ["preview", "Pré-visualização", FileDiff],
                ["logs", "Presets & Logs", History],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => (id === "preview" ? void openPreviewTab() : setTab(id))}
                className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 transition ${
                  tab === id
                    ? "bg-[#1f3354] text-[#a8c7fa]"
                    : "text-[#9aa3b2] hover:text-[#e3e5eb]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`mx-6 mt-4 px-4 py-2.5 rounded-2xl text-xs font-medium border ${
            toast.kind === "ok"
              ? "bg-[#16291e] border-[#264d36] text-[#87d99b]"
              : "bg-[#2e181b] border-[#5c282e] text-[#ffb4ab]"
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Conteúdo Principal */}
      <main className="flex-1 p-6 max-w-6xl w-full mx-auto">
        {!workspace ? (
          <div className="mt-16 text-center max-w-md mx-auto bg-[#1a1d24] border border-[#2a2f3a] rounded-3xl p-8">
            <Plane className="w-10 h-10 text-[#a8c7fa] mx-auto mb-3" />
            <h2 className="text-lg font-semibold mb-2">Localizar War Thunder</h2>
            <p className="text-sm text-[#9aa3b2] mb-6">
              Selecione a pasta principal do War Thunder (onde está o{" "}
              <code className="text-[#d5dae3]">lang.vromfs.bin</code>). Nenhum arquivo
              original do jogo será modificado.
            </p>
            <button
              onClick={handleSelectFolder}
              className="px-5 py-2.5 rounded-full bg-[#a8c7fa] text-[#062e6f] text-sm font-semibold hover:bg-[#bed5fb] transition"
            >
              Selecionar Pasta do Jogo
            </button>
          </div>
        ) : tab === "aircraft" ? (
          <div className="space-y-5">
            {/* Presets Rápidos */}
            <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {PRESETS.map((p) => {
                const active = workspace.profile.global_aircraft_preset === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => void handlePresetChange(p.id)}
                    className={`text-left p-3.5 rounded-2xl border transition ${
                      active
                        ? "bg-[#1f3354] border-[#a8c7fa]/60 text-[#e3e5eb]"
                        : "bg-[#1a1d24] border-[#282d38] hover:border-[#3b4252] text-[#c4cad6]"
                    }`}
                  >
                    <div className="text-sm font-semibold">{p.label}</div>
                    <div className="text-xs text-[#9aa3b2] mt-0.5">{p.hint}</div>
                  </button>
                );
              })}
            </section>

            {/* Barra de Busca e Filtros */}
            <section className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 text-[#8d96a6] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar aeronave por nome ou ID (ex.: F-16C, A-10, MiG-29, Gripen)..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-full bg-[#1a1d24] border border-[#2c323f] text-sm focus:outline-none focus:border-[#a8c7fa]"
                />
              </div>

              <select
                value={nation}
                onChange={(e) => setNation(e.target.value)}
                className="px-4 py-2.5 rounded-full bg-[#1a1d24] border border-[#2c323f] text-xs font-medium text-[#e3e5eb] focus:outline-none focus:border-[#a8c7fa]"
              >
                {NATIONS.map((n) => (
                  <option key={n.id} value={n.id}>
                    Nação: {n.label}
                  </option>
                ))}
              </select>

              <button
                onClick={() => setOnlyModified((v) => !v)}
                className={`px-4 py-2.5 rounded-full text-xs font-medium border flex items-center gap-1.5 transition ${
                  onlyModified
                    ? "bg-[#1f3354] border-[#a8c7fa]/60 text-[#a8c7fa]"
                    : "bg-[#1a1d24] border-[#2c323f] text-[#c4cad6]"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Modificados ({modifiedCount})
              </button>
            </section>

            {/* Lista de Aeronaves */}
            <section className="bg-[#1a1d24] border border-[#282d38] rounded-3xl overflow-hidden">
              <div className="px-5 py-3 border-b border-[#252a34] flex justify-between text-xs text-[#9aa3b2]">
                <span>Exibindo {Math.min(filteredAircraft.length, 200)} de {filteredAircraft.length} aeronaves</span>
                <span>Clique em qualquer aeronave para personalizar</span>
              </div>
              <div className="divide-y divide-[#232833] max-h-[460px] overflow-y-auto">
                {filteredAircraft.slice(0, 200).map((a) => {
                  const ovr = workspace.profile.manual_overrides[a.unit_id];
                  return (
                    <button
                      key={a.unit_id}
                      onClick={() => openEditor(a)}
                      className="w-full px-5 py-3 text-left hover:bg-[#222732] transition flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-[#e3e5eb] truncate">
                            {ovr?.short_0 ?? a.vanilla_0}
                          </span>
                          {ovr && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#1f3354] text-[#a8c7fa]">
                              Personalizado
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#8d96a6] mt-0.5 truncate">
                          ID: <code>{a.unit_id}</code> • Hangar: {ovr?.shop ?? a.vanilla_shop} • HUD Médio: {ovr?.medium_1 ?? a.vanilla_1}
                        </div>
                      </div>
                      <span className="text-[11px] uppercase tracking-wider text-[#7e8798] shrink-0">
                        {a.nation}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        ) : tab === "preview" ? (
          <section className="bg-[#1a1d24] border border-[#282d38] rounded-3xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#252a34] flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Pré-visualização de Alterações (Antes → Depois)</h2>
                <p className="text-xs text-[#9aa3b2]">
                  {diffs.length} chaves serão gravadas em <code>lang/zz_wtlm_overrides.csv</code>.
                </p>
              </div>
            </div>
            <div className="divide-y divide-[#232833] max-h-[520px] overflow-y-auto text-xs">
              {diffs.slice(0, 300).map((d) => (
                <div key={`${d.unit_id}${d.suffix}`} className="px-5 py-2.5 grid grid-cols-3 gap-4">
                  <code className="text-[#9aa3b2] truncate">
                    {d.unit_id}
                    {d.suffix}
                  </code>
                  <span className="text-[#ffb4ab] line-through truncate">{d.before}</span>
                  <span className="text-[#87d99b] font-medium truncate">{d.after}</span>
                </div>
              ))}
              {diffs.length === 0 && (
                <div className="p-8 text-center text-[#9aa3b2]">
                  Nenhuma diferença frente aos nomes originais da Gaijin.
                </div>
              )}
            </div>
          </section>
        ) : (
          <div className="space-y-4">
            <section className="bg-[#1a1d24] border border-[#282d38] rounded-3xl p-5 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Compartilhar ou Fazer Backup do Preset (JSON)</h2>
                <p className="text-xs text-[#9aa3b2] mt-0.5">
                  Suas edições ficam salvas fora da pasta do War Thunder e podem ser exportadas a qualquer momento.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handleImport}
                  className="px-4 py-2 rounded-full text-xs font-medium bg-[#232730] hover:bg-[#2d3340] flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importar JSON
                </button>
                <button
                  onClick={handleExport}
                  className="px-4 py-2 rounded-full text-xs font-medium bg-[#1f3354] text-[#a8c7fa] hover:bg-[#274069] flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exportar JSON
                </button>
              </div>
            </section>

            <section className="bg-[#1a1d24] border border-[#282d38] rounded-3xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#252a34] text-sm font-semibold">
                Histórico de Sincronizações
              </div>
              <div className="divide-y divide-[#232833] text-xs">
                {workspace.recent_logs.map((log, i) => (
                  <div key={i} className="px-5 py-3 flex items-center justify-between">
                    <div>
                      <span className="font-medium text-[#e3e5eb]">
                        {log.from_version ? `${log.from_version} → ${log.to_version}` : `v${log.to_version}`}
                      </span>
                      <span className="text-[#9aa3b2] ml-2">
                        • {log.applied_override_keys} chaves • {log.duration_ms} ms
                      </span>
                    </div>
                    <span className="text-[#87d99b]">{log.status}</span>
                  </div>
                ))}
                {workspace.recent_logs.length === 0 && (
                  <div className="p-6 text-center text-[#9aa3b2]">
                    Nenhuma sincronização registrada ainda.
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Modal Minimalista de Edição */}
      {editing && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-[#1a1d24] border border-[#2f3645] rounded-3xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-semibold">{editing.vanilla_0}</h3>
                <p className="text-xs text-[#9aa3b2]">
                  ID estável: <code>{editing.unit_id}</code>
                </p>
              </div>
              <button
                onClick={() => setEditing(null)}
                className="p-1.5 rounded-full hover:bg-[#272c38] text-[#9aa3b2]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-2 bg-[#13161c] p-1 rounded-full text-xs">
              <button
                onClick={() => setSimpleMode(true)}
                className={`flex-1 py-1.5 rounded-full font-medium transition ${
                  simpleMode ? "bg-[#1f3354] text-[#a8c7fa]" : "text-[#9aa3b2]"
                }`}
              >
                Modo Simples (1 nome)
              </button>
              <button
                onClick={() => setSimpleMode(false)}
                className={`flex-1 py-1.5 rounded-full font-medium transition ${
                  !simpleMode ? "bg-[#1f3354] text-[#a8c7fa]" : "text-[#9aa3b2]"
                }`}
              >
                Avançado (_shop / _0 / _1 / _2)
              </button>
            </div>

            {simpleMode ? (
              <div>
                <label className="block text-xs text-[#9aa3b2] mb-1.5">
                  Nome exibido no Hangar e em Batalha
                </label>
                <input
                  value={draftUnified}
                  onChange={(e) => setDraftUnified(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-2xl bg-[#111318] border border-[#323846] text-sm focus:outline-none focus:border-[#a8c7fa]"
                />
              </div>
            ) : (
              <div className="space-y-3">
                {[
                  ["Hangar / Tech Tree (_shop)", draftShop, setDraftShop],
                  ["Curta Distância / Statcard (_0)", draft0, setDraft0],
                  ["Média Distância / HUD (_1)", draft1, setDraft1],
                  ["Marcador Reduzido (_2)", draft2, setDraft2],
                ].map(([label, val, setter]) => (
                  <div key={label as string}>
                    <label className="block text-xs text-[#9aa3b2] mb-1">
                      {label as string}
                    </label>
                    <input
                      value={val as string}
                      onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-2xl bg-[#111318] border border-[#323846] text-sm focus:outline-none focus:border-[#a8c7fa]"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              {workspace?.profile.manual_overrides[editing.unit_id] ? (
                <button
                  onClick={() => void clearOverride(editing.unit_id)}
                  className="text-xs text-[#ffb4ab] hover:underline"
                >
                  Remover personalização
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 rounded-full text-xs bg-[#232730] hover:bg-[#2c313d]"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => void saveEditor()}
                  className="px-4 py-2 rounded-full text-xs font-semibold bg-[#a8c7fa] text-[#062e6f] hover:bg-[#bed5fb]"
                >
                  Salvar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
