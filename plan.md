# War Thunder Localization Manager (WTLM) — Planejamento Geral & Caderno de Decisões

> **Status Atual:** Decisões Fechadas (`1A, 2A, 3A, 4A, 5A, 6B, 7A, 8A, 9A, 10A`). Pronto para aprovação final e início da **Prova de Conceito (Fase 8 — Sandbox CLI em Rust)**.  
> **Restrição Inegociável (3A):** Leitura estritamente *read-only* de `lang.vromfs.bin`, zero modificação de binários/arquivos originais do jogo e atualização segura a cada patch sem quebrar a localização nativa.

---

## 1. Índice da Documentação Técnica (GitHub & Obsidian)

Todo o levantamento técnico exigido nas Fases 1 a 8 está organizado nos documentos abaixo:

1. **[01 — Relatório de Pesquisa Técnica](docs/01-pesquisa-tecnica.md)**  
   *Funcionamento real do `config.blk`, `localization.blk`, congelamento da pasta `lang/`, codificação CSV (`;`, UTF-8), sufixos `_shop`/`_0`/`_1`/`_2`, detecção Steam vs Gaijin, regras do BattlEye/EULA, confirmação/refutação de hipóteses e questões em aberto.*
2. **[02 — Análise Comparativa de Projetos Existentes](docs/02-analise-comparativa.md)**  
   *Análise de código, arquitetura, licenças e limitações do `Vonarian/gramercy`, `FrogFlavouredWater/NeoWT-Language_Editor`, `jaek898/wt-localization`, `wt_ext_cli` / `wt_csv` e `WT_DeRename`.*
3. **[03 — Arquitetura em 3 Camadas, AutoSync Engine e Segurança](docs/03-arquitetura-e-autosync.md)**  
   *Viabilidade real do AutoSync zero-cliques, arquitetura Vanilla / User Preferences / Generated, fluxogramas Mermaid, os 10 módulos do motor transacional, esquema SQLite + JSON e matriz de riscos.*
