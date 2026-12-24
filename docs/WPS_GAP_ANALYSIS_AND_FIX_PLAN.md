# OpenDesk v3.6.0 vs. Latest WPS Office (2025/2026) — In-Depth Architecture, Dependency & Feature Gap Analysis

> Historical v3.6 assessment. OpenDesk now embeds WebView2 and handles window close requests. Use the [v4.4.7 comparison and measured gaps](OPENDESK_WPS_COMPARISON.md) and [current queue](AGY_ROADMAP.md) for new work.

> **Methodology (Clean-Room Engineering):** This analysis benchmarks OpenDesk v3.6.0 against the latest documented **WPS Office (2025/2026)** Windows desktop architecture, installer experience, and functional feature set using public WPS specifications combined with a full source-level, binary-level, and dependency-level audit of OpenDesk (`ArtOfficeServer.cpp`, `native-win/ui/index.html`, NSIS installers, `resource.rc`, and all 4 Rust/WASM engines: Word v0.21.0, Excel v0.20.0, Presentation v0.20.0, PDF v0.23.2). No proprietary WPS binaries or trademarked assets are reverse-engineered or copied.

---

## 1. Executive Conclusion — Why OpenDesk v3.6.0 Still Felt Behind WPS on Windows

Our deep audit of every file, dependency, binary, and Windows runtime path revealed **10 concrete root causes** that explain every issue observed on Windows and the exact gaps vs. latest WPS Office:

| # | Area | What WPS Office Does | What OpenDesk v3.6.0 Currently Does (Root Cause) | Severity |
|---|---|---|---|---|
| **1** | **Desktop Windowing & Taskbar Grouping** | Owns a **single native Win32 desktop window (`HWND`)** with its own `AppUserModelID`, its own taskbar icon, maximized startup, and single-instance IPC. Never spawns browser windows. | Launches external **`msedge.exe --app=http://127.0.0.1:47290 --window-size=1400,880`**. Windows groups it under **Microsoft Edge** in the taskbar (`Microsoft E… → 127.0.0.1 → OpenDesk…`), opens non-maximized, and `FindOpenDeskWinCb` can match a regular Edge tab titled "OpenDesk" or spawn duplicate windows. | **CRITICAL** |
| **2** | **Window `X` Close Protection** | Intercepts native Win32 `WM_CLOSE` directly in C++ and displays a centered in-app close/save confirmation dialog — never closes silently without confirmation and never shows a browser popup. | Because `msedge.exe` owns the window (not `ArtOffice.exe`), clicking the window's top-right **`X`** closes the window immediately with **no confirmation popup** (since browser `beforeunload` was removed for looking old-fashioned). | **CRITICAL** |
| **3** | **Blinking / Eye-Straining Setup Screen** | Smooth, flicker-free installer/downloader progress updates in place at 60fps without rebuilding the card. | `ensurePolling()` runs every **500ms** and executes `ov.innerHTML = '<div class="setup-card">...'` inside `renderSetupOverlay()`, while `.setup-card` has `animation: odModalIn 280ms` and bars have `.shimmer`! Every 500ms the entire setup window destroys itself and replays a 280ms fade/scale flash (**2 Hz strobing**). | **CRITICAL** |
| **4** | **Native File Open Dialog & File Explorer Open** | Runs modal `IFileOpenDialog` **on the main STA UI thread**, parented to its own foreground `HWND`, with a ComCtl32 v6 + Per-Monitor DPI v2 application manifest. | `ArtOffice.exe` has **NO `RT_MANIFEST` (ComCtl32 v6 / DPI v2)** in `resource.rc`, has **no main `HWND`** (`pfd->Show(nullptr)` runs from a background Winsock worker thread while `msedge.exe` owns foreground focus), and has no fallback browser picker or drag-and-drop file intake on the Home screen. | **CRITICAL** |
| **5** | **In-Place Application Self-Updater** | Downloads verified update to `%TEMP%`/`%LOCALAPPDATA%`, requests UAC elevation if installed in `C:\Program Files`, stops the running host process, swaps **both EXE + UI**, and **auto-relaunches** the new binary. | Downloads `ArtOffice.exe.new` directly into `$INSTDIR` (fails with **Access Denied** when installed for All Users in `C:\Program Files\OpenDesk`), and even in per-user installs **never stops or restarts the old `ArtOffice.exe` process** still bound to port `47290` — so only `index.html` refreshed while the old EXE stayed running in RAM! | **CRITICAL** |
| **6** | **SmartScreen "Unknown Publisher"** | Signed with an EV/OV Authenticode code-signing certificate from a publicly trusted CA + full `VERSIONINFO` + Microsoft Store/SmartScreen reputation. | Unsigned `.exe` (`OpenDesk-Setup.exe`, `ArtOffice.exe`) with no `RT_MANIFEST`. **Technical reality:** No code trick can bypass SmartScreen without a real publicly trusted Authenticode certificate (e.g. **SignPath Foundation [FREE for open-source]**, **Azure Trusted Signing [$9.99/mo]**, or **Microsoft Store MSIX**). | **HIGH** |
| **7** | **First-Launch Welcome & Terms Flow** | Opens full-screen (or clean centered half-screen setup card) with explicit **License / Terms ("I Agree")** checkbox before installing engines or entering the workspace. | Showed a small generic modal over the already-loaded Home screen instead of a dedicated, serious centered Welcome + Terms ("I Agree") onboarding screen before engine setup. | **HIGH** |
| **8** | **Settings UI Design & World/Indian Languages** | Serious, structured enterprise Settings dialog with **left category sidebar** (General, Appearance, Language, Files & Backup, Engine & Performance, Privacy & Security, Shortcuts, About) + **all major global & regional languages**. | Casual 2-column card grid with only **3 languages** (`EN`, `हिन्दी`, `العربية`), missing major Indian & global languages, and keyboard shortcuts awkwardly tucked inside **Help & Legal**. | **HIGH** |
| **9** | **Help & Legal Organization** | Clean separation: **Keyboard Shortcuts** belongs in **Settings → Shortcuts** (and a dedicated `?` / `Ctrl+/` overlay), while **Help & Legal** focuses on About, Support, System Diagnostics, Terms, Privacy, and Open-Source Attribution. | Keyboard Shortcuts table was placed inside `Help & Legal` alongside Diagnostics. | **MEDIUM** |
| **10** | **Office Feature Depth vs. Latest WPS (2025/2026)** | Native C++/Qt desktop binaries with multi-window/tab docking, full `.doc`/`.xls`/`.ppt` legacy binary filters, pivot charts, structured table refs, PDF form auto-fill, built-in format converters (PDF↔DOCX/XLSX/PPTX), multi-user cloud co-editing, and optional AI assistant. | Pure offline Rust/WASM engines (`Word v0.21.0`, `Excel v0.20.0`, `Presentation v0.20.0`, `PDF v0.23.2`) are already remarkably strong offline (683 Word commands, 507 Excel formulas, 180 shapes/48 transitions, local PDF OCR/signing/redaction), **but** lack: (a) native WebView2 host window, (b) drag-and-drop onto Home, (c) built-in Quick Format Converter hub (TXT/MD/CSV/HTML/PDF utilities), (d) optional local/BYOK AI helper (Ollama/LM Studio), and (e) full multi-language UI translation coverage. | **MEDIUM** |

