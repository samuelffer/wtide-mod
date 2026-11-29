# War Thunder Localization Manager (WTLM)

Ferramenta desktop independente, leve, offline e open-source (MIT) para personalizar nomes e marcadores de aeronaves no **War Thunder** sem quebrar a localização após atualizações do jogo.

## Como funciona

1. **Zero modificação nos arquivos originais do jogo:** lê `<WT_ROOT>/lang.vromfs.bin` em modo estritamente *somente-leitura* (~150 ms, 100% offline).
2. **Sobrevive a atualizações automaticamente:** ao abrir o gerenciador após um patch da Steam ou do Gaijin Launcher, ele extrai os arquivos originais atualizados para `lang/` e reaplica suas personalizações em um arquivo separado (`lang/zz_wtlm_overrides.csv`) registrado no final do `localization.blk`.
3. **Preferências salvas fora do jogo:** seus perfis e edições ficam em JSON atômico (`%APPDATA%\WTLM`), com exportação/importação portátil e restauração limpa em 1 clique.
4. **Externo e seguro:** não injeta DLL, não lê memória, não toca em executáveis nem interage com o anti-cheat.

## Estrutura

- `crates/wtlm-core` — Motor puro em Rust (detector Steam/Gaijin, extrator *read-only* `vromfs.bin`, parser CSV Dagor, validador pré-commit, backups e rollback).
- `crates/wtlm-cli` — Interface de linha de comando (`detect`, `status`, `inspect-vromfs`, `poc-demo`).
- `apps/desktop` — Interface gráfica minimalista (Tauri v2 + React + TypeScript + Tailwind CSS Material Design 3).
- `docs/` & `plan.md` — Pesquisa técnica, arquitetura e decisões do projeto.

## Desenvolvimento local

```bash
# Testar o motor Rust
cargo test --workspace --release

# Executar a demonstração em sandbox isolado
cargo run --release -p wtlm-cli -- poc-demo

# Rodar a interface desktop (requer Visual Studio Build Tools C++ no Windows)
cd apps/desktop
npm install
npm run tauri dev
```

## Licença

MIT — veja [LICENSE](LICENSE).
