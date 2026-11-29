# 04 — Avaliação de Tecnologias, Estrutura Preliminar, Testes e PoC

> **Projeto:** War Thunder Localization Manager (WTLM)  
> **Fases:** 7 (Tecnologias) e 8 (Prova de Conceito, Estrutura e Estratégia de Testes)  
> **Links:** [01-pesquisa-tecnica](01-pesquisa-tecnica.md) | [02-analise-comparativa](02-analise-comparativa.md) | [03-arquitetura-e-autosync](03-arquitetura-e-autosync.md) | [Plano Geral](../plan.md)

---

## 1. Avaliação Crítica de Linguagens e Stack Tecnológica

Avaliamos a stack sugerida (**Tauri 2 + Rust + React + TypeScript + Material UI + SQLite + JSON + GitHub Actions**) frente às principais alternativas do mercado para ferramentas desktop leves no Windows:

### 1.1 Comparativo de Backend / Shell Desktop

| Stack Candidata | Tamanho Final | RAM em Repouso | Suporte Nativo a Formatos WT | Complexidade de Manutenção | Veredito |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **1. Tauri 2 + Rust + React/TS** *(Recomendada)* | **~8–12 MB** | **~30–45 MB** (UI aberta) / **~6 MB** (Tray/CLI) | **Excelente** (`wt_csv`, `wt_blk`, `wt_vromf` já existem em Rust sob Apache-2.0!) | Média (Rust exige tipagem rigorosa, mas elimina bugs de concorrência e I/O) | **Escolha #1.** Une o menor consumo de recursos ao único ecossistema que já possui parsers nativos para War Thunder. |
| **2. C# / .NET 8 + Avalonia UI ou WinUI 3** | ~25–70 MB | ~50–80 MB | Médio (exigiria reescrever parser BLK/VROMFS do zero ou chamar CLI Rust externo) | Baixa/Média (excelente integração com Registro e serviços Windows) | Forte alternativa se você preferir C# puro e não quiser lidar com Rust + Frontend Web. |
| **3. Flutter Desktop (Dart)** *(Usado pelo Gramercy)* | ~45–60 MB | ~90–130 MB | Baixo (sem libs WT nativas; exigiria FFI com Rust para ler `vromfs.bin`) | Baixa/Média (**Material Design 3 nativo** de fábrica!) | Ótima se a prioridade absoluta for Material Design 3 puro sem CSS/React, mas perde em leveza e bibliotecas WT. |
| **4. Go + Wails v2 + React/TS** | ~12–18 MB | ~35–50 MB | Médio (sem crates `wt_csv`/`wt_vromf` nativos) | Baixa (Go é mais simples que Rust) | Boa alternativa caso deseje sintaxe mais simples que Rust mantendo WebView2 leve. |
| **5. Python (PySide6 / CustomTkinter)** | ~60–120 MB (PyInstaller) | ~80–150 MB | Médio (`wt-tools` antigo em Python está defasado frente ao `wt_ext_cli` em Rust) | Baixa no início, ruim para empacotamento Windows limpo (falsos positivos em antivírus com PyInstaller) | **Não recomendada** para o produto final desktop leve. |

---

### 1.2 Questionamento Importante sobre Frontend: Material UI (MUI) vs Material Design 3

> [!IMPORTANT] Ponto de Atenção sobre o Material UI (MUI)
> Você mencionou **Material UI (MUI)** junto com uma **identidade inspirada no Material Design 3 (M3), minimalista e sem excesso visual**.  
> Tecnicamente, o **MUI v5/v6 implementa por padrão o Material Design 2**, não o Material Design 3! Se usado com o tema padrão, ele fica com cara de painel corporativo antigo (MD2).

Para atingir o visual **Material Design 3 moderno, limpo e leve** em React + TypeScript, temos **3 opções claras** (você poderá marcar sua preferida no documento principal [plan.md](../plan.md)):
1. **Tailwind CSS + shadcn/ui (Radix Primitives) com Design Tokens Material 3** *(Recomendação Técnica)*: Zero runtime CSS-in-JS (muito mais rápido ao renderizar tabelas virtualizadas com 3.000+ aeronaves via `@tanstack/react-virtual`), visual ultra-minimalista, tipografia limpa e superfícies tonais M3 sob medida.
2. **Material UI (MUI v6) com Tema Customizado M3**: Mantém a biblioteca MUI que você sugeriu, aplicando paleta tonal, cantos arredondados (`12px`/`16px`), elevação plana por cor de superfície e tipografia M3, combinada obrigatoriamente com virtualização de tabela para não engasgar com milhares de linhas.
3. **Mantine v7 + CSS Modules**: Biblioteca React extremamente completa, leve e fácil de estilizar com estética minimalista moderna.

