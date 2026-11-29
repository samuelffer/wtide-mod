# 02 — Análise Comparativa de Projetos Existentes

> **Projeto:** War Thunder Localization Manager (WTLM)  
> **Fase:** 2 — Benchmarking Técnico, Licenças e Lacunas de Automação  
> **Link Anterior:** [01-pesquisa-tecnica](01-pesquisa-tecnica.md) | [Plano Geral](../plan.md)

---

## 1. Visão Geral do Ecossistema Atual

A pesquisa identificou **duas gerações** de soluções para localização personalizada no War Thunder:
1. **Mods estáticos e scripts geradores:** Repositórios que distribuem arquivos `units.csv` prontos ou scripts Python locais (`jaek898/wt-localization`, `Challanger524/WT_DeRename`). Quebram a cada atualização do jogo até que o autor ou usuário reexecute ou baixe tudo manualmente.
2. **Editores GUI com cofre externo de deltas/perfis:** Aplicações desktop recentes (`Vonarian/gramercy` e `FrogFlavouredWater/NeoWT-Language_Editor`) que já separam as edições do usuário dos arquivos do jogo, **mas ainda dependem de intervenção manual em múltiplas etapas (incluindo abrir o jogo manualmente)** após cada atualização do War Thunder.

> [!IMPORTANT] Conclusão de Pioneirismo (Baseada em Evidências)
> **Nosso projeto NÃO é pioneiro em armazenar deltas fora da pasta do jogo** (`Gramercy` já utiliza um cofre SQLite externo e `NeoWT` utiliza perfis de snapshot).  
> **PORÉM, nenhum projeto existente implementa sincronização integralmente automática pós-atualização** (detecção autônoma de versão + obtenção da camada Vanilla sem exigir abrir o jogo + mesclagem/override transacional sem cliques manuais). Esse é o nosso verdadeiro diferencial técnico e de UX.

---

## 2. Análise Detalhada por Projeto

### 2.1 Gramercy (`Vonarian/gramercy`)
- **Autor:** Ardeshir Nahavandi Fard (`Vonarian`)
- **Stack Tecnológica:** Flutter / Dart, Riverpod, Drift (SQLite), `worker_manager` (isolates assíncronos).
- **Licença:** **GPL-3.0** *(Atenção: licença copyleft forte — não devemos copiar código algum deste projeto caso desejemos licenciar nosso software como MIT ou Apache-2.0).*
- **Como armazena personalizações:** Banco SQLite externo chamado *"Delta Vault"*, isolado fora da pasta do War Thunder, mapeando chaves de string para valores editados.
- **Como lida com atualizações do jogo (Processo Semi-Manual em 3 Etapas):**
  1. Usuário abre o Gramercy e clica em **Purge Cache** (limpa `lang/` salvando backup).
  2. Usuário precisa **abrir o War Thunder até o Hangar e fechá-lo** para que o `aces.exe` gere novos CSVs limpos.
  3. Usuário volta ao Gramercy e clica em **Reload & Apply** para regravar os deltas sobre os novos CSVs.
- **Pontos fortes conceituais:** Isolamento não-destrutivo em SQLite; processamento fora da thread principal da UI para lidar com 50.000+ chaves sem travar.
- **Limitações técnicas:**
  - Não extrai nem baixa a camada Vanilla sozinho (depende do boot manual do jogo).
  - Não possui foco especializado nos 4 marcadores de distância de aeronaves (`_shop`, `_0`, `_1`, `_2`) nem presets inteligentes de aviação (Curto / Completo / Genérico).
  - Sobrescreve os CSVs em `lang/` em vez de gerenciar `localization.blk` com arquivo de override isolado.
  - Runtime Flutter Desktop (~45–60 MB instalados).

---

### 2.2 NeoWT Language Editor (`FrogFlavouredWater/NeoWT-Language_Editor`)
- **Autor:** `FrogFlavouredWater`
- **Stack Tecnológica:** Node.js / **Electron** + JavaScript/TypeScript.
- **Licença:** Open-source no GitHub (repositório público sem reutilização planejada de código por nossa parte).
- **Como armazena personalizações:** Sistema de *Profiles* (snapshots JSON das linhas modificadas pelo usuário).
- **Como lida com atualizações do jogo:**
  - Oferece botões utilitários para deletar a pasta `/lang` e iniciar o jogo.
  - Exige que o usuário apague `/lang`, inicie o War Thunder para regenerar os arquivos base, feche o jogo, abra o NeoWT e reaplique manualmente o perfil salvo.
- **Pontos fortes conceituais:** Busca difusa (*fuzzy search*), edição inline direta e histórico de *Undo/Redo* simples.
- **Limitações técnicas:**
  - **Custo de recursos do Electron:** Instalador pesado (>120 MB) e alto consumo de RAM para editar tabelas de texto.
  - Editor genérico de linhas CSV (sem semântica de veículos, nações, eras ou sufixos `_0`/`_1`/`_2`).
  - Sem monitoramento automático de updates nem validação transacional de integridade.

---

