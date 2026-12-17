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

## Downloads

Official Windows installers (`OpenDesk-Setup.exe` and `OpenDesk-Offline-Setup.exe`) are published on the [GitHub Releases page](https://github.com/Harsh-singh-9326/opendesk/releases).

> **Code Signing:** Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org). See our full [Code Signing Policy](docs/CODE_SIGNING_POLICY.md) and [Privacy Policy](PRIVACY.md).

## License & Governance

Licensed under the [Apache License 2.0](LICENSE). See [THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md), [PRIVACY.md](PRIVACY.md), [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and [SECURITY.md](SECURITY.md).
