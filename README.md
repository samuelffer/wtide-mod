<div align="center">
  <img src="wtide_logo.png" alt="WTIDE Logo" width="280" />
  <h1>WTIDE — War Thunder Localization Manager</h1>
  <p>
    Lightweight, 100% offline desktop tool to customize War Thunder aircraft names and HUD markers without breaking after game updates.
  </p>
</div>

---

## How It Works

1. **Zero modification to original game files:** WTIDE reads `<WT_ROOT>/lang.vromfs.bin` in strict *read-only* mode (~250 ms, 100% offline).
2. **Survives every Steam & Gaijin update:** After a patch, WTIDE reads the updated base files from `lang.vromfs.bin` and automatically reapplies your custom names via an isolated override file (`lang/zz_wtlm_overrides.csv`) loaded last by `localization.blk`.
3. **External safe storage:** Your profiles, custom names, and backups are stored outside the War Thunder folder (`%APPDATA%\WTLM`), with JSON import/export and 1-click **Restore Default**.
4. **External & Anti-Cheat safe:** No DLL injection, no memory reading, no process hooks, and no modifications to game executables.

## Structure

- `crates/wtlm-core` — Pure Rust core engine (Steam/Gaijin detector, read-only `vromfs.bin` reader, Dagor CSV parser, integrity validator, backups, and rollback).
- `crates/wtlm-cli` — CLI utility (`detect`, `status`, `inspect-vromfs`, `poc-demo`).
- `apps/desktop` — Portable desktop app (Tauri v2 + React + TypeScript + Tailwind CSS).
- `build/` — Portable `WTIDE.exe` built automatically via GitHub Actions.

## Local Development

```bash
# Run Rust core tests
cargo test --workspace --release

# Run sandbox PoC demo
cargo run --release -p wtlm-cli -- poc-demo

# Run desktop app in dev mode
cd apps/desktop
npm install
npm run tauri dev
```

## License

All Rights Reserved — Proprietary Software © 2026 Samuel Ferreira (`samuelffer`). See [LICENSE](LICENSE).
Modification, derivative works, or unauthorized redistribution are strictly prohibited.