### 2.3 `jaek898/wt-localization`
- **Autor:** `jaek898`
- **Tipo:** Mod curado de localização (repositório de arquivos CSV prontos, focado em `units.csv`).
- **Licença:** Sem arquivo `LICENSE` explícito no repositório (*All Rights Reserved* por padrão do GitHub — **jamais copiar tabelas ou textos deste repositório**).
- **Como funciona:** Padroniza nomes de veículos e corrige inconsistências de truncamento por distância editando `_shop`, `_0`, `_1` e `_2` no `units.csv`.
- **Como lida com atualizações:** Totalmente manual. Após cada atualização do War Thunder, os usuários ficam com textos quebrados até que o mantenedor atualize o repositório no GitHub e cada jogador baixe e cole manualmente o novo `units.csv` sobre a pasta `lang/`.
- **Lição conceitual valiosa:** Demonstra a enorme demanda da comunidade por **consistência nos marcadores de distância de aeronaves e veículos** (o problema exato do nosso MVP), provando que os jogadores querem controlar o que aparece a curta, média e longa distância sem depender que um mantenedor externo atualize um CSV gigante a cada patch.

---

### 2.4 Ferramentas Complementares do Ecossistema

| Projeto | Stack & Licença | Propósito | O que podemos aproveitar |
| :--- | :--- | :--- | :--- |
| **`Warthunder-Open-Source-Foundation/wt_ext_cli` & `wt_csv`** | **Rust** (**Apache-2.0**) | Desempacotador oficial da comunidade open-source para `vromfs.bin` / `blk` e parser dedicado para CSVs do War Thunder. | **Crates Rust sob licença permissiva Apache-2.0!** Permitem ler `lang.vromfs.bin` localmente em milissegundos e validar CSVs do Dagor com precisão nativa. |
| **`Challanger524/WT_DeRename`** | Python | Script gerador que renomeia sistematicamente veículos/armas a partir de regras de configuração. | Conceito de **regras/presets paramétricos** (gerar nomes curtos/completos por regra, além de edições manuais chave-a-chave). |
| **`B4T3S/Warthunder-Translation-Editor`** | Desktop GUI tradicional | Editor comunitário para traduções CSV do War Thunder. | Confirma problemas clássicos de corrupção de aspas e `;` quando CSVs são salvos por parsers genéricos. |
| **`gszabi99/War-Thunder-Datamine`** | Repositório automatizado de dados | Espelha arquivos desempacotados (`lang.vromfs.bin_u/`, `wpcost.blkx`) a cada build do jogo. | Excelente **fonte secundária (fallback remoto)** para obter CSVs limpos e metadados de classificação de aeronaves. |

---

## 3. Matriz Comparativa Consolidada

| Critério | `jaek898/wt-localization` | `NeoWT-Language_Editor` | `Vonarian/gramercy` | **Nosso Projeto (WTLM Proposto)** |
| :--- | :---: | :---: | :---: | :---: |
| **Tipo** | Mod CSV estático | Editor CSV genérico | Cofre de Deltas GUI | **Gerenciador + AutoSync Engine + Editor Semântico** |
| **Stack** | CSV Puro | Electron (JS/TS) | Flutter (Dart) | **Tauri 2 + Rust + React/TS** *(ou opção escolhida)* |
| **Consumo de Disco / RAM** | N/A | Alto (~150 MB / ~250 MB RAM) | Médio (~50 MB / ~120 MB RAM) | **Ultra-leve (~10 MB / ~35 MB RAM; CLI/Watcher ~6 MB)** |
| **Armazenamento Externo Seguro** | Não | Sim (Snapshots JSON) | Sim (SQLite Delta Vault) | **Sim (SQLite + Presets JSON exportáveis)** |
| **Detecção Automática de Patch** | Não | Não | Não | **Sim (Versão + Hash `lang.vromfs.bin` / `.yup`)** |
| **Sincronização Sem Abrir o Jogo** | Não | Não | **Não** (exige abrir WT ao hangar) | **Sim (Provedor Vanilla Local/Remoto automático)** |
| **Uso de Override em `localization.blk`** | Não (substitui `units.csv`) | Não (edita CSV direto) | Não (reescreve CSV) | **Sim (`zz_wtlm_overrides.csv` + base sincronizada)** |
| **Visão Semântica de Aeronaves (`_0`,`_1`,`_2`,`_shop`)** | Estático (pré-definido) | Não (linhas cruas) | Não (tokens crus) | **Sim (Agrupado por Aeronave + Presets de Distância)** |
| **Licença Open-Source Permissiva** | Sem licença | Aberta | GPL-3.0 (Copyleft restritivo) | **MIT ou Apache-2.0** (compatível com `wt_csv`) |

---

## 4. Diretrizes de Propriedade Intelectual e Licenciamento

1. **Zero cópia de `Gramercy` (GPL-3.0)** para manter liberdade de licenciar o WTLM sob **MIT** ou **Apache-2.0**.
2. **Zero cópia dos CSVs de `jaek898/wt-localization`** (sem licença aberta explícita). Nossos presets (*Original*, *Completo*, *Abreviado*, *Genérico*) serão gerados algoritmicamente a partir dos próprios nomes oficiais da camada Vanilla do usuário + regras transparentes configuráveis pelo próprio usuário.
3. **Uso legítimo de bibliotecas Rust sob Apache-2.0** (`wt_csv`, `wt_blk` / `wt_vromf`, `rusqlite`, `serde`), respeitando integralmente os avisos `NOTICE`/`LICENSE` exigidos pela Apache License 2.0.