4. **[04 — Tecnologias, Estrutura do Projeto, Testes e Prova de Conceito](docs/04-stack-estrutura-e-testes.md)**  
   *Comparativo de linguagens (Rust/Tauri 2 vs C# vs Flutter vs Go vs Python), alerta técnico MUI vs Material Design 3, árvore do repositório, estratégia de testes e plano objetivo da PoC.*

---

## 2. Caderno Interativo de Decisões (Marque com `[x]` como prefere cada item)

Basta editar este arquivo (no Obsidian, VS Code ou direto no chat me dizendo os códigos, ex.: `1A, 2A, 3A...`) marcando `[x]` nas opções desejadas. Deixei indicada a **Recomendação Técnica** fundamentada na pesquisa para cada decisão.

---

### Decisão 1 — Linguagem Principal e Tecnologia Desktop
*Como vamos construir o motor e o aplicativo desktop?*

- [x] **1A. (Recomendado) Rust (Motor Core + CLI) + Tauri v2 (Desktop Ultra-Leve)**
  - **Por quê:** Instalador minúsculo (~8–12 MB vs 150 MB do Electron), ~35 MB de RAM com UI aberta, segurança de memória e acesso direto às únicas bibliotecas open-source (Apache-2.0) já existentes para formatos do War Thunder (`wt_csv`, `wt_blk`, `wt_vromf`). Permite criar a PoC em CLI puro antes da interface.
- [ ] **1B. C# (.NET 8) + Avalonia UI (ou WinUI 3)**
  - **Por quê:** Linguagem única para backend e UI, excelente integração nativa no Windows, porém binário maior (~50–70 MB self-contained) e exige implementar do zero os parsers binários/CSV específicos do Dagor Engine.
- [ ] **1C. Flutter Desktop (Dart) + SQLite (Drift)**
  - **Por quê:** Material Design 3 vem pronto de fábrica, mesma base usada pelo *Gramercy*, porém maior uso de RAM (~100 MB+) e sem bibliotecas nativas para desempacotar `lang.vromfs.bin` (exigiria ponte FFI com Rust ou modo assistido).
- [ ] **1D. Go (Golang) + Wails v2 + React/TS**
  - **Por quê:** Similar ao Tauri em leveza e usa WebView2 nativo do Windows, com curva de aprendizado mais simples que Rust, mas sem os crates prontos do ecossistema War Thunder.

---

### Decisão 2 — Biblioteca de Interface Gráfica e Identidade Material Design 3
*Nota da pesquisa: O Material UI (MUI) padrão implementa o Material Design 2. Como prefere construir o visual minimalista inspirado no Material Design 3?* *(Aplicável se escolher 1A ou 1D)*

- [x] **2A. (Recomendado) React 19 + TypeScript + Tailwind CSS + Primitivos Acessíveis (Radix/shadcn) com Tokens Material Design 3**
  - **Por quê:** Zero sobrecarga de CSS-in-JS em tempo de execução (crucial para rolar suavemente tabelas virtualizadas com 3.000+ aeronaves), estética M3 limpa, minimalista, superfícies tonais modernas e controle total sem visual engessado.
- [ ] **2B. React 19 + TypeScript + Material UI (MUI v6) com Tema Customizado para Material Design 3**
  - **Por quê:** Mantém exatamente o pacote MUI citado na especificação inicial, reconfigurando paleta tonal, bordas e elevação para seguir o M3 (combinado com `@tanstack/react-virtual` nas tabelas).
- [ ] **2C. Seguir UI nativa da linguagem alternativa** *(caso tenha escolhido C# Avalonia ou Flutter na Decisão 1)*.

---

### Decisão 3 — Como Obter os Arquivos Originais (Vanilla) Após Atualizações do Jogo
*Este é o coração do AutoSync sem precisar abrir o jogo manualmente como o Gramercy/NeoWT exigem.*

- [x] **3A. (Recomendado) Cadeia Automática Completa em 3 Níveis (Local Read-Only → Datamine HTTPS → Assistido)**
  1. **Primário:** Extrai os CSVs atualizados em modo 100% *somente-leitura* de `<WT_ROOT>/lang.vromfs.bin` (< 300 ms, funciona até sem internet assim que a Steam/Launcher termina de atualizar!).
  2. **Fallback 1:** Se o formato binário mudar num patch futuro, baixa automaticamente os CSVs limpos do repositório `War-Thunder-Datamine`.
  3. **Fallback 2:** Se ambos estiverem indisponíveis, oferece o fluxo assistido seguro (1 boot do jogo).
- [ ] **3B. Modo Conservador Sem Leitura de `.vromfs.bin` (Datamine HTTPS → Assistido pelo Jogo)**
  - **Por quê:** Evita totalmente ler contêineres `.vromfs.bin` locais, buscando os CSVs limpos na nuvem (pode ter atraso de 15 min a algumas horas após o lançamento de uma grande atualização).
- [ ] **3C. Apenas Regeneração Nativa Assistida pelo Jogo**
  - **Por quê:** 100% dependente do próprio `aces.exe` extrair a pasta `lang/` (exige abrir e fechar o jogo 1 vez após cada patch).

---

### Decisão 4 — Como Aplicar as Personalizações na Pasta `lang/`
*A pesquisa provou que `localization.blk` lê `locTable{}` de cima para baixo (último vence), mas que os CSVs base em `lang/` também precisam estar na versão nova.*

- [x] **4A. (Recomendado) Arquitetura Limpa por Arquivo de Override Separado (`zz_wtlm_overrides.csv`) + Base Vanilla Sincronizada**
  - **Por quê:** Mantém `units.csv` e demais arquivos originais 100% puros na versão atual do jogo, grava apenas as suas edições em `lang/zz_wtlm_overrides.csv` e o registra no final do `localization.blk`. Permite coexistir pacificamente com outros mods (ex.: mensagens customizadas de killfeed).
- [ ] **4B. Mesclagem Direta (Reescrever `lang/units.csv` diretamente)**
  - **Por quê:** Não altera o `localization.blk`, injetando os valores personalizados direto no `units.csv` gerado (com backup automático antes).
- [ ] **4C. Suportar ambos (4A como padrão e 4B como opção avançada nas configurações).**

---

### Decisão 5 — Gatilho de Execução da Sincronização Automática (AutoSync)
*Você pode marcar **mais de uma** opção abaixo caso queira combiná-las!*

- [x] **5A. (Recomendado) Sincronizar automaticamente ao abrir o aplicativo WTLM** *(sempre verifica versão em < 100 ms ao iniciar)*.
- [ ] **5B. (Recomendado) Modo "Smart Play / Launcher Wrapper" (Opcional para o usuário)**
  - **Por quê:** Cria um atalho opcional *"Iniciar War Thunder (Sincronizado)"* — gasta **0 MB de RAM em segundo plano**; quando você clica para jogar, ele checa em milissegundos se houve update na Steam/Launcher, atualiza a localização se necessário e já abre o War Thunder em seguida!
- [ ] **5C. Monitor Leve em Segundo Plano (System Tray / Inicialização opcional do Windows)**
  - **Por quê:** Vigia silenciosamente atualizações concluídas da Steam/Gaijin Launcher em background e mantém a pasta `lang/` pronta antes mesmo de você clicar em jogar.

---

### Decisão 6 — Banco de Dados e Persistência (`User Preferences Layer`)
- [ ] **6A. (Recomendado) SQLite Local (`FTS5` busca instantânea + logs transacionais) + Exportação/Importação de Presets em JSON**
  - **Por quê:** Une performance instantânea para filtrar 50.000+ chaves e segurança transacional (ACID) com a praticidade de arquivos `.json` legíveis para compartilhar presets.
- [x] **6B. Apenas Arquivos JSON Locais** *(com escrita atômica temp+rename e schema versionado)*
  - **Por quê:** Mais simples de inspecionar manualmente em editor de texto, porém exige carregar/reescrever estruturas maiores na memória e não possui transações nativas contra queda de energia.

---

### Decisão 7 — Escopo de Marcadores e Idiomas no Editor de Aeronaves (MVP)
- [x] **7A. (Recomendado) Controle Completo dos 4 Sufixos (`_shop`, `_0`, `_1`, `_2`) + Rótulos Globais de Classe (`Caça`/`Ataque`/`Bombardeiro`) + Aplicação Multi-Coluna Inteligente**
  - **Por quê:** Permite editar de forma unificada (1 campo aplica em todos os marcadores) **ou** granular por distância (ex.: nome completo a curta distância `_0` e código curto OTAN/tático a média distância `_1`), além de permitir gravar em todas as colunas de idioma para nunca quebrar se você trocar o idioma do jogo.
- [ ] **7B. Simplificado: Apenas um nome único replicado igualmente em `_shop`, `_0`, `_1` e `_2` no idioma selecionado.**

---

### Decisão 8 — Classificação Inteligente de Aeronaves (Catálogo de Metadados)
*Descoberta da pesquisa: `units.csv` mistura aviões, tanques, barcos e armas sem coluna de tipo.*

- [x] **8A. (Recomendado) Incluir Catálogo de Metadados de Unidades (extraído de `wpcost.blkx` / `unittags.blkx`)**
  - **Por quê:** Permite filtrar com 100% de precisão **apenas Aeronaves**, além de filtrar por **Nação** (EUA, Alemanha, URSS, etc.), **Era (Rank I–VIII)**, **Tipo** (Caça, Interceptador, Ataque, Bombardeiro, Jato) e **BR**, deixando a arquitetura 100% pronta para liberar Tanques, Helicópteros e Navios depois!
- [ ] **8B. Filtro heurístico simples por texto/ID (sem filtros de Nação/Rank/Papel no MVP).**

---

### Decisão 9 — Licença Open-Source do Repositório
- [x] **9A. (Recomendado) MIT License** *(Máxima simplicidade, permissiva, padrão ouro open-source, compatível com crates Apache-2.0).*
- [ ] **9B. Apache License 2.0** *(Permissiva como a MIT, inclui cláusula explícita de proteção de patentes, mesma licença do `wt_ext_cli` / `wt_csv`).*
- [ ] **9C. GNU GPL v3.0** *(Copyleft: obriga que qualquer fork ou derivado também seja código aberto GPL-3.0).*

---

### Decisão 10 — Ambiente de Execução da Prova de Conceito (Fase 8)
- [x] **10A. (Recomendado) CLI em Rust operando 100% em Sandbox Isolado (com cópia *read-only* de CSV real ou fixture oficial, sem tocar na instalação real do War Thunder até validação completa).**
- [ ] **10B. Testar diretamente na pasta `lang/` real desde o primeiro teste da PoC (com backup prévio).**

---

## 3. Definição Consolidada do MVP (Fase 6)

O **Produto Mínimo Viável (v0.1.0 — Windows)** entregará:

1. **Detecção & Diagnóstico:** Localização automática do War Thunder (Steam e Gaijin Launcher), exibição da versão instalada e status do `Custom Localization` (`config.blk`).
2. **AutoSync Transacional:** Detecção de nova versão do jogo, obtenção automática da camada Vanilla, geração de `zz_wtlm_overrides.csv` + `localization.blk`, validação prévia UTF-8/colunas e proteção contra escrita com o jogo aberto.
3. **Editor Semântico de Aeronaves:**
   - Busca instantânea por nome oficial, apelido ou ID interno + filtros (Nação, Era, Papel, "Apenas Modificados", "Novos neste Patch").
   - Edição simples (1 nome para todos os contextos) ou avançada por sufixo (`_shop` Hangar, `_0` Curta/Statcard, `_1` Média/HUD, `_2` Reduzido).
4. **4 Presets Nativos Instantâneos:**
   - **Original (Vanilla):** Nomes padrão da Gaijin.
   - **Designação Completa:** Padroniza variantes e blocos completos em todas as distâncias (elimina truncamento surpresa no HUD).
   - **Tático Abreviado:** Designações limpas e curtas ideais para leitura rápida em dogfights ARB/SB (ex.: `F-16C-50`, `MiG-29 (9-13)`, `Su-27SM`).
   - **Genérico por Família/Classe:** Agrupa subvariantes em designações enxutas de célula (`F-16`, `MiG-29`, `Bf 109`).
5. **Pré-visualização (Diff Preview):** Visualização clara *"Antes → Depois"* antes de aplicar alterações no disco.
6. **Segurança Operacional:** Cofre JSON externo com escrita atômica, Importação/Exportação de presets em `.json`, Histórico/Logs de sincronização em JSONL e botão **"Restaurar Original de Fábrica"** em 1 clique.

*(Arquitetura já modelada por `csv_scope` e `vehicle_category` para habilitar Tanques, Helicópteros, Navios e Armamentos na v0.2+ sem refatoração).*

---

## 4. Roadmap de Desenvolvimento

```mermaid
flowchart LR
    P0["Fase 0: Planejamento\n& Escolha de Opções\n(ATUAL)"] --> P1["Fase 1: PoC Headless\n(wtlm-core + wtlm-cli)\nValidação dos 10 passos"]
    P1 --> P2["Fase 2: Motor Completo\nCatálogo de Aeronaves,\nPresets & AutoSync"]
    P2 --> P3["Fase 3: Interface Desktop\nTauri 2 + UI M3 Minimalista\nEditor Virtualizado & Diff"]
    P3 --> P4["Fase 4: Testes, Empacotamento\nCI/CD GitHub Actions &\nRelease MVP v0.1.0"]
    P4 --> P5["Fase 5: Expansão v0.2+\nTanques, Helis, Navios,\nArmamentos & Linux/macOS"]
```

| Etapa | Escopo Técnico | Critério de Conclusão |
| :--- | :--- | :--- |
| **Marco 0 — Alinhamento** *(Atual)* | Revisão deste planejamento e marcação das Decisões 1 a 10. | Decisões aprovadas pelo autor do projeto. |
| **Marco 1 — Prova de Conceito (PoC)** | Construção do `wtlm-core` + `wtlm-cli` sem UI gráfica; simulação automatizada de update v1 → v2, conflitos, rollback e restore. | Todos os 10 passos e 5 critérios objetivos de sucesso da PoC aprovados. |
| **Marco 2 — Catálogo & Presets** | Integração do classificador de aeronaves (Nação/Rank/Papel), motor dos 4 presets algorítmicos, exportação/importação JSON e detector Steam/Gaijin no Windows. | Cobertura de testes > 85% no motor core. |
| **Marco 3 — Desktop UI (MVP)** | Shell Tauri v2, interface Material Design 3 minimalista, tabela virtualizada de 60 fps, painel de Pré-visualização (Diff), gerenciador de backups e logs. | Fluxo completo fim-a-fim validado em instalação real no Windows. |
| **Marco 4 — CI/CD & Lançamento Open-Source** | Pipelines GitHub Actions (testes, lint, build reproduzível de instalador assinado/portátil `.msi`/`.exe`), documentação de usuário e aviso claro sobre regras oficiais de anti-cheat. | Release `v0.1.0` publicada. |
| **Marco 5 — Pós-MVP (Expansão)** | Suporte a veículos terrestres, helicópteros, navios, `units_weaponry.csv` (nomes de mísseis/radares no HUD!) e suporte multiplataforma Linux/macOS. | Releases incrementais `v0.2+`. |