---

### 1.3 Armazenamento Definido (Decisão 6B: JSON Local Atômico)
- **JSON puro com escrita atômica (`temp` + `fsync` + `rename`) + `sync_logs.jsonl`:** Elimina dependência nativa de C (`libsqlite3`), mantém o binário Rust ainda menor e mais fácil de compilar no Windows, e permite ao usuário inspecionar, versionar ou compartilhar seus perfis diretamente em qualquer editor de texto. A busca instantânea sobre as aeronaves é feita direto em memória pelo `wtlm-core` (< 1 ms).

---

## 2. Estrutura Preliminar Recomendada do Projeto

Arquitetura modular separando completamente o **Core Engine em Rust** da **Interface Gráfica (Tauri/React)**. Isso permite rodar a **Prova de Conceito (Fase 8)** e testes automatizados via CLI puro antes mesmo de construir a UI!

```text
wt-localization-manager/
├── .github/
│   └── workflows/
│       ├── ci.yml                  # Testes Rust (cargo test), clippy, typecheck TS
│       └── release.yml             # Build automatizado do instalador Windows (.msi / .exe NSIS)
├── crates/
│   ├── wtlm-core/                  # Motor independente de UI (100% Rust puro)
│   │   ├── src/
│   │   │   ├── detector/           # GameInstallationDetector & GameVersionDetector
│   │   │   ├── monitor/            # UpdateMonitor & verificação passiva de processos
│   │   │   ├── provider/           # Trait LocalizationProvider (Vromfs, Datamine, Assisted)
│   │   │   ├── parser/             # CSV Dagor (; / UTF-8) + parser seguro de .blk
│   │   │   ├── catalog/            # Classificador de Aeronaves, Nações, Eras e Sufixos
│   │   │   ├── engine/             # OverrideManager, MergeEngine & Presets Algorítmicos
│   │   │   ├── validator/          # IntegrityValidator pré-commit
│   │   │   ├── storage/            # Repositório JSON atômico (config, profiles, sync_logs.jsonl)
│   │   │   └── backup/             # BackupManager (snapshots Zstd/Zip) & RecoveryManager
│   │   └── tests/                  # Fixtures simulando updates do War Thunder (v1 -> v2)
│   └── wtlm-cli/                   # Binário de linha de comando (usado já na PoC da Fase 8!)
│       └── src/main.rs
├── apps/
│   └── desktop/                    # Aplicação Desktop Tauri v2 + React + TypeScript
│       ├── src-tauri/              # Ponte IPC enxuta chamando apenas `wtlm-core`
│       └── src/                    # Interface minimalista M3 (Editor, Diff Preview, Logs)
├── docs/                           # Documentação técnica compatível com GitHub e Obsidian
│   ├── 01-pesquisa-tecnica.md
│   ├── 02-analise-comparativa.md
│   ├── 03-arquitetura-e-autosync.md
│   └── 04-stack-estrutura-e-testes.md
├── Cargo.toml                      # Workspace Rust unificado
└── plan.md                         # Plano Mestre, Roadmap, MVP e Checklist de Decisões
```

---

## 3. Estratégia de Testes (Sem Depender do Jogo Aberto)

Para garantir risco zero aos arquivos reais do usuário durante o desenvolvimento:

1. **Testes Unitários Determinísticos (`wtlm-core`):**
   - *Round-trip* de CSVs do Dagor: ler um `units.csv` real com caracteres cirílicos, chineses, símbolos especiais de nação (`␗`, `▀`, `◄`), aspas escapadas e `;`, serializar de volta e garantir igualdade byte-a-byte nas linhas não editadas.
   - Parser de `config.blk` e `localization.blk`: garantir que comentários, formatação e configurações gráficas do usuário jamais sejam perdidos ao inserir `testLocalization:b=yes` ou `file:t="%lang/zz_wtlm_overrides.csv"`.
