# 03 — Arquitetura Recomendada, AutoSync Engine e Segurança

> **Projeto:** War Thunder Localization Manager (WTLM)  
> **Fases:** 3 (Arquitetura em 3 Camadas), 4 (AutoSync Engine) e 5 (Segurança e Compatibilidade)  
> **Links:** [01-pesquisa-tecnica](01-pesquisa-tecnica.md) | [02-analise-comparativa](02-analise-comparativa.md) | [Plano Geral](../plan.md)

---

## 1. Análise de Viabilidade da Sincronização Automática

A sincronização **100% automática** (zero cliques após configurar uma vez) é **tecnicamente viável**, desde que resolva dois gargalos que impediram projetos anteriores:

1. **Obtenção autônoma da Camada Vanilla:** Em vez de exigir que o usuário limpe `lang/` e inicie o `aces.exe` até o hangar, o motor obtém os CSVs originais da nova versão diretamente de `<WT_ROOT>/lang.vromfs.bin` (em modo *read-only* local, < 300 ms, offline) ou via *fallback* remoto (`War-Thunder-Datamine`), mantendo o método assistido pelo jogo como terceira opção de segurança.
2. **Combinação Base Atualizada + Override Isolado:** Como comprovado na [01-pesquisa-tecnica](01-pesquisa-tecnica.md), apenas ter um arquivo de override não basta se `units.csv` em `lang/` ficar congelado na versão velha. Portanto, a cada atualização detectada, o sistema:
   - Atualiza todos os CSVs base em `<WT_ROOT>/lang/` para a versão exata instalada;
   - Gera o arquivo separado `<WT_ROOT>/lang/zz_wtlm_overrides.csv` contendo **apenas** as entradas personalizadas pelo usuário;
   - Anexa `file:t="%lang/zz_wtlm_overrides.csv"` ao final do bloco `locTable{}` em `<WT_ROOT>/lang/localization.blk`.

### Por que essa Arquitetura Híbrida (Vanilla Refresh + Separate Override CSV) é Superior?
- **Preserva todos os arquivos originais intactos** dentro de `lang/` (fácil auditoria e diagnóstico).
- **Compatível com mods de terceiros:** Se o jogador usar um mod externo de mensagens de abate (ex.: `custom_kills.csv`), basta posicioná-lo antes ou depois na `locTable{}` sem colisão destrutiva no `units.csv`.
- **Fallback para Merge Incremental Direto:** Caso algum patch futuro da Gaijin altere o comportamento de `locTable{}`, o `MergeEngine` também é capaz de injetar as chaves diretamente numa cópia gerada de `units.csv` sem mudar uma única linha da `User Preferences Layer`.

---

## 2. Arquitetura em Três Camadas Independentes

```mermaid
flowchart TD
    subgraph WT["Instalação do War Thunder (<WT_ROOT>)"]
        VROM["lang.vromfs.bin + warthunder.yup\n(Gerenciados pela Steam / Gaijin)"]
        CFG["config.blk\n(debug { testLocalization:b=yes })"]
        LANG_BASE["lang/*.csv\n(Base Vanilla Sincronizada)"]
        LANG_OVR["lang/zz_wtlm_overrides.csv\n(Apenas Deltas Gerados)"]
        LOC_BLK["lang/localization.blk\n(locTable com override no rodapé)"]
    end

    subgraph APP["Diretório Externo do App (%APPDATA%/WTLM)"]
        subgraph L1["1. Vanilla Layer (Cache Imutável por Versão)"]
            VCACHE["vanilla_cache/<version_hash>/\nunits.csv, localization.blk, metadata.db"]
        end

        subgraph L2["2. User Preferences Layer (Fonte da Verdade)"]
            SQLITE[("user_vault.sqlite\nOverrides por ID estável, Presets,\nRegras, Histórico, Configs")]
            EXPORTS["presets/*.json\n(Importação / Exportação Portátil)"]
        end

        subgraph L3["3. Generated Layer (Staging Descartável)"]
            STAGE["staging/<tx_id>/\nzz_wtlm_overrides.csv + localization.blk\n+ Relatório de Validação"]
            BACKUP["backups/<timestamp>_<version>/\nSnapshot pré-sincronização"]
        end
    end

    VROM -->|"Read-Only Extract / Datamine"| VCACHE
    VCACHE --> STAGE
    SQLITE --> STAGE
    EXPORTS <--> SQLITE
    STAGE -->|"Swap Atômico após Validação"| LANG_BASE
    STAGE -->|"Swap Atômico"| LANG_OVR
    STAGE -->|"Swap Atômico"| LOC_BLK
    LANG_BASE -.->|"Snapshot antes de gravar"| BACKUP
```