---

## 2. Complete Dependency, Binary & Source-Code Audit of OpenDesk

### 2.1 Native Windows Host (`native-win/`)
- **Source:** `native-win/ArtOfficeServer.cpp` (2,347 lines, compiled via `x86_64-w64-mingw32-g++`, static libgcc/libstdc++).
- **Linked Win32 Libraries:** `ws2_32`, `winhttp`, `bcrypt`, `comdlg32`, `ole32`, `uuid`, `shell32`, `advapi32`.
- **Binary Size:** `dist/ArtOffice.exe` = `1.25 MB`.
- **Missing Win32 Components Identified:**
  1. **Embedded Native Chromium Window (`Microsoft.Web.WebView2`):** Currently missing! Replacing `msedge.exe --app=...` with a real Win32 `CreateWindowExW` + **`WebView2Loader.dll` (`1.0.4402.50`, ~160 KB official Microsoft redistributable)** gives OpenDesk its own true native desktop window, taskbar identity (`SetCurrentProcessExplicitAppUserModelID`), `SW_SHOWMAXIMIZED` startup, native `WM_CLOSE` interception, and modal UI-thread `IFileOpenDialog::Show(g_mainWnd)` — with automatic graceful fallback to Edge `--app` only on ancient Windows PCs lacking WebView2 Runtime.
  2. **Windows Application Manifest (`native-win/app.manifest` via `RT_MANIFEST` in `resource.rc`):** Currently missing! Adding `ComCtl32 v6.0`, `PerMonitorV2` DPI awareness, `UTF-8` activeCodePage, and Windows 10/11 `supportedOS` GUIDs fixes blurry dialogs, legacy Shell dialog glitches, and improves Windows trust/metadata signals.
  3. **Elevated / Auto-Restart Self-Updater:** Currently missing staging in `%LOCALAPPDATA%\ArtOffice\.update\`, UAC `runas` swap for `C:\Program Files\OpenDesk`, and clean process handoff/relaunch.

### 2.2 Compiled Offline Rust/WASM Engines (`dist/packages/*.zip`)
Verified in live headless Chromium (Playwright) — **all 4 engines boot cleanly with 0 `pageerror`s and support full two-way `?host=parent` (`:ready`, `:open`, `:save`, `:dirty`)**:
- **Word (`word.zip`, 42 MB):** Rust `wordcraft v0.21.0` (`egui`/`eframe` + `wordcraft-docx`/`layout`/`pdf`/`craft-proof`). 683 commands, Track Changes, Comments, Citations, Mail Merge, DOCX/ODT/RTF/TXT/HTML/PDF export.
- **Excel (`grid.zip`, 14 MB):** Rust `gridcraft v0.20.0` (`gridcraft-formula`/`dax`/`functions`/`xlsx`/`chart`/`pdf`). 507 functions (`XLOOKUP`, `LET`, `LAMBDA`, `FILTER`), PivotTables, Charts, Solver, Conditional Formatting, XLSX/XLS/CSV/ODS.
- **Presentation (`deck.zip`, 14 MB):** Rust `deckcraft v0.20.0` (`deckcraft-pptx`/`ppt`/`anim`/`render`/`pdf`). 180 shapes, 48 slide transitions, Slide Masters, Presenter View, PPTX/PPT/PDF.
- **PDF (`pdf.zip`, 47 MB):** Rust `pdfcraft v0.23.2` (`craft-pdf` + local Tesseract/OCR worker). High-DPI viewer, annotations, redaction, form filling, digital signatures, merge/split/rotate/compress, encryption, PDF/A.
- **Note on Engine Languages vs. Shell Languages:** The OpenDesk Shell UI (`index.html`) will support **20+ global & Indian languages** immediately (including full RTL for Arabic/Urdu); inside the 4 compiled Rust canvas engines, typography & Unicode text editing already support Indic/Latin/CJK/RTL scripts, while engine ribbon labels follow upstream `craft-i18n` bundles.

### 2.3 Windows Installers (`installer/windows/`)
- `ArtOfficeOnlineSetup.nsi` → `dist/OpenDesk-Setup.exe` (~728 KB, NSIS 3 Unicode, LZMA solid).
- `OpenDeskOfflineSetup.nsi` → `dist/OpenDesk-Offline-Setup.exe` (~75 MB, bundles all 4 engines).
- **Gaps to Fix in Installers:**
  - Bundle `WebView2Loader.dll` (~160 KB) alongside `ArtOffice.exe` in `$INSTDIR`.
  - Add complete NSIS `VIProductVersion` / `VIAddVersionKey` metadata (`CompanyName`, `ProductName`, `FileDescription`, `LegalCopyright`, `FileVersion`) to both installer EXEs (improves Windows file properties & SmartScreen metadata consistency).
  - Add ready-to-run `scripts/sign-windows.sh` supporting `osslsigncode` / `signtool` / **Azure Trusted Signing** / **SignPath Foundation** CI workflow (`.github/workflows/windows-sign.yml`) + document exact steps to eliminate SmartScreen "Unknown publisher".

### 2.4 Node.js Enterprise Server & Web Portal (`apps/enterprise-server/`, `scripts/serve-portal.js`)
- `npm audit`: **0 vulnerabilities** (`pdf-lib`, `pdfjs-dist` only).
- `tests/`: **22/22 tests passing** (unit, integration, installer/updater, enterprise SSO/RBAC/audit/WOPI, AppSec & shortcuts).
- Zero Node.js runtime is shipped on Windows — Windows desktop runs 100% native C++ + WebView2 + offline Rust/WASM.

---

## 3. Prioritized v4.0 Master Fix & Upgrade Plan (Ready to Execute)

### Priority 1 — True Native Win32 + WebView2 Desktop Window (Eliminates Taskbar Bugs, Sizing Bugs & Silent Close!)
1. Fetch official Microsoft `Microsoft.Web.WebView2` (`1.0.4402.50`) headers + `runtimes/win-x64/native/WebView2Loader.dll` (~160 KB).
2. Upgrade `native-win/ArtOfficeServer.cpp` into a **True Native Win32 Desktop Application**:
   - Calls `SetCurrentProcessExplicitAppUserModelID(L"OpenDesk.OfficeSuite.Desktop")` + creates a real single-instance Win32 window (`HWND g_mainWnd`) with OpenDesk's 7-size flagship `.ico` icon.
   - Launches **Maximized (Full-Screen Desktop)** by default (`SW_SHOWMAXIMIZED`), or restores cleanly centered `85%` screen size — NEVER grouped under Microsoft Edge or titled `127.0.0.1` in the taskbar!
   - **Single-Instance Guarantee:** `CreateMutexW(nullptr, TRUE, L"Local\\OpenDesk_Desktop_Mutex_v4")` + `FindWindowW(L"OpenDeskMainWindowClass", nullptr)`. Double-clicking files in File Explorer or clicking Start Menu shortcuts (`OpenDesk Word`, `Excel`, `Presentation`, `PDF`) ALWAYS focuses the **ONE** OpenDesk window and opens a new tab inside it!
   - **Native `WM_CLOSE` Interception:** Clicking the window's top-right `X` or pressing `Alt+F4` intercepts `WM_CLOSE` in C++ and opens the centered **Exit OpenDesk** confirmation modal inside the UI (when `confirmClose` is enabled or unsaved documents exist) — **never closes silently without confirmation and never shows an ugly browser popup!**
   - Graceful automatic fallback to `msedge.exe --app=... --start-maximized` ONLY if a PC does not have Microsoft Edge WebView2 Runtime installed.
3. Add `native-win/app.manifest` (`ComCtl32 v6.0`, `PerMonitorV2` DPI awareness, `UTF-8`, Windows 10/11 GUIDs) and embed it via `resource.rc`.

### Priority 2 — Bulletproof File Open / Save / Folder Dialogs + Drag-and-Drop
1. Dispatch `IFileOpenDialog` / `IFileSaveDialog` / Folder Picker directly on the **main STA UI thread** (`SendMessageW(g_mainWnd, WM_APP_DIALOG, ...)`), parented to `g_mainWnd` (true modal foreground dialog — fixes dimmed/stuck Open button and focus issues completely!).
2. Remove overly strict `FOS_FORCEFILESYSTEM` friction where appropriate by resolving shell items cleanly (`SIGDN_FILESYSPATH`) AND add clear error feedback if a virtual/cloud-only placeholder cannot be read.
3. Add **Full-Window Drag-and-Drop** (drop any `.docx`, `.xlsx`, `.pptx`, `.pdf`, `.csv`, `.txt` file from Windows File Explorer directly onto OpenDesk to open it immediately in a tab) + reliable **In-App File Input fallback** (`<input type="file">`) if a native dialog ever fails.

### Priority 3 — Zero-Blinking, Eye-Friendly First-Launch Welcome + Terms ("I Agree") + Smooth Engine Downloader
1. **Dedicated Centered Welcome & Terms ("I Agree") Screen** on first launch:
   - Clean, serious enterprise layout (half-screen centered card over full-screen backdrop) showing OpenDesk logo, version, "Proudly Made in India · Free & Open-Source Alternative to WPS Office", scrollable Terms & Privacy summary, explicit **"I have read and agree to the Terms & Conditions and Apache-2.0 License"** checkbox, and **"Agree & Continue"** button (disabled until checked!).
2. **Eliminate ALL Blinking / Flickering in Setup & Downloads:**
   - Mount the `.setup-card` DOM **once** (`dataset.mounted = '1'`).
   - On every 500ms progress poll, update **only** the numeric text, progress bar `style.width`, and orbital ring `stroke-dashoffset` in place — **zero `innerHTML` teardown, zero `odModalIn` replay, zero shimmer flashing!**
   - Fix `renderTabDownloader()` with the exact same in-place DOM patching so in-tab downloads never blink either.

### Priority 4 — Bulletproof In-Place Application + UI Self-Updater (Works in `Program Files` AND Per-User!)
1. Always download `ArtOffice.exe.new`, `WebView2Loader.dll.new`, and `index.html.new` into `%LOCALAPPDATA%\ArtOffice\.update\` (guaranteed writable).
2. Verify all SHA-256 checksums using native Windows BCrypt.
3. Test writability of `$INSTDIR`:
   - **Per-User install (`%LOCALAPPDATA%\OpenDesk`):** Atomically swap EXE + UI, spawn a clean detached restart helper that waits for the current PID to exit and launches the **new** `ArtOffice.exe`, then gracefully close the old process so the new version boots automatically!
   - **All-Users install (`C:\Program Files\OpenDesk`):** Launch an elevated (`ShellExecuteW(..., L"runas", ...)`) update helper script that waits for the old PID, copies the verified `ArtOffice.exe` + `ui\index.html` into `C:\Program Files\OpenDesk`, and relaunches the new `ArtOffice.exe` automatically!
4. Expose real version info (`exeVersion`, `uiVersion`, `installDir`, `needsElevation`) in `/api/self-update/check` so the UI clearly confirms **both** the Application Host binary and UI updated.

### Priority 5 — Serious Enterprise Settings UI + 20 Major Global & Indian Languages + Clean Help & Legal
1. **Enterprise Tabbed Settings Panel** (left vertical settings navigation inside Settings, matching WPS/VS Code/Enterprise desktop software):
   - **General & Startup** (Startup behavior, Window close confirmation, Author name & initials)
   - **Appearance & Display** (Light / Dark / High-Contrast WCAG 2.2 AA, Workspace Zoom 75–150%, Reduce Motion toggle)
   - **Language & Region** — **20 important Indian & Global languages** with native names, working UI translations, and automatic RTL switching for Arabic & Urdu:
     - **India:** English, हिन्दी (Hindi), বাংলা (Bengali), मराठी (Marathi), తెలుగు (Telugu), தமிழ் (Tamil), ગુજરાતી (Gujarati), ಕನ್ನಡ (Kannada), മലയാളം (Malayalam), ਪੰਜਾਬੀ (Punjabi), اردو (Urdu — RTL)
     - **Global:** Español (Spanish), Français (French), Deutsch (German), Português (Portuguese), العربية (Arabic — RTL), 中文 (简体 Chinese), 日本語 (Japanese), 한국어 (Korean), Русский (Russian), Bahasa Indonesia, Türkçe (Turkish)
   - **Documents & Backup** (Default Documents Folder, Auto-Backup on Save, Snapshot Retention, Local Backup Folder, Optional Cloud Backup link)
   - **Engine & Performance** (GPU WebGL2 vs WebGPU backend, Manage/Repair 4 Offline Engines)
   - **Default Apps & File Associations** (Direct shortcut to Default Apps manager)
   - **Privacy & Offline Security** (Strict Offline Mode, Zero Telemetry guarantee, Local Data Directory)
   - **Keyboard Shortcuts** (Moved OUT of Help & Legal into its own proper Settings tab + quick reference!)
2. **Clean Help & Legal Section:** Focused strictly on **About OpenDesk (Made in India · Free & Open-Source Alternative to WPS Office)**, **Terms & Conditions**, **Privacy Policy**, **Open-Source Licenses**, **SmartScreen / Publisher Verification Guide**, and **System Diagnostics (Copy / Export)**.

### Priority 6 — SmartScreen "Unknown Publisher" Actionable Roadmap & Build Readiness
- Embed full `VERSIONINFO` + `RT_MANIFEST` in `ArtOffice.exe` and `VIAddVersionKey` in both NSIS installers (`OpenDesk-Setup.exe`, `OpenDesk-Offline-Setup.exe`).
- Add `scripts/sign-windows.sh` + `.github/workflows/windows-release-sign.yml` pre-wired for **SignPath Foundation (free for open-source Apache-2.0 repos)** or **Azure Trusted Signing ($9.99/mo)** + Microsoft Defender Security Intelligence submission instructions.

---

## 4. Verification Plan After Implementing v4.0
1. Cross-compile `ArtOffice.exe` (x64 Win32 + WebView2 + `app.manifest` + `resource.res`) with `x86_64-w64-mingw32-g++` — verify **0 errors, 0 warnings** and verify PE imports (`WebView2Loader.dll`, `shobjidl`, `bcrypt`, `winhttp`).
2. Run full automated suite (`npm test`, `tests/phase1a.test.js`, `tests/enterprise-phases.test.js`, `tests/security-and-shortcuts.test.js`) + add new v4.0 tests verifying zero-blink DOM patching, 22-language i18n catalog & RTL switching, Terms "I Agree" gate, and WebView2/WM_CLOSE/Updater C++ symbols.
3. Run Playwright Chromium E2E testing on the live UI verifying:
   - Setup progress ticks do NOT recreate `.setup-card` (`same DOM node === true`, zero blinking).
   - First-launch Terms checkbox gates `"Agree & Continue"`.
   - Language switching works across Hindi, Tamil, Arabic (RTL), Urdu (RTL), Spanish, Chinese, Japanese, etc.
   - All 4 Rust engines (`word`, `grid`, `deck`, `pdf`) open files cleanly via `postMessage` and forward keyboard shortcuts.
4. Rebuild both **Online (`OpenDesk-Setup.exe`)** and **Offline (`OpenDesk-Offline-Setup.exe`)** installers with `WebView2Loader.dll` bundled, update `SHA256SUMS.json`, restart portal daemon, verify `200 OK`, and push `v4.0.0` to GitHub (`https://github.com/Harsh-singh-9326/opendesk`).