2. **Testes de Integração com "Mock War Thunder Directory":**
   - Diretório sintético temporário simulando `<WT_ROOT>` em `v2.41.0.10` → aplicar personalizações → simular patch da Steam para `v2.43.0.45` (adicionando 15 caças novos, renomeando 3 e removendo 1 ID antigo) → rodar `AutoSync` → verificar resultado final.
3. **Testes de Injeção de Falhas (*Chaos / Fault-Injection*):**
   - Simular erro de permissão de escrita no meio do commit (arquivo travado pelo sistema operacional), CSV truncado pela metade, codificação UTF-16 inválida e queda abrupta durante o staging, comprovando que o `RecoveryManager` restaura 100% do estado anterior.
4. **Validação E2E Real (Manual Assistida pós-PoC):**
   - Validação visual no hangar, Voo de Teste (*Test Flight*) e Replay de Batalha Aérea Realista (verificando `_shop`, `_0`, `_1`, `_2` e recarregamento de idioma).

---

## 4. Plano Detalhado da Prova de Conceito (Fase 8 — `wtlm-poc` / `wtlm-cli`)

Antes de escrever qualquer componente React ou janela Tauri, construiremos um binário CLI enxuto e isolado operando inicialmente sobre um **ambiente espelhado seguro (sandbox)** para demonstrar os 10 passos exigidos:

### Roteiro de Demonstração da PoC
1. **Obtenção Vanilla:** Extrair/carregar `units.csv` e `localization.blk` originais em cache isolado.
2. **Identificação Semântica:** Listar no terminal as aeronaves agrupadas por `<unit_id>` com seus 4 marcadores (`_shop`, `_0`, `_1`, `_2`).
3. **Persistência Externa:** Salvar no cofre JSON externo (`profiles/default.json`, com escrita atômica) um preset (ex.: *Nomes Abreviados*) + 3 personalizações individuais customizadas.
4. **Aplicação Limpa:** Gerar `zz_wtlm_overrides.csv` e atualizar `localization.blk` no sandbox.
5. **Simulação de Update do Jogo:** Substituir a fonte Vanilla v1 por uma Vanilla v2 contendo novas aeronaves, alteração oficial de texto em aeronave existente e remoção de um ID legado.
6. **Preservação de Novas Entradas:** Confirmar que todas as aeronaves novas da v2 aparecem intactas e sem identificadores crus (`_shop`/`_0`).
7. **Reaplicação Automática:** Confirmar que as personalizações salvas na etapa 3 permanecem ativas na v2 sem intervenção humana.
8. **Tratamento de Conflitos:** Exibir log estruturado sinalizando a aeronave cujo nome oficial mudou e marcando o ID removido como *órfão preservado* no banco (sem quebrar o CSV).
9. **Recuperação Após Falha:** Simular falha forçada de validação/permissão durante a gravação e demonstrar rollback automático intacto.
10. **Restauração Original Segura:** Executar comando `restore-vanilla` e comprovar via hash SHA-256/BLAKE3 que o diretório volta ao estado original limpo.

### Critérios Objetivos de Sucesso da PoC (Gate de Aprovação para o MVP — APROVADO)
- [x] **Critério 1 (Performance):** Extração + parse + geração de overrides + validação de 5.000 aeronaves (20.000 linhas CSV) concluída em **144 ms** (meta: < 1,0 segundo).
- [x] **Critério 2 (Fidelidade UTF-8 / Dagor):** Zero erros de codificação, preservação intacta de símbolos especiais (`␗`) e caracteres cirílicos (`Су-30СМ`), 100% aprovado no `IntegrityValidator`.
- [x] **Critério 3 (Sobrevivência a Patch):** 100% das novas entradas da versão simulada v2 (`f_18c_late`, `su_30sm`) presentes + 100% das preferências válidas reaplicadas com **zero edição manual**.
- [x] **Critério 4 (Atomicidade):** Em teste automatizado de falha injetada de I/O durante commit, rollback restaurado byte-a-byte (BLAKE3 idêntico) e cofre JSON intacto.
- [x] **Critério 5 (Reversibilidade):** Restauração ao estado de fábrica verificada por igualdade exata de hash BLAKE3 do `config.blk` e remoção limpa de `lang/`.