### Detalhamento das Camadas
1. **Vanilla Layer (`%APPDATA%/WTLM/vanilla_cache/`):**
   - Armazena o snapshot limpo da versão atual (e imediatamente anterior, para *diff* do que mudou no patch: novas aeronaves adicionadas, textos oficiais renomeados ou IDs removidos).
   - Indexa metadados das unidades (`unit_id`, classe `aircraft/ground/heli/ship`, nação, era, valores originais de `_shop`, `_0`, `_1`, `_2`).
2. **User Preferences Layer (`%APPDATA%/WTLM/user_vault.sqlite`):**
   - **Jamais reside dentro da pasta do War Thunder** (imune a desinstalações, verificações de integridade da Steam ou limpeza de `lang/`).
   - Referencia exclusivamente **identificadores estáveis (`unit_id` + sufixo + código de idioma)** — nunca números de linha ou índices de coluna.
   - Distingue **Regras Globais/Presets** (ex.: *"Aplicar preset Abreviado a todos os Caças, incluindo aeronaves futuras!"*) de **Edições Individuais Manuais** (ex.: *"Renomear `f_16c_block_50_1` para `F-16C Blk.50`"*), onde edições individuais têm precedência sobre regras globais.
3. **Generated Layer (`%APPDATA%/WTLM/staging/` → `<WT_ROOT>/lang/`):**
   - Totalmente descartável e determinística: `f(Vanilla_vX, UserPreferences) = Generated_vX`.
   - Construída integralmente em diretório temporário (`staging/<tx_id>`), validada pelo `IntegrityValidator`, e só então promovida para `<WT_ROOT>/lang/`.

---

## 3. Fluxograma Operacional do AutoSync Engine

```mermaid
flowchart TD
    START(["Início: App Aberto / Watcher em Background / CLI"]) --> DET_INST["1. Game Installation Detector\nLocaliza <WT_ROOT> (Steam / Gaijin)"]
    DET_INST --> DET_VER["2. Game Version Detector\nLê versão + hash BLAKE3 de lang.vromfs.bin"]
    DET_VER --> CMP{"Versão ou Hash !=\nÚltimo Sync Válido?"}
    CMP -- "Não (Já sincronizado)" --> CHK_OVR{"Override e config.blk\níntegros em disco?"}
    CHK_OVR -- "Sim" --> IDLE(["Estado: Sincronizado & Pronto"])
    CHK_OVR -- "Não (Modificação externa)" --> LOCK_CHK

    CMP -- "Sim (Update Detectado!)" --> UPD_WAIT["3. Update Monitor\nAguarda fim da escrita da Steam/Launcher\n(.yup.update ausente, StateFlags=4)"]
    UPD_WAIT --> LOCK_CHK{"aces.exe / launcher.exe /\nBattlEye em execução?"}
    LOCK_CHK -- "Sim (Jogo Aberto)" --> DEFER["Adia escrita automática\nNotifica usuário (Sync pendente ao fechar)"]
    LOCK_CHK -- "Não (Seguro operar)" --> BKP["4. Backup Manager\nCria snapshot compactado da pasta lang/ atual"]
    BKP --> PROV["5. Localization Provider\nObtém Vanilla da nova versão\n(M1: vromfs local -> M2: Datamine -> M3: Assistido)"]
    PROV --> PARSE["6. Localization Parser\nValida cabeçalhos UTF-8 ';', indexa novas aeronaves\ne detecta IDs órfãos/renomeados"]
    PARSE --> MERGE["7. Override Manager & Merge Engine\nAplica Regras de Preset + Edições Individuais\nem staging/<tx_id>/"]
    MERGE --> VALID{"8. Integrity Validator\nUTF-8 válido? Colunas batem?\nSem chaves corrompidas?"}
    VALID -- "Falha" --> RECOV["9. Recovery Manager\nAborta staging, restaura Backup,\nmantém User Vault intacto e alerta usuário"]
    VALID -- "Sucesso" --> COMMIT["10. Commit Transacional\nMove staging -> <WT_ROOT>/lang/\nGarante testLocalization:b=yes no config.blk"]
    COMMIT --> LOG(["Registra SyncLog + Diff de Novas Aeronaves"])
```

