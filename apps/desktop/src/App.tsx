import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderOpen,
  Lock,
  Plane,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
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
  WorkspacePayload,
} from "./types";

type ActiveTab = "aircraft" | "protection";

const PRESETS: { id: AircraftPreset; label: string; desc: string }[] = [
  {
    id: "full_designation",
    label: "Nomes Completos",
    desc: "Exibe a designação completa e detalhada em batalha e no hangar",
  },
  {
    id: "tactical_short",
    label: "Tático Abreviado",
    desc: "Nomes limpos e curtos para leitura rápida em dogfight",
  },
  {
    id: "generic_family",
    label: "Família Genérica",
    desc: "Agrupa variantes pelo modelo base (ex.: F-16, MiG-29)",
  },
  {
    id: "vanilla",
    label: "Padrão do Jogo",
    desc: "Mantém os nomes originais definidos pela Gaijin",
  },
];

const NATIONS = [
  { id: "all", label: "Todas as Nações" },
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

function computePreviewName(
  a: AircraftEntry,
  preset: AircraftPreset,
  override?: UnitOverrideEntry
): string {
  if (override?.medium_1) return override.medium_1;
  if (override?.short_0) return override.short_0;
  switch (preset) {
    case "full_designation":
      return a.clean_name_0;
    case "tactical_short":
      return a.clean_name_0
        .replace(/Block /g, "Blk.")
        .replace(/Fighting Falcon/g, "")
        .replace(/Eagle/g, "")
        .replace(/Flanker/g, "")
        .replace(/Fulcrum/g, "")
        .replace(/\s+/g, " ")
        .trim();
    case "generic_family": {
      const head = a.clean_name_1.split(" ")[0] ?? a.clean_name_1;
      return head.length >= 3 ? head : a.clean_name_1;
    }
    case "vanilla":
    default:
      return a.clean_name_1;
  }
}

export default function App() {
  const [wtRoot, setWtRoot] = useState<string>("");
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [tab, setTab] = useState<ActiveTab>("aircraft");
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

  const [busy, setBusy] = useState(false);
  const [loadingBoot, setLoadingBoot] = useState(true);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null
  );

  const notify = (kind: "ok" | "err", text: string) => {
    setBanner({ kind, text });
    window.setTimeout(() => setBanner(null), 5500);
  };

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
      notify("err", `Não foi possível ler o War Thunder: ${String(e)}`);
    } finally {
      setLoadingBoot(false);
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
      notify("ok", `${ws.aircraft.length} aeronaves carregadas com segurança.`);
    } catch (e) {
      notify("err", String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handlePresetChange(preset: AircraftPreset) {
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
    notify("ok", `Alteração salva para ${editing.clean_name_0}. Clique em "Aplicar no Jogo" quando terminar.`);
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
        `Mod ativado no War Thunder v${res.to_version} (${res.override_keys_written} nomes aplicados em ${res.duration_ms} ms). Pode abrir o jogo!`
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
      notify("ok", "Mod desativado. O War Thunder voltou 100% aos arquivos originais.");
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
      setWorkspace({ ...workspace, profile: imported });
      notify("ok", `Preset "${imported.name}" carregado. Clique em "Ativar Mod no Jogo" para aplicar.`);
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

  return (
    <div className="min-h-screen flex flex-col bg-[#0a0b0e] text-[#f5f5f7]">
      {/* Liquid Glass Top Toolbar */}
      <header className="sticky top-0 z-30 backdrop-blur-2xl bg-[#12141a]/80 border-b border-white/[0.06] px-6 py-3.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-[#0a84ff]/15 text-[#0a84ff] flex items-center justify-center shrink-0">
            <Plane className="w-[18px] h-[18px]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h1 className="text-[15px] font-semibold tracking-tight text-white">
                WTIDE
              </h1>
              {workspace && (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                    workspace.mod_active
                      ? "bg-[#30d158]/15 text-[#30d158]"
                      : "bg-white/[0.07] text-[#a1a1aa]"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      workspace.mod_active ? "bg-[#30d158]" : "bg-[#71717a]"
                    }`}
                  />
                  {workspace.mod_active
                    ? `Mod Ativo (v${workspace.installation.detected_version ?? "?"})`
                    : `Jogo Original (v${workspace.installation.detected_version ?? "?"})`}
                </span>
              )}
            </div>
            <p className="text-[12px] text-[#8e8e93] truncate mt-0.5">
              {wtRoot || "Localizando pasta do War Thunder..."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleSelectFolder}
            className="px-3.5 py-2 rounded-xl text-[12px] font-medium bg-white/[0.06] hover:bg-white/[0.1] text-[#e5e5ea] flex items-center gap-1.5 transition"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#a1a1aa]" />
            Pasta
          </button>

          {workspace?.mod_active && (
            <button
              onClick={handleRestore}
              disabled={busy || workspace.game_running}
              className="px-3.5 py-2 rounded-xl text-[12px] font-medium bg-white/[0.06] hover:bg-[#ff453a]/15 hover:text-[#ff453a] text-[#d1d1d6] flex items-center gap-1.5 transition disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Voltar ao Original
            </button>
          )}

          <button
            onClick={() => setShowActivateConfirm(true)}
            disabled={!workspace || busy || workspace.game_running}
            className="px-4 py-2 rounded-xl text-[12px] font-semibold bg-[#0a84ff] hover:bg-[#2994ff] text-white flex items-center gap-1.5 shadow-sm shadow-[#0a84ff]/25 transition disabled:opacity-40"
          >
            {busy ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {workspace?.mod_active ? "Aplicar Alterações" : "Ativar Mod no Jogo"}
          </button>
        </div>
      </header>

      {/* Navegação Segmentada Apple Style */}
      {workspace && (
        <div className="px-6 py-3 flex flex-wrap items-center justify-between gap-3 max-w-6xl w-full mx-auto">
          <div className="inline-flex p-1 rounded-xl bg-white/[0.05]">
            <button
              onClick={() => setTab("aircraft")}
              className={`px-4 py-1.5 rounded-lg text-[12px] font-medium transition ${
                tab === "aircraft"
                  ? "bg-white/[0.12] text-white shadow-xs"
                  : "text-[#8e8e93] hover:text-white"
              }`}
            >
              Aeronaves ({workspace.aircraft.length})
            </button>
            <button
              onClick={() => setTab("protection")}
              className={`px-4 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 transition ${
                tab === "protection"
                  ? "bg-white/[0.12] text-white shadow-xs"
                  : "text-[#8e8e93] hover:text-white"
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#30d158]" />
              Proteção & Backups ({workspace.backup_count})
            </button>
          </div>

          {workspace.game_running ? (
            <div className="text-[12px] text-[#ff453a] flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5" />
              War Thunder aberto — feche o jogo antes de ativar ou restaurar.
            </div>
          ) : workspace.needs_sync ? (
            <div className="text-[12px] text-[#ffd60a] flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5" />
              Nova versão do War Thunder detectada! Clique em &ldquo;Aplicar Alterações&rdquo; para atualizar os nomes.
            </div>
          ) : (
            <div className="text-[12px] text-[#8e8e93] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#30d158]" />
              Arquivos originais da Steam intactos (leitura segura)
            </div>
          )}
        </div>
      )}

      {/* Feedback Banner */}
      {banner && (
        <div className="px-6 max-w-6xl w-full mx-auto mb-2">
          <div
            className={`px-4 py-2.5 rounded-2xl text-[13px] font-medium flex items-center gap-2 ${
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

      {/* Conteúdo Principal */}
      <main className="flex-1 px-6 pb-8 max-w-6xl w-full mx-auto">
        {loadingBoot ? (
          <div className="mt-24 text-center text-[13px] text-[#8e8e93]">
            Lendo catálogo oficial do War Thunder...
          </div>
        ) : !workspace ? (
          <div className="mt-16 max-w-md mx-auto bg-[#13151b] rounded-3xl p-8 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#0a84ff]/15 text-[#0a84ff] flex items-center justify-center mx-auto mb-4">
              <FolderOpen className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">
              Selecione a pasta do War Thunder
            </h2>
            <p className="text-[13px] text-[#8e8e93] leading-relaxed mb-6">
              Aponte para a pasta principal do jogo (onde fica o arquivo{" "}
              <span className="text-[#e5e5ea] font-medium">lang.vromfs.bin</span>). O WTIDE nunca altera seus arquivos originais da Steam.
            </p>
            <button
              onClick={handleSelectFolder}
              className="px-5 py-2.5 rounded-xl bg-[#0a84ff] hover:bg-[#2994ff] text-white text-[13px] font-semibold transition"
            >
              Escolher Pasta do Jogo
            </button>
          </div>
        ) : tab === "aircraft" ? (
          <div className="space-y-4">
            {/* Seletor de Estilo de Nomes (Atualiza a lista em tempo real) */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              {PRESETS.map((p) => {
                const active = workspace.profile.global_aircraft_preset === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => void handlePresetChange(p.id)}
                    className={`text-left p-4 rounded-2xl transition ${
                      active
                        ? "bg-[#0a84ff]/18 ring-1 ring-[#0a84ff]/50"
                        : "bg-[#13151b] hover:bg-[#191c24]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold text-white">
                        {p.label}
                      </span>
                      {active && (
                        <CheckCircle2 className="w-4 h-4 text-[#0a84ff]" />
                      )}
                    </div>
                    <p className="text-[12px] text-[#8e8e93] mt-1 leading-snug">
                      {p.desc}
                    </p>
                  </button>
                );
              })}
            </section>

            {/* Busca e Filtros */}
            <section className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 text-[#636366] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar aeronave (ex.: B-17, F-16C, Gripen, Su-27)..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#13151b] text-[13px] text-white placeholder-[#636366] focus:outline-none focus:ring-2 focus:ring-[#0a84ff]/60"
                />
              </div>

              <select
                value={nation}
                onChange={(e) => setNation(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl bg-[#13151b] text-[12px] font-medium text-[#e5e5ea] focus:outline-none focus:ring-2 focus:ring-[#0a84ff]/60"
              >
                {NATIONS.map((n) => (
                  <option key={n.id} value={n.id} className="bg-[#13151b]">
                    {n.label}
                  </option>
                ))}
              </select>

              <button
                onClick={() => setOnlyModified((v) => !v)}
                className={`px-3.5 py-2.5 rounded-xl text-[12px] font-medium transition ${
                  onlyModified
                    ? "bg-[#0a84ff]/20 text-[#0a84ff]"
                    : "bg-[#13151b] text-[#a1a1aa] hover:text-white"
                }`}
              >
                Personalizados ({modifiedCount})
              </button>
            </section>

            {/* Tabela Limpa de Aeronaves (Foto Real + Bandeira Real + Comparação) */}
            <section className="bg-[#13151b] rounded-2xl overflow-hidden">
              <div className="px-5 py-2.5 bg-white/[0.02] grid grid-cols-12 gap-3 text-[11px] font-medium uppercase tracking-wider text-[#8e8e93]">
                <div className="col-span-5">Aeronave</div>
                <div className="col-span-3">Padrão do Jogo (Batalha)</div>
                <div className="col-span-3">Com o Mod WTIDE</div>
                <div className="col-span-1 text-right">Editar</div>
              </div>

              <div className="divide-y divide-white/[0.04] max-h-[470px] overflow-y-auto">
                {filteredAircraft.slice(0, 200).map((a) => {
                  const ovr = workspace.profile.manual_overrides[a.unit_id];
                  const modName = computePreviewName(
                    a,
                    workspace.profile.global_aircraft_preset,
                    ovr
                  );
                  const changed = modName !== a.clean_name_1;

                  return (
                    <div
                      key={a.unit_id}
                      onClick={() => openEditor(a)}
                      className="px-5 py-2.5 grid grid-cols-12 gap-3 items-center hover:bg-white/[0.03] cursor-pointer transition"
                    >
                      <div className="col-span-5 flex items-center gap-3 min-w-0">
                        <AircraftThumb unitId={a.unit_id} name={a.clean_name_0} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <NationFlag nation={a.nation} className="w-5 h-3.5" />
                            <span className="text-[13px] font-medium text-white truncate">
                              {a.clean_name_0}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#636366] truncate mt-0.5">
                            {a.unit_id}
                          </div>
                        </div>
                      </div>

                      <div className="col-span-3 text-[13px] text-[#8e8e93] truncate">
                        {a.clean_name_1}
                      </div>

                      <div className="col-span-3 flex items-center gap-2 min-w-0">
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
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-[#0a84ff]/20 text-[#0a84ff] shrink-0">
                            Editado
                          </span>
                        )}
                      </div>

                      <div className="col-span-1 text-right">
                        <span className="text-[12px] text-[#0a84ff] font-medium">
                          Editar
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="px-5 py-2.5 bg-white/[0.02] text-[11px] text-[#636366] flex justify-between">
                <span>
                  Mostrando {Math.min(filteredAircraft.length, 200)} de{" "}
                  {filteredAircraft.length} aeronaves
                </span>
                <span>Use a busca para encontrar qualquer modelo instantaneamente</span>
              </div>
            </section>
          </div>
        ) : (
          /* Aba Proteção, Prova de Integridade & Presets JSON */
          <div className="space-y-4">
            <section className="grid md:grid-cols-3 gap-3">
              <div className="bg-[#13151b] rounded-2xl p-5">
                <div className="text-[11px] uppercase tracking-wider text-[#8e8e93]">
                  Arquivo Original da Steam
                </div>
                <div className="text-[14px] font-semibold text-white mt-1">
                  lang.vromfs.bin (Intocado)
                </div>
                <p className="text-[12px] text-[#8e8e93] mt-1.5 leading-relaxed">
                  O WTIDE lê apenas em modo leitura. Quando a Steam atualizar o War Thunder, esse arquivo é atualizado normalmente.
                </p>
                <div className="mt-3 text-[11px] font-mono text-[#30d158]">
                  BLAKE3: {workspace.vromfs_hash_short}...
                </div>
              </div>

              <div className="bg-[#13151b] rounded-2xl p-5">
                <div className="text-[11px] uppercase tracking-wider text-[#8e8e93]">
                  Camada Separada de Mod
                </div>
                <div className="text-[14px] font-semibold text-white mt-1">
                  lang/zz_wtlm_overrides.csv
                </div>
                <p className="text-[12px] text-[#8e8e93] mt-1.5 leading-relaxed">
                  Seus nomes ficam em um arquivo separado lido por último. Se o jogo atualizar, o WTIDE pega os novos aviões e reaplica os seus.
                </p>
                <div className="mt-3 text-[11px] text-[#a1a1aa]">
                  Status: {workspace.mod_active ? "Ativo no jogo" : "Desativado"}
                </div>
              </div>

              <div className="bg-[#13151b] rounded-2xl p-5">
                <div className="text-[11px] uppercase tracking-wider text-[#8e8e93]">
                  Cofre Externo & Backups
                </div>
                <div className="text-[14px] font-semibold text-white mt-1">
                  {workspace.backup_count} backups salvos fora do jogo
                </div>
                <p className="text-[12px] text-[#8e8e93] mt-1.5 leading-relaxed">
                  Mesmo que você apague a pasta do jogo, suas edições continuam seguras em:
                </p>
                <div className="mt-2 text-[11px] font-mono text-[#a1a1aa] truncate">
                  {workspace.vault_path}
                </div>
              </div>
            </section>

            <section className="bg-[#13151b] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-[14px] font-semibold text-white">
                  Compartilhar ou Salvar Preset (JSON)
                </h2>
                <p className="text-[12px] text-[#8e8e93] mt-0.5">
                  Exporte suas personalizações em um arquivo leve para usar em outro PC ou enviar para amigos.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handleImport}
                  className="px-4 py-2 rounded-xl text-[12px] font-medium bg-white/[0.06] hover:bg-white/[0.1] flex items-center gap-1.5 transition"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importar JSON
                </button>
                <button
                  onClick={handleExport}
                  className="px-4 py-2 rounded-xl text-[12px] font-medium bg-[#0a84ff]/20 text-[#0a84ff] hover:bg-[#0a84ff]/30 flex items-center gap-1.5 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exportar JSON
                </button>
              </div>
            </section>

            <section className="bg-[#13151b] rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 bg-white/[0.02] text-[13px] font-semibold text-white">
                Histórico de Sincronizações
              </div>
              <div className="divide-y divide-white/[0.04] text-[12px]">
                {workspace.recent_logs.map((log, i) => (
                  <div key={i} className="px-5 py-3 flex items-center justify-between">
                    <div>
                      <span className="font-medium text-white">
                        {log.from_version
                          ? `${log.from_version} → ${log.to_version}`
                          : `Versão ${log.to_version}`}
                      </span>
                      <span className="text-[#8e8e93] ml-2">
                        • {log.applied_override_keys} nomes aplicados • {log.duration_ms} ms
                      </span>
                    </div>
                    <span className="text-[#30d158] font-medium">Concluído</span>
                  </div>
                ))}
                {workspace.recent_logs.length === 0 && (
                  <div className="p-6 text-center text-[#8e8e93]">
                    Nenhuma ativação feita ainda. Clique em &ldquo;Ativar Mod no Jogo&rdquo; quando estiver pronto.
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Modal de Confirmação Transparente ("Você deseja ativar o mod?") */}
      {showActivateConfirm && workspace && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#16181f] rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#0a84ff]/15 text-[#0a84ff] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-[16px] font-semibold text-white">
                  Você deseja ativar o mod no jogo?
                </h3>
                <p className="text-[12px] text-[#8e8e93]">
                  War Thunder v{workspace.installation.detected_version} • Modo{" "}
                  {PRESETS.find((p) => p.id === workspace.profile.global_aircraft_preset)?.label}
                </p>
              </div>
            </div>

            <div className="bg-white/[0.04] rounded-2xl p-4 space-y-2.5 text-[12px] text-[#d1d1d6] leading-relaxed">
              <p>
                <strong className="text-white">1. Backup automático antes de aplicar:</strong>{" "}
                salvamos uma cópia segura da sua configuração atual fora da pasta do jogo.
              </p>
              <p>
                <strong className="text-white">2. Arquivos da Steam intactos:</strong>{" "}
                não alteramos nenhum executável ou arquivo original (<code className="text-[#a1a1aa]">lang.vromfs.bin</code>).
              </p>
              <p>
                <strong className="text-white">3. Atualizações garantidas:</strong>{" "}
                o mod usa apenas um arquivo de texto separado (<code className="text-[#a1a1aa]">zz_wtlm_overrides.csv</code>). Quando o War Thunder atualizar, basta abrir o WTIDE e clicar em aplicar.
              </p>
            </div>

            <div className="flex justify-end gap-2.5 pt-1">
              <button
                onClick={() => setShowActivateConfirm(false)}
                className="px-4 py-2 rounded-xl text-[13px] font-medium bg-white/[0.07] hover:bg-white/[0.12] text-white transition"
              >
                Cancelar
              </button>
              <button
                onClick={() => void confirmAndApplyMod()}
                className="px-4 py-2 rounded-xl text-[13px] font-semibold bg-[#0a84ff] hover:bg-[#2994ff] text-white transition"
              >
                Confirmar e Ativar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Edição Individual */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#16181f] rounded-3xl w-full max-w-lg p-6 shadow-2xl space-y-4">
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
                    ID técnico: {editing.unit_id}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setEditing(null)}
                className="p-1.5 rounded-full hover:bg-white/[0.08] text-[#8e8e93]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-1 bg-white/[0.05] p-1 rounded-xl text-[12px]">
              <button
                onClick={() => setSimpleMode(true)}
                className={`flex-1 py-1.5 rounded-lg font-medium transition ${
                  simpleMode ? "bg-white/[0.12] text-white" : "text-[#8e8e93]"
                }`}
              >
                Modo Simples (1 nome)
              </button>
              <button
                onClick={() => setSimpleMode(false)}
                className={`flex-1 py-1.5 rounded-lg font-medium transition ${
                  !simpleMode ? "bg-white/[0.12] text-white" : "text-[#8e8e93]"
                }`}
              >
                Avançado por Distância
              </button>
            </div>

            {simpleMode ? (
              <div>
                <label className="block text-[12px] text-[#8e8e93] mb-1.5">
                  Nome exibido no Hangar e em Batalha
                </label>
                <input
                  value={draftUnified}
                  onChange={(e) => setDraftUnified(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-[#0a0b0e] text-[13px] text-white focus:outline-none focus:ring-2 focus:ring-[#0a84ff]/60"
                />
              </div>
            ) : (
              <div className="space-y-2.5">
                {[
                  ["Hangar / Árvore Tecnológica (_shop)", draftShop, setDraftShop],
                  ["Curta Distância / Statcard (_0)", draft0, setDraft0],
                  ["Média Distância / HUD (_1)", draft1, setDraft1],
                  ["Marcador Reduzido (_2)", draft2, setDraft2],
                ].map(([label, val, setter]) => (
                  <div key={label as string}>
                    <label className="block text-[11px] text-[#8e8e93] mb-1">
                      {label as string}
                    </label>
                    <input
                      value={val as string}
                      onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-[#0a0b0e] text-[13px] text-white focus:outline-none focus:ring-2 focus:ring-[#0a84ff]/60"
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
                  Restaurar padrão desta aeronave
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 rounded-xl text-[12px] bg-white/[0.07] hover:bg-white/[0.12] text-white"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => void saveEditor()}
                  className="px-4 py-2 rounded-xl text-[12px] font-semibold bg-[#0a84ff] hover:bg-[#2994ff] text-white"
                >
                  Salvar Alteração
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
