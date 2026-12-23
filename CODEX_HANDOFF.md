# OpenDesk (`artoffice`) — Codex Handoff & Task Guide

For the current stopping point, read the newest entry in the [shared milestone log](docs/MILESTONES.md). Codex and AGY both append completed milestones and unfinished handoffs there using the [repository instructions](AGENTS.md). The dated notes below provide the original Store packaging context.

**Last Updated:** 2026-12-22  
**Repository:** `/home/ubuntu/OFFICE BASed App/artoffice` (`HEAD` at `21d12f2`, tag `v4.4.4`)  
**Microsoft Store Target Identity:**  
- **App Name:** `OpenDesk`  
- **Store ID:** `9NX1N1WR6H2G` ([https://apps.microsoft.com/detail/9NX1N1WR6H2G](https://apps.microsoft.com/detail/9NX1N1WR6H2G))  
- **Package Identity Name:** `OpenDesk.OpenDesk`  
- **Publisher:** `CN=014BF8B8-78C7-44E5-9228-BC764635E232`  
- **Publisher Display Name:** `OpenDesk`  
- **Package Family Name (PFN):** `OpenDesk.OpenDesk_5hccg0erjpnxw`  

---

## 1. What the User Asked For

1. **Microsoft Store Packaging & Certification Preparation (No Paid Certs / No Azure):**
   - Audit OpenDesk (`native-win/ArtOfficeServer.cpp`, `native-win/ui/`, `bundled-modules/`, installers, and manifests) against Microsoft Store policies and MSIX requirements.
   - Bind the MSIX manifest and assets to the exact Microsoft Partner Center identity (`OpenDesk.OpenDesk`, Publisher `CN=014BF8B8-78C7-44E5-9228-BC764635E232`) for **Store-managed digital signing**.
   - Build reproducible, free Windows SDK scripts (`makeappx.exe`, `appcert.exe` WACK), Store visual assets, certification notes, privacy policy, compatibility report, and Partner Center submission checklists under `microsoft-store/`.
   - Prepare Microsoft Partner Center Sections 1–7 (`Pricing and availability`: **Free ($0.00)**, **Public**, **Direct link only**, **No trial**, **Release ASAP**; `Properties`; `Age ratings`; `Packages`; `Store listings`; `Submission options`; `Certification notes`) and pause for final user approval before submitting.
2. **Preserve Prior Compatibility & Desktop UX Work Already in Progress:**
   - Before/alongside the Store packaging work, uncommitted compatibility, per-app file-icon, Tauri/Android bridge, and format alignment fixes were written in the workspace (summarized in `docs/COMPATIBILITY_AUDIT.md`). **Do not revert or overwrite those files.**
   - Keep **Backup & Restore locked** in the desktop UI (user explicitly instructed not to unlock it).

---

## 2. What Was Already Completed & Verified (Linux Host)

### A. Native Host & UI Changes for MSIX Compliance
- **`native-win/ArtOfficeServer.cpp`**
  - Added `IsRunningInMsixContainer()` using `GetCurrentPackageFullName` dynamically loaded from `kernel32.dll`.
  - When running inside MSIX (`WindowsApps`), disabled:
    - Runtime EXE self-update & `ShellExecuteW("runas", ...)` UAC elevation (`/api/self-update/apply`, `/api/self-update/check`).
    - Raw `HKCU\Software\Classes` registry mutations (`RegisterModuleAssociations()` is a no-op inside MSIX because Store `.msix` handles `<uap:FileTypeAssociation>` declaratively).
    - Per-machine all-users detection (`DetectAllUsersInstallW()` returns `false`).
    - Runtime external downloads (`MicrosoftEdgeWebview2Setup.exe`, `WebView2Loader.dll`, `index.html`) in `EnsureWebView2RuntimeInstalled()`, `RunNativeWebView2Window()`, and `wWinMain()`.
  - Added `"storeManaged":true/false` to `BuildStatusJson()` (`/api/status`).
- **`native-win/ui/index.html`**
  - Updated **Default Apps** (`state.sec === 'defaults'`), **Apps & Updates** (`state.sec === 'updates'`), and `checkAutoUpdateOnStartup()` to read `storeManaged`: inside Microsoft Store builds, in-app self-updater controls/prompts and raw registry Set-All actions are hidden and replaced with a clear Microsoft Store-managed notice.

### B. Microsoft Store Manifest, 51 Visual Assets & Submission Kit
- **`microsoft-store/AppxManifest.xml`** & **`installer/windows/msix/AppxManifest.xml`** (kept in sync for CI):
  - Identity: `OpenDesk.OpenDesk`, Publisher `CN=014BF8B8-78C7-44E5-9228-BC764635E232`, `Version="4.4.4.0"`, `ProcessorArchitecture="x64"`.
  - Entry point: `Executable="ArtOffice.exe"`, `opendesk.exe` `<uap5:AppExecutionAlias>`.
  - 4 declarative `<uap:FileTypeAssociation>` groups (`opendesk-word`, `opendesk-excel`, `opendesk-presentation`, `opendesk-pdf`) covering all 19 extensions (`.docx`, `.doc`, `.odt`, `.rtf`, `.txt`, `.md`, `.xlsx`, `.xls`, `.csv`, `.tsv`, `.ods`, `.gridcraft`, `.pptx`, `.ppt`, `.odp`, `.potx`, `.ppsx`, `.deckcraft`, `.pdf`).
  - Capabilities: `<Capability Name="internetClient" />` and `<rescap:Capability Name="runFullTrust" />`.
- **Visual Assets (`51` PNGs in both `microsoft-store/Assets/` and `installer/windows/msix/Assets/`):**
  - `StoreLogo` (`100`–`400`), `Square44x44Logo` (`100`–`400` + `targetsize-{16,24,32,48,256}` plated & `_altform-unplated`), `Square150x150Logo`, `Wide310x150Logo`, `Square310x310Logo`, `SplashScreen`, and `File{Word,Excel,Presentation,Pdf}Logo`.
- **Scripts & Partner Center Docs (`microsoft-store/`):**
  - `microsoft-store/build-msix.ps1` — Stages `ArtOffice.exe`, all 5 `OpenDesk*.exe` redirectors, `WebView2Loader.dll`, `ui/`, `Assets/`, `AppxManifest.xml`, and `bundled-modules/` into `output\staging`, then builds **unsigned** `microsoft-store\output\OpenDesk_4.4.4.0_x64.msix` using free Windows SDK `makeappx.exe` (plus `-SignLocalDev` for local test sideloading only — **never** upload a local-dev-signed `.msix` to Partner Center).
  - `microsoft-store/validate-msix.ps1` — Checks manifest XML/identity/24 required assets, runs `makeappx unpack`, and supports `-RunInstallTest` and `-RunWack` (`appcert.exe`).
  - `microsoft-store/store-listing.md` — Copy-paste Store Listing & Sections 1–5 values (`Free`, `Public`, `Direct link only`, IARC `3+`, descriptions, features, keywords, system requirements).
  - `microsoft-store/certification-notes.md` — `runFullTrust` capability justification + step-by-step reviewer test plan.
  - `microsoft-store/privacy-policy.md` — Store privacy policy verified against code.
  - `microsoft-store/compatibility-report.md` — Full MSIX / Store Policy compatibility audit.
  - `microsoft-store/submission-checklist.md` — Step-by-step manual Partner Center upload checklist.
  - `microsoft-store/CHANGELOG.md`, `microsoft-store/README.md`, `microsoft-store/output/.gitkeep`.
- **Documentation & Tests:**
  - Updated root `README.md` with Store build/validation instructions and clarified Store-managed vs standalone signing.
  - Added regression test `'Microsoft Store MSIX packaging, Store identity, and runtime guards stay wired'` in `tests/v4-desktop-ux.test.js`.

### C. Pre-Existing Uncommitted Changes in Workspace (Preserve & Review Before Commit)
- Per-editor file icons, compatibility matrix & audit report: `docs/COMPATIBILITY_AUDIT.md`, `assets/file-icons/`, `tests/unit/shell-compatibility.test.js`, `tests/android_manifest.py`, `packages/formats/ooxml.js`.
- Related uncommitted edits in: `.github/workflows/ci.yml`, `apps/desktop-tauri/src-tauri/tauri.conf.json`, `apps/desktop/*`, `installer/windows/*.nsi`, `native-win/launcher.rc`, `native-win/ui/android-bridge.js`, `packages/editor-grid/index.js`, `packages/formats/{docx,formulas,pptx,xlsx}.js`, `scripts/patch-android-project.py`.

### D. Checks Verified After Final Edits (On Linux)
- `bash scripts/build-windows-launchers.sh` → Cross-compiled `dist/ArtOffice.exe` (`1.4M`) and `OpenDesk.exe`, `OpenDesk Word.exe`, `OpenDesk Excel.exe`, `OpenDesk Presentation.exe`, `OpenDesk PDF.exe` (`exit 0`).
- XML & Asset validation → `microsoft-store/AppxManifest.xml` & `installer/windows/msix/AppxManifest.xml` parsed cleanly; all `51` PNGs verified in both `Assets/` folders; PowerShell brace/paren checks clean.
- `node --test tests/unit/*.test.js tests/v4-desktop-ux.test.js tests/security-and-shortcuts.test.js tests/enterprise-phases.test.js tests/phase1a.test.js tests/installer-updater/*.test.js` → **40/40 passed** (9 suites, 0 skipped, 0 failed).
- `node --test tests/integration/desktop-server.test.js` → **1/1 passed**.
- `python3 tests/android_manifest.py` → `exit 0`.
- `npm run verify:licenses` → **9/9 packages APPROVED**.

---

## 3. What Was NOT Done Here (Requires Windows SDK / Browser Auth / Follow-Up)

1. **No `.msix` archive exists yet (`dist/` or `microsoft-store/output/`)** and **Windows App Certification Kit (WACK) did NOT run**, because this machine is headless Linux without Windows SDK (`makeappx.exe`, `appcert.exe`).
2. **Microsoft Partner Center portal (`9NX1N1WR6H2G`) was NOT edited directly**, because this headless Linux CLI has no browser or authenticated Microsoft developer session.
3. **Uncommitted changes have NOT been staged/committed/pushed yet.**
4. **P0 compatibility items listed in `docs/COMPATIBILITY_AUDIT.md`** (native Android `ACTION_CREATE_DOCUMENT` device tests, verifying packaged WASM modules preserve complex `.docx`/`.xlsx`/`.pptx`/`.pdf` fixtures rather than only Node JS codecs, and pinning bundled module versions/CI release-tag races) remain open for follow-up.

---

## 4. Instructions for Codex (Exact Next Tasks)

When resuming work in `/home/ubuntu/OFFICE BASed App/artoffice`, follow these steps strictly:

1. **Build & Validate the Real `.msix` on Windows (or Windows GitHub Actions):**
   - Ensure `dist\ArtOffice.exe`, all 5 `dist\OpenDesk*.exe` files, `native-win\webview2\WebView2Loader.dll`, and `bundled-modules\{word,grid,deck,pdf}` exist locally on Windows (note: `bundled-modules\` is gitignored — run `node scripts/download-modules.js` or copy offline modules before building so the `.msix` works 100% offline).
   - Build the **unsigned** Store `.msix`:
     ```powershell
     powershell -ExecutionPolicy Bypass -File .\microsoft-store\build-msix.ps1
     ```
     Confirm output exists at `microsoft-store\output\OpenDesk_4.4.4.0_x64.msix` (do **not** run `-SignLocalDev` on the file uploaded to Partner Center).
   - For local testing & WACK verification on Windows:
     ```powershell
     powershell -ExecutionPolicy Bypass -File .\microsoft-store\build-msix.ps1 -SignLocalDev
     powershell -ExecutionPolicy Bypass -File .\microsoft-store\validate-msix.ps1 -RunInstallTest -RunWack
     ```
   - Fix any WACK failure reported in `%TEMP%` or `validate-msix.ps1` output (e.g., binary flags, manifest fields, icon assets, clean uninstall, or `IsRunningInMsixContainer()` behavior).

2. **Run Real Windows Runtime Smoke QA on the Installed MSIX App:**
   - Launch installed `OpenDesk` from Start Menu and confirm:
     - Single window, visible native Minimize/Maximize/Close controls, zero duplicate windows.
     - **Open Local File** works across `Downloads`, `Documents`, `Desktop` (and displays helpful OneDrive cloud-placeholder message if offline Win32 error 362 occurs).
     - `.docx`, `.xlsx`, `.pptx`, `.pdf` open in tabs, **Split View** works on right-click, **Settings -> Default Apps** and **Apps & Updates** display Store-managed status without raw HKCU edits or self-updater popups, and **Backup & Restore remains locked**.
     - Clean uninstall removes package cleanly.

3. **Review & Cleanly Land Uncommitted Work + Address Audit P0s (If Targeted for Release):**
   - Run `git status -s` and inspect the uncommitted diff across `packages/formats/*`, `apps/desktop*`, `native-win/*`, `installer/windows/*.nsi`, `.github/workflows/ci.yml`, `docs/COMPATIBILITY_AUDIT.md`, and `microsoft-store/`.
   - Check `docs/COMPATIBILITY_AUDIT.md` P0 items (WASM fixture round-trip verification vs JS format codecs, Android `ACTION_CREATE_DOCUMENT` device test, `.github/workflows/publish-release.yml` release-creation ordering with Android APK workflow) before tagging a new release.
   - Do **not** commit binary outputs inside `microsoft-store/output/*.msix` if large/gitignored, and **do not** push or tag a public release until tests pass and user approves.
   - Ensure the Privacy Policy URL used in Partner Center (`https://github.com/Harsh-singh-9326/opendesk/blob/main/microsoft-store/privacy-policy.md` or `https://opendeskapp.in/privacy`) actually resolves publicly (`HTTP 200`) once committed/pushed.

4. **Complete Partner Center Submission (`9NX1N1WR6H2G`) With User Confirmation:**
   - If browser automation is available and the user signs in: navigate `https://partner.microsoft.com/dashboard` → **OpenDesk (`9NX1N1WR6H2G`)** → complete Sections 1–7 strictly from `microsoft-store/store-listing.md`, `microsoft-store/certification-notes.md`, and `microsoft-store/submission-checklist.md`.
   - Enforce exact user settings:
     - **Pricing:** Free (`$0.00`), Free trial: None.
     - **Visibility:** Public → **Direct link only**.
     - **Package:** Upload unsigned `microsoft-store\output\OpenDesk_4.4.4.0_x64.msix`.
     - **Restricted capability:** Declare `runFullTrust` with the exact justification in `microsoft-store/certification-notes.md`.
   - Capture real `1366x768+` screenshots of the running app if Partner Center still needs screenshots uploaded.
   - **Never click final Submit without explicit user confirmation**, and never purchase paid certificates, Azure accounts, or third-party services.

---

## 5. Copy-Paste Prompt to Give Codex

> Read `CODEX_HANDOFF.md`, `microsoft-store/compatibility-report.md`, `microsoft-store/submission-checklist.md`, and `docs/COMPATIBILITY_AUDIT.md` in `/home/ubuntu/OFFICE BASed App/artoffice`.  
> Preserve all existing uncommitted work and keep Backup & Restore locked.  
> Complete the remaining steps from `CODEX_HANDOFF.md`: verify all tests pass, review/commit the clean Store + compatibility changes (keeping `microsoft-store/privacy-policy.md` live), build and validate `microsoft-store\output\OpenDesk_4.4.4.0_x64.msix` on Windows using `microsoft-store\build-msix.ps1` and `microsoft-store\validate-msix.ps1 -RunInstallTest -RunWack`, fix any WACK or runtime issues found, and prepare/verify everything for Microsoft Partner Center submission (`9NX1N1WR6H2G`, Free, Public, Direct link only, unsigned MSIX for Store-managed signing) — asking for my final approval before submitting.