---

## 4. Responsabilidades dos 10 Módulos do AutoSync Engine

| Módulo | Responsabilidade Exata e Tratamento de Casos de Borda |
| :--- | :--- |
| **1. Game Installation Detector** | Varre Registro do Windows, `libraryfolders.vdf` + `appmanifest_236390.acf` (Steam) e caminhos Gaijin Launcher. Suporta múltiplas instalações (ex.: Cliente Produção + Dev Server) com seleção explícita. |
| **2. Game Version Detector** | Extrai a string de versão exata (ex.: `2.43.0.45`) e calcula hash rápido **BLAKE3** de `lang.vromfs.bin`. Imune a defasagens do `buildid` da Steam. |
| **3. Update Monitor** | Verifica `StateFlags` da Steam, arquivos `.yup.update` e estabilidade de `mtime`/tamanho por janela de *debounce* (ex.: 5 segundos sem escrita) para jamais atuar no meio de um download interrompido. |
| **4. Localization Provider** | Cadeia de provedores com fallback configurável: `LocalVromfsProvider` (primário offline) → `RemoteDatamineProvider` (secundário HTTPS) → `NativeGameAssistedProvider` (fallback manual guiado). |
| **5. Localization Parser** | Parser estrito para dialeto Dagor (`;`, UTF-8 sem BOM, preservação de colunas `<Comments>` e tags de formatação/símbolos Unicode de nações como `␗`, `␙`, `▀`). |
| **6. Override Manager** | Resolve a hierarquia de prioridades: `Edição Individual Manual > Preset por Categoria/Nação > Preset Global > Valor Vanilla`. Gera `zz_wtlm_overrides.csv` e atualiza `localization.blk`. |
| **7. Merge Engine** | Calcula *3-way diff* entre `Vanilla Antigo`, `Vanilla Novo` e `User Vault`: preserva novas aeronaves automaticamente (aplicando o preset global escolhido pelo usuário se ativo!), sinaliza IDs removidos como *obsoletos não-destrutivos* e detecta se o usuário editou arquivos manualmente fora do app. |
| **8. Integrity Validator** | Pré-voo obrigatório antes de tocar no jogo: confere BOM/UTF-8, contagem exata de `;` por linha frente ao cabeçalho, balanceamento de aspas, existência de todos os arquivos listados em `localization.blk` e sintaxe de `config.blk`. |
| **9. Backup Manager** | Política rotativa (ex.: últimos 5 backups compactados em `.zip`/`.zst` fora da pasta do jogo + cópia do `config.blk` original), permitindo restauração 1-clique ao estado 100% original. |
| **10. Recovery Manager** | Diário de transação (*Write-Ahead Journal* simples em JSON/SQLite): se houver queda de energia ou falha no meio da cópia para `lang/`, na próxima abertura o app detecta a transação incompleta e reverte automaticamente para o snapshot íntegro. |

---

## 5. Estratégia de Armazenamento (`User Preferences Layer` — Decisão 6B: JSON Atômico)

### 5.1 Estrutura de Arquivos JSON (`%APPDATA%\wt-loc-manager\data\`)
Por escolha do projeto (**6B**), toda a persistência utiliza **arquivos JSON legíveis e versionados**, protegidos por **escrita atômica** (grava em `<arquivo>.tmp` → `fsync` → `rename` atômico sobre o destino) para evitar corrupção em caso de queda de energia:

