<p align="center">
  <img src="assets/opendesk-app-logo.png" alt="OpenDesk Logo" width="112" />
</p>

<h1 align="center">OpenDesk Suite</h1>
<p align="center">
  <strong>A Free, Open-Source, Local-First Alternative to WPS Office — Proudly Made in India</strong><br/>
  Word · Excel · Presentation · PDF (+ Local OCR) unified inside one fast native desktop suite.
</p>

---

## Highlights

- **4 Full Office Modules in One Window:** Word (`DOCX`/`ODT`/`RTF`/`TXT`/`PDF`), Excel (`XLSX`/`XLS`/`CSV`/`ODS`, 507 formulas, PivotTables, Charts), Presentation (`PPTX`/`ODP`, transitions, Presenter View), and PDF Studio (Viewer, Local OCR, Annotate, Merge/Split, Sign, Forms, Encrypt).
- **100% Free & Open-Source (Apache-2.0):** Zero subscriptions, zero ads, zero telemetry, and zero mandatory paid AI paywalls.
- **Pure Native 64-bit C++ Windows Host (`native-win/`):** Zero Node.js runtime on Windows, `<15 ms` host startup, native Win32 Open/Save/Folder dialogs, atomic saves (`MoveFileExW`), automatic local SHA-256 versioned backups, and Windows Default Apps registry integration.
- **WPS-Style Installers (`installer/windows/`):**
  - Lightweight Online Installer (`~686 KB`) with auto-starting animated offline engine setup.
  - Full 4-App Offline Installer (`~75 MB`) for air-gapped environments.
  - Supports **All Users (Program Files — Admin)** and **Current User Only (`%LOCALAPPDATA%` — no Admin)**, custom install folder, default file associations, and feedback uninstaller.
- **Global & Accessible:** English, Hindi (`हिन्दी`), Arabic (`العربية` RTL), WCAG 2.2 AA High-Contrast theme, Light/Dark modes, zoom (`75%–150%`), and responsive phone bottom bar.
- **Optional Self-Hosted Enterprise Server (`apps/enterprise-server/`):** RFC 6238 TOTP 2FA, SAML 2.0 / OIDC / LDAP SSO, RBAC, tamper-evident SHA-256 hash-chained audit logs, offline-first sync with conflict resolution, Collabora WOPI host, Admin Dashboard, Prometheus metrics, Docker Compose, Kubernetes Helm chart, and sandboxed Plugin SDK (`packages/plugin-sdk/`).

## Android display and editing

Open **Settings → Appearance & Display → Workspace Interface Scale** to change the size of the interface. On Android (`v4.6.0+`), all 4 productivity modules run **touch-native Material 3 workspaces** powered by crisp **Lucide SVG iconography** (zero emoji buttons) and open-source OOXML/PDF engines, while Windows/Linux desktop preserves the native Rust/WebGL desktop editors:

- Tap the menu button or swipe inward from the left edge to open files, switch documents, or export a copy.
- **PDF Pro (`PDF.js` + `pdf-lib`):** Vertical continuous or paged horizontal swipe, Fit/Full zoom, pinch-to-zoom, Light/Sepia/Night reading themes, clickable links, selectable text popup (Copy/Highlight/Underline/Strike), Squiggly, smooth Ink & translucent Marker, Shapes (Box/Oval/Line/Arrow), Text Box, Sticky Notes, Vector Stamps, Reusable Signature Library, Search, Outline, Comments list, Undo/Redo, and Page Organizer (Rotate CW/CCW, Duplicate, Insert Blank/Image page, Watermark & Page Numbers, Extract Selected, Merge PDFs).
- **Spreadsheet Pro (`fflate` + Excel engine):** Native Android Gboard formula bar (`50+` formulas, `SUM`/`AVERAGE`/`XLOOKUP`/`IF`/`PMT`), multi-cell range selection with floating `Sum / Avg / Count` pill, multi-sheet tabs, currency/percent/number formats, Merge, Freeze Row 1, Sort A–Z/Z–A, Filter, Chart generator, PivotTable builder, and real `.xlsx` / `.csv` saves.
- **Word Writer (`docx-preview` + `docx` + `marked`/`turndown`):** Native Android typing/selection, Reflow vs Print Page toggle, Sepia/Night paper modes, Paragraph styles, Headings outline, Lists, Tables (`+Row`/`+Col`), Image picker, Find & Replace, Page Setup headers/footers, and `.docx` / `.md` exports.
- **Slides Studio (`fflate` + `PptxGenJS`):** Full-width 16:9 touch stage, direct drag & resize handles, Text/Shape/Image/Table/Chart insertion, Color Themes, Speaker Notes, Slide filmstrip, Fullscreen Theater Present mode with swipe & laser pointer, and `.pptx` / `.svg` exports.
- **Save** stores an editable local copy. Use **Export / Save a copy to device…** to select an Android destination. The original file stays unchanged.

See the [Android UI/UX Revamp Report](docs/UI_UX_REVAMP.md) and [Android preview verification](docs/ANDROID_QA.md) for architecture, screenshots, and tested workflows. The [Windows emulator guide](tests/android/README.md) covers the x86_64 preview.

## Continuing development

Codex and AGY read the [shared milestone log](docs/MILESTONES.md) before starting or resuming work and append an entry whenever they complete a milestone or hand off unfinished work. See the [repository instructions](AGENTS.md).

