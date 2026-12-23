# OpenDesk — Microsoft Store & MSIX Compatibility Audit Report

**Evaluated Target:** OpenDesk v4.4.4 (`native-win/ArtOfficeServer.cpp`, `OpenDeskLauncher.cpp`, `native-win/ui/`, `bundled-modules/`)  
**Target Identity:** `OpenDesk.OpenDesk` · Publisher `CN=014BF8B8-78C7-44E5-9228-BC764635E232` · PFN `OpenDesk.OpenDesk_5hccg0erjpnxw` · Store ID `9NX1N1WR6H2G`

---

## 1. Architecture & System Component Inventory

| Component | Purpose | MSIX Compatibility | Handling / Modification Made |
|---|---|---|---|
| `ArtOffice.exe` | Native 64-bit C++ Win32 GUI host (`OpenDeskMainWindowClass`), Winsock2 loopback server (`127.0.0.1:47290–47390`), WebView2 controller, COM Open/Save dialogs | **Compatible (`runFullTrust`)** | Primary `<Application Executable="ArtOffice.exe">` entry point; added `IsRunningInMsixContainer()` runtime detection |
| `OpenDesk*.exe` (5 redirectors) | Per-app Win32 Explorer / SendTo stubs (`OpenDesk.exe`, `OpenDesk Word.exe`, `OpenDesk Excel.exe`, `OpenDesk Presentation.exe`, `OpenDesk PDF.exe`) | **Compatible** (staged inside MSIX root) | Retained in package root; primary Store entry point uses `ArtOffice.exe` + `opendesk.exe` execution alias for clean WACK launch telemetry |
| `WebView2Loader.dll` | Microsoft Edge WebView2 SDK loader (`native-win/webview2/`) | **Compatible** | Bundled side-by-side inside MSIX root; Store runtime downloader fallback disabled inside MSIX |
| Microsoft Edge WebView2 Runtime | Browser rendering engine inside Win32 HWND | **Pre-installed on Win 11 / Modern Win 10** | Uses system Evergreen WebView2 Runtime; falls back cleanly to system Edge `--app` if absent without downloading `.exe` installers |
| `bundled-modules/{word,grid,deck,pdf}` | Compiled Rust/egui/wgpu WebAssembly office engines + local ONNX OCR models | **Compatible** (Static assets + WASM) | Bundled directly under `modules\` inside MSIX (`build-msix.ps1`) so Store builds require zero runtime engine downloads |
| `%LOCALAPPDATA%\ArtOffice` | `settings.ini`, `recent.tsv`, `opendesk.log`, `webview2-data`, optional plugins/backups | **Compatible** (MSIX per-user LocalAppData redirection) | Unchanged; automatically isolated per Windows user & cleaned up properly on MSIX uninstall |
| Kernel drivers / NT Services / Printers | None (`0` `.sys` drivers, `0` Windows Services, `0` custom printer drivers) | **Clean — No Drivers or Services** | Printing uses WebView2/Browser/PDF print pipeline; no spooler or printer driver hooks |

---

## 2. Certification Blockers Identified & Resolved

1. **BLOCKER RESOLVED — In-App Self-Updater & `runas` Elevation (Store Policy 10.2.3):**
   - *Previous behavior:* `ArtOfficeServer.cpp` `/api/self-update/apply` downloaded `ArtOffice.exe` and `index.html`, then spawned elevated `cmd.exe` (`ShellExecuteW("runas", ...)`) to overwrite `$INSTDIR`.
   - *Fix applied:* `IsRunningInMsixContainer()` (`GetCurrentPackageFullName`) disables `/api/self-update/apply`, reports `storeManaged: true` on `/api/status` & `/api/self-update/check`, and hides self-update download prompts in `native-win/ui/index.html`.
2. **BLOCKER RESOLVED — Runtime `MicrosoftEdgeWebview2Setup.exe` Bootstrapper (Store Policy 10.2.3):**
   - *Previous behavior:* `EnsureWebView2RuntimeInstalled()` downloaded Microsoft's bootstrapper `.exe` to `%TEMP%` and executed `/silent /install` if WebView2 registry keys were absent.
   - *Fix applied:* Inside MSIX (`IsRunningInMsixContainer()`), external `.exe` and `.dll` downloads (`MicrosoftEdgeWebview2Setup.exe`, `WebView2Loader.dll`, `index.html`) are bypassed cleanly.
3. **BLOCKER RESOLVED — Registry Association Conflicts (Store Policy 10.2.1):**
   - *Previous behavior:* `RegisterModuleAssociations()` wrote raw `HKCU\Software\Classes\*` and `Software\RegisteredApplications` keys, and the old `installer/windows/msix/AppxManifest.xml` declared zero `<uap:FileTypeAssociation>` entries and used the wrong publisher (`CN=SignPath Foundation` / `CN=OpenDesk Contributors`).
   - *Fix applied:* Both `microsoft-store/AppxManifest.xml` and `installer/windows/msix/AppxManifest.xml` now use the exact Partner Center identity (`OpenDesk.OpenDesk`, `CN=014BF8B8-78C7-44E5-9228-BC764635E232`), declare all 19 supported extensions across 4 `<uap:FileTypeAssociation>` blocks, and disable raw HKCU class writes inside MSIX.
4. **BLOCKER RESOLVED — Missing Visual Asset Scale Variants (WACK Tile & Logo Validation):**
   - *Previous behavior:* Only 3 bare PNG files (`StoreLogo.png`, `Square150x150Logo.png`, `Square44x44Logo.png`) existed.
   - *Fix applied:* Generated **51 PNG assets** covering `scale-100`, `scale-125`, `scale-150`, `scale-200`, `scale-400`, taskbar `targetsize-{16,24,32,48,256}` (plated + `_altform-unplated`), `Wide310x150Logo`, `Square310x310Logo`, `SplashScreen`, and per-format `File*Logo` icons.

---

## 3. Remaining Compatibility Limitations & Operational Notes

- **Windows 10/11 Host Required to Run `makeappx.exe` & WACK:** Because development & security auditing ran on Ubuntu Linux (`x86_64-w64-mingw32-g++` cross-compile), `.msix` packing (`makeappx.exe`) and Windows App Certification Kit (`appcert.exe`) validation MUST execute on a Windows 10/11 machine (or Windows GitHub Actions runner) using `microsoft-store\build-msix.ps1` and `microsoft-store\validate-msix.ps1`.
- **Single-User Per-Session Architecture (RDP / Multi-User Safe):** Uses `Local\OpenDesk_SingleInstance_Mutex_v4` (session-scoped, NOT `Global\`) and scans ports `47290–47390` with `SO_EXCLUSIVEADDRUSE`, preventing cross-user collisions in Windows Remote Desktop / Fast User Switching environments.
- **Enterprise / Cloud HTTP Default Notice:** Optional Cloud Backup / Enterprise URLs in legacy defaults point to `http://103.135.121.152:8080` / `:8082`; these features are disabled by default (requiring explicit user sign-in/URL entry) and blocked when **Strict Offline Mode** is enabled. Store submission does not require or activate them during review.
- **Architecture Support:** Currently targets `x64` (`ProcessorArchitecture="x64"`). ARM64 native compilation is a future backlog item (Windows 11 on ARM runs `x64` MSIX via Prism emulation).