- **`config.json`**: instalações detectadas (`path`, `launcher_type`, `last_synced_version`, `last_vromfs_blake3`), perfil ativo e modo do provedor Vanilla (`3A`).
- **`profiles/<profile_id>.json`**: regras globais de preset (`vanilla` | `full` | `short` | `generic`), idiomas-alvo e mapa de `overrides` indexados exclusivamente por **identificadores estáveis (`base_unit_id` + sufixo `_shop`/`_0`/`_1`/`_2`)** — nunca por número de linha.
- **`sync_logs.jsonl`**: histórico append-only (uma linha JSON por sincronização) registrando versão origem/destino, provedor utilizado, contagem de novas aeronaves, overrides reaplicados e IDs órfãos.
- **Busca Instantânea em Memória:** Como um `units.csv` inteiro ocupa poucos megabytes em RAM, o `wtlm-core` mantém o índice de aeronaves em memória durante a execução (busca em < 1 ms sem precisar de SQLite).

### 5.2 Formato JSON Portátil (Importação / Exportação de Presets)
Para compartilhamento entre amigos, esquadrões ou GitHub/WT Live, os perfis são exportados em JSON legível e versionado (`schema_version: 1`):
```json
{
  "schema_version": 1,
  "preset_meta": {
    "name": "ARB Clean Tactical Markers",
    "author": "User",
    "target_scope": ["aircraft"],
    "created_for_wt_version": "2.43.0.45"
  },
  "rules": {
    "default_mode": "custom_matrix",
    "suffix_mapping": {
      "_shop": "vanilla_0",
      "_0": "full_designation",
      "_1": "short_tactical",
      "_2": "generic_role"
    }
  },
  "manual_overrides": {
    "f_16c_block_50": {
      "_0": "F-16C Blk.50",
      "_1": "F-16C-50",
      "_2": "F-16"
    }
  }
}
```

---

## 6. Segurança, Anti-Cheat e Limitações Reconhecidas

### 6.1 Garantias Estritas de Conformidade (Fase 5)
1. **100% Externo e Offline ao Processo do Jogo:** Zero DLL injection, zero `OpenProcess` com permissão de memória (`VM_READ`/`VM_WRITE`), zero hooks D3D/overlay, zero interceptação de rede.
2. **Intocabilidade de Binários e VROMFS:** `aces.exe`, `beac_wt_mlauncher.exe` e `*.vromfs.bin` jamais são modificados. Escritas no diretório do jogo restringem-se única e exclusivamente à chave documentada `debug { testLocalization:b=yes }` em `config.blk` e aos arquivos de texto dentro de `<WT_ROOT>/lang/`.
3. **Respeito à Steam:** Como a Steam não rastreia a pasta `lang/` em seu manifesto `236390`, manter nossas saídas ali não dispara re-downloads pela verificação de integridade da Steam.

### 6.2 Riscos e Limitações Reais (Transparência Técnica)
| Risco / Limitação | Probabilidade | Impacto | Mitigação Projetada |
| :--- | :---: | :---: | :--- |
| **Gaijin alterar compressão interna do `lang.vromfs.bin`** | Baixa/Média (1x a cada ~2 anos) | Extrator local M1 falha temporariamente | Fallback automático imediato para M2 (Datamine HTTPS) ou M3 (Regeneração Assistida pelo Jogo) sem perder preferências. |
| **Limitação de *spotting* de longa distância no motor do jogo** | Fato do motor | Não é possível mostrar o modelo exato de um avião não identificado a 15 km | Documentar claramente na UI que antes da identificação visual o jogo usa o rótulo global de classe (`Caça`/`Bombardeiro`), o que também garante total conformidade com regras de jogo limpo. |
| **Usuário editar `lang/units.csv` manualmente no Bloco de Notas** | Média | Risco de sobrescrever edição manual externa durante o AutoSync | O `BackupManager` salva hash dos arquivos gerados; se detectar que `lang/` foi alterada manualmente por fora, oferece importar as diferenças para o cofre antes de sobrescrever. |
| **Mudança futura nas políticas do BattlEye / Gaijin sobre `testLocalization`** | Muito Baixa | Gaijin desativar suporte oficial a `lang/` em algum modo competitivo | Não prometer imunidade eterna; monitorar comunicados oficiais e oferecer botão de **"Restauração Limpa Original"** (remove `lang/` e desativa `testLocalization:b=no` em 1 segundo). |