Start with the [v4.4.7 comparison with WPS](docs/OPENDESK_WPS_COMPARISON.md) for the four editor tests, phone screenshots, known gaps and proposed architecture changes. The [AGY roadmap](docs/AGY_ROADMAP.md) assigns work and lists release checks. The [recorded results](docs/evidence/v4.4.7/results.json) identify the exact editor files tested.

## Repository Layout

```text
├── apps/
│   ├── desktop/              # Local server & shared web modules
│   ├── desktop-tauri/        # Tauri v2 cross-platform shell (Linux / macOS / Windows)
│   └── enterprise-server/    # Self-hosted Enterprise Server (2FA, SSO, RBAC, Audit, Sync, WOPI)
├── assets/                   # Flagship OpenDesk app logo (512px PNG)
├── deploy/
│   ├── docker/               # Dockerfile, docker-compose.yml, Prometheus, backup/restore scripts
│   └── helm/opendesk/        # Production Kubernetes Helm chart
├── docs/                     # Architecture, OpenAPI 3.1 spec, Security, Licenses, User & Dev Guides
├── installer/windows/        # NSIS Online & Offline installers, 7-size .ico, wizard BMP banners
├── native-win/               # Pure 64-bit C++ Win32 host (ArtOfficeServer.cpp) & Unified UI
├── packages/                 # Shared engines, file safety, backup, design system & Plugin SDK
├── scripts/                  # Engine rebranders, icon generator, release portal & license verifier
└── tests/                    # Unit, integration, installer/updater, Phase 1A & Enterprise E2E tests
```

## Build & Test

```bash
# Install Node dependencies (used for tests, Enterprise Server & release scripts)
npm install

# Run all automated tests (Unit, Integration, Installer/Updater, Phase 1A & Enterprise E2E)
npm test
node --test tests/phase1a.test.js tests/enterprise-phases.test.js

# Verify third-party dependency licenses
npm run verify:licenses

# Generate flagship multi-size Windows icon & NSIS wizard banners
python3 scripts/generate-opendesk-icon.py

# Cross-compile native 64-bit Windows host & NSIS Online Installer (Ubuntu/Linux with MinGW-w64 & NSIS)
x86_64-w64-mingw32-windres native-win/resource.rc -O coff -o native-win/resource.res
x86_64-w64-mingw32-g++ -std=c++17 -O2 -Wall -Wextra -mwindows -municode -static \
  native-win/ArtOfficeServer.cpp native-win/resource.res -o dist/ArtOffice.exe \
  -lws2_32 -lwinhttp -lbcrypt -lshell32 -lole32 -lcomdlg32 -ladvapi32
makensis -V2 installer/windows/ArtOfficeOnlineSetup.nsi
```

## Downloads & Microsoft Store Distribution

Official Windows installers (`OpenDesk-Setup.exe` and `OpenDesk-Offline-Setup.exe`) and Android APK (`OpenDesk-Android.apk`) are published on the [GitHub Releases page](https://github.com/Harsh-singh-9326/opendesk/releases).

The `microsoft-store/` directory contains the full Microsoft Store (`OpenDesk.OpenDesk`, Store ID `9NX1N1WR6H2G`) MSIX packaging, validation, and Partner Center submission kit:

- **Store Identity:** Package Identity `OpenDesk.OpenDesk`, Publisher `CN=014BF8B8-78C7-44E5-9228-BC764635E232`, Package Family Name `OpenDesk.OpenDesk_5hccg0erjpnxw`, Store URL [`apps.microsoft.com/detail/9NX1N1WR6H2G`](https://apps.microsoft.com/detail/9NX1N1WR6H2G).
- **Packaging Architecture:** MSIX containerised Win32 desktop host (`ArtOffice.exe`) bundling WebView2 UI, `WebView2Loader.dll`, 5 per-app `.exe` redirectors, offline document modules (`bundled-modules/`), declarative `<uap:FileTypeAssociation>` handlers, and `runFullTrust`. Inside MSIX (`IsRunningInMsixContainer()` via `GetCurrentPackageFullName`), raw `HKCU\Software\Classes` registry writes, runtime WebView2/UI network downloads, and in-place self-updates/elevation are disabled so Microsoft Store handles signing, installation, upgrades, and integrity.
- **Build & Validate on Windows (Free Windows SDK `makeappx.exe` & `appcert.exe`):**
  ```powershell
  .\microsoft-store\build-msix.ps1
  .\microsoft-store\validate-msix.ps1 -RunInstallTest -RunWack
  ```
- **Security & Limitations:** `http://127.0.0.1:47290` local API enforces strict loopback binding and a per-session `X-OpenDesk-Token`. Store-distributed `.msix` targets Windows 10/11 `x64` and is signed automatically by Microsoft Store upon certification (do **not** run `-SignLocalDev` on the package uploaded to Partner Center). See [`microsoft-store/README.md`](microsoft-store/README.md), [`microsoft-store/compatibility-report.md`](microsoft-store/compatibility-report.md), and [`microsoft-store/submission-checklist.md`](microsoft-store/submission-checklist.md) for full details and step-by-step Partner Center instructions.

> **Code Signing:** Microsoft Store distributes the MSIX package with **Store-managed digital signing** (no paid certificate required). Standalone GitHub Release installers (`OpenDesk-Setup.exe`) remain unsigned unless signed via release CI. See [`docs/CODE_SIGNING_POLICY.md`](docs/CODE_SIGNING_POLICY.md) and [`PRIVACY.md`](PRIVACY.md).

## License & Governance

Licensed under the [Apache License 2.0](LICENSE). See [THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md), [PRIVACY.md](PRIVACY.md), [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and [SECURITY.md](SECURITY.md).
