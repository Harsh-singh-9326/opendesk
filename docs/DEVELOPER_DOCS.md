# Developer Documentation

## Architecture Overview

Windows and Tauri share the [editor shell](../native-win/ui/index.html) and load four WASM editors. The [architecture comparison](OPENDESK_WPS_COMPARISON.md) maps file handling, editor boundaries, release paths and tests. The JavaScript desktop path has its own modules and tests.

- `config/product.json` & `config/release-channels.json`: Central branding, extensions, and update channels.
- `packages/design-system/`: Unified light/dark CSS tokens, layout/component styles, and original geometric SVG icons.
- `packages/core/`: Atomic file I/O (`file-safety.js`), crash recovery & version history (`recovery.js`), settings/recent/templates (`workspace-store.js`), and local + optional encrypted cloud backup (`backup.js`).
- `packages/formats/`: Hardened pure-JS ZIP (`zip.js`), OOXML DOCX/PDF/TXT (`docx.js`), Formula + PivotTable engine (`formulas.js`), OOXML XLSX/CSV (`xlsx.js`), OOXML PPTX/SVG/PDF (`pptx.js`), and PDF manipulation (`pdf.js`).
- `packages/craft-bridge/`: Native integration layer discovering installed Rust `wordcraft`, `gridcraft`, `deckcraft`, `pdfcraft` desktop binaries, CLIs, and `--control <port>` TCP channels.
- `packages/editor-{word,grid,deck,pdf}/`: Dynamically imported UI editors isolated inside the unified shell.
- `apps/desktop/`: Hardened loopback backend server (`server/index.js`), native launcher (`server/launch.js`), Electron desktop wrapper (`electron/main.js`, `electron/preload.js`), and renderer shell (`renderer/`).
- `installer/` & `updater/`: Signed Ed25519 + SHA-256 online bootstrapper, offline packager, Windows NSIS/PowerShell scripts, Linux XDG integration, and atomic rollback updater.

## Development & Verification Commands

```bash
npm start                # Launch unified ArtOffice suite locally
npm run start:server     # Start loopback desktop API server only
npm test                 # Run unit, integration, and installer/updater E2E tests
npm run test:perf        # Run performance benchmarks
npm run verify:licenses  # Verify all npm dependencies use approved permissive licenses
npm run build:release    # Build signed CDN manifest, component ZIPs & offline bundle
```

## Building Upstream Rust Craft Binaries (Optional Native Acceleration)

The four upstream Rust 2024 workspaces live in `../extracted/{wordcraft,gridcraft,deckcraft,pdfcraft}`. On a CI or developer workstation with Rust `>= 1.95`, 20+ GB free disk space, and OS GUI dev libraries:

```bash
cargo build --release -p wordcraft -p wordcraft-cli
cargo build --release -p gridcraft -p gridcraft-cli
cargo build --release -p deckcraft -p deckcraft-cli
cargo build --release -p pdfcraft -p pdfcraft-cli
```

Place compiled binaries in `~/.artoffice/bin/` (or on `PATH`); `CraftBridge.discoverEngines()` automatically detects them and exposes them to the unified shell. See `craft-patches/UPSTREAM_RUST_ENHANCEMENTS.md` for verified upstream Rust patch specifications.
