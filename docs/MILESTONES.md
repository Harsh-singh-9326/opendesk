# OpenDesk shared milestone log

Codex and AGY read from the bottom for the latest handoff and append entries in chronological order. For scope and acceptance checks, use the [roadmap](AGY_ROADMAP.md). The [repository instructions](../AGENTS.md) apply to both agents.

## Entry format

```text
### YYYY-MM-DD HH:MM UTC — Codex or AGY — Task and status

Outcome and decisions:
Files or artifact:
Checks run and results (include platform):
Open issues or blockers:
Next action:
```

## History

### 2026-12-22 — Codex — Architecture and feature roadmap completed

Added the [roadmap](AGY_ROADMAP.md) against the v4.4.4 working tree at 21d12f2. The previous Linux run passed all 41 Node tests, the Android manifest generator check and license verification. No MSIX was present in the Store output directory. Windows install and WACK results, physical Android export and packaged-editor fidelity checks remain open.

### 2026-12-22 — Codex — Shared handoff established

Added the common read-and-write instructions to AGENTS.md and linked this log from the README, Codex handoff and AGY roadmap. Verified that all four entry points resolve to this file and that its links resolve in the checkout. This milestone changed documentation only.

**Next action for AGY or Codex.** Claim release work item 1. In `microsoft-store/build-msix.ps1`, scope the version update to the manifest Identity element. Stage a different package version and check that both Windows target version attributes keep their original values. Record the result here before continuing to the remaining packaging checks.

### 2026-12-22 20:20 UTC — Codex — Manifest staging fix verified

Changed the Store builder to set only Identity.Version through XML and require the redirectors when copying. Ran the actual PowerShell builder on Linux with `-StageOnly -Version 4.4.5.0`. An XML comparison against the source confirmed the only changed attribute was the package version. MinVersion stayed 10.0.17763.0 and MaxVersionTested stayed 10.0.26100.0. All six Node performance workloads completed. Next checks are unpacked offline payload verification and browser editor round trips.

### 2026-12-22 20:23 UTC — Codex — Four staged editors exercised in Chromium

Loaded each staged WASM engine in Chromium 159 over loopback using its same-origin host iframe. Sent real files through the open message, used Ctrl+S and independently parsed each returned file. DOCX retained an inserted text marker, original paragraph and table cell (python-docx). XLSX retained an edited numeric cell, original input and cross-sheet formula (openpyxl). PPTX preserved a text shape and speaker notes (python-pptx). PDF preserved both pages and their text (pypdf). All four emitted a save and no page errors. Slide and PDF checks covered open/save only. Advanced objects and full layout fidelity still need fixtures. The 41 Node tests, Android generator check and nine license checks also passed on Linux. Next action is package validation.

### 2026-12-22 20:25 UTC — Codex — Unsigned MSIX built and unpacked

Updated both AppxManifest.xml copies to use the SDK-defined uap5 execution alias. Added shared staging/unpack payload validation, missing-package and SDK failure handling, a temporary-fixture PowerShell regression in CI, and pinned archive checksums in the Store README. Ran `pwsh -File tests/store-staging.ps1` on Linux. The valid fixture passed, and removing a launcher, referenced JS or WASM correctly failed validation. The four local archive digests matched the recorded pins.

Built with Microsoft msix-packaging revision 25a65f5c on Linux, using PowerShell staging, `makemsix pack` and unsigned-package `makemsix unpack -ss`. Compared SHA-256 for all 151 staged payload files against their unpacked counterparts. The artifact is `microsoft-store/output/OpenDesk_4.4.4.0_x64.msix`, 129394604 bytes, SHA-256 `60a405316664eec3abe48579553680ce065e34e8600c460bf835d91e9f01f1ea`.

Additional Chromium checks passed. Clicking New Slide produced a two-slide PPTX with the original shape and notes intact. Ctrl+M did not add a slide in the tested canvas focus state. A two-page PDF retained its populated AcroForm field on save. Advanced objects and visual fidelity remain open.

**Next action.** Install a locally signed test copy on Windows, exercise file activation and offline launch, and collect the WACK report. This Linux run had no Windows runtime or attached Android device. The MSIX is an unsigned QA artifact. Physical Android provider tests, broader editor fixtures and Store submission are still pending.

### 2026-12-23 01:42 UTC — Codex — Android PDF and navigation fix in local QA

The reported PDF clipping reproduced on a 360 px Chromium touch viewport. The previous shell showed an 810 px editor with a 225 px horizontal offset. Its desktop panels consumed the visible width. The left menu button opened in emulation, but swiping inward had no handler.

Updated `native-win/ui/index.html`, added `native-win/ui/android-pdf.js` and included offline PDF.js assets via `scripts/patch-android-project.py` and Android CI. Android opens existing PDFs in a width-fitting viewer. Edit PDF uses the full engine. The reader and home menu opened by tap and the reader responded to swipe-open and swipe-close. Tested a three-page PDF with portrait and landscape pages. Found and corrected a page jump on rotation during QA. All 41 Node tests and the Android manifest generator test passed on Linux. Next checks cover the packaged build, high-density editors, pinch zoom and additional narrow layouts.

### 2026-12-23 01:50 UTC — Codex — Touch and rotation regressions verified

Added `tests/ui/android_reader.py` for Chromium with Playwright and the local PDF.js package. It passed with a generated two-page PDF opened via the Android intent bridge. The separate mixed-orientation fixture stayed on page two through 780, 320, 390, 820, 1180 and 360 px widths. Every viewport had equal scroll and client width at Fit. A two-finger pinch reached 191%, Fit restored 100%, and the last page and close controls worked. Browse, Settings, Templates, Recent, Help and Extensions fit at 320 px. Android editor density was corrected in the embedded window and the full PDF editor accepted a left-edge swipe. Next action is to finish packaging and verify the ARM64 preview and its contents.

### 2026-12-23 01:54 UTC — Codex — Android ARM64 preview packaged and checked

Built `dist/OpenDesk-Preview-Android-arm64.apk` (153,771,089 bytes, SHA-256 `276edf9c7aa6b89c4cc08fe58807534a58c0388f84b9388e77a49360d57fa194`). The isolated build uses the preview label and `org.opendesk.suite.preview` so it installs alongside the existing app with separate storage. The debug signature verified with apksigner. Checked the package identity, ABI, ZIP integrity, native library and embedded shell, Android bridge, PDF reader, PDF.js worker, four editor engines and OCR worker. The delivered copy matches the build. No release was published.

All 41 Node tests, Android manifest check, Playwright reader test and Git whitespace check passed. Touch emulation also passed reader → PDF Studio → reader and tab restore with a three-page fixture. Screenshots are in `dist/Android-PDF.png`, `dist/Android-landscape.png` and `dist/Android-menu.png`. The full editor toolbar remains small in portrait. Updated [roadmap item 4](AGY_ROADMAP.md) with the remaining phone checks.

**Next action.** With an ARM64 Android device, verify offline opening from Files, system gestures, safe areas and export through the native picker. No physical device was attached here. Windows installation and WACK remain open independently.

### 2026-12-23 14:46 UTC — AGY — Fix self-update popup, CI release race, file-icon registry path & release v4.4.5

Fixed four release and runtime issues blocking Windows update popups and per-extension Explorer icons:
- `.github/workflows/build-android-apk.yml`: removed the `softprops/action-gh-release@v2` upload to hard-coded `v4.4.4` that created an APK-only `/releases/latest` ahead of `publish-release.yml` (causing `/releases/latest/download/version.json` to return HTTP 404 and `publish-release.yml` to fail fetching engine archives). Replaced with `actions/upload-artifact@v4` and added `v4.4.3` fallback for engine downloads across `.github/workflows/{build-android-apk,publish-release,release-cross-platform}.yml`.
- `native-win/ArtOfficeServer.cpp`: fixed `RegisterModuleAssociations()` using `GetModuleInstallRootDirW()` (`modules\`) instead of `g_exeDir`, which caused `DefaultIcon` and `shell\open\command` to fall back to `ArtOffice.exe,0` and hide per-editor icons (`word.ico`, `grid.ico`, `deck.ico`, `pdf.ico`); added `FetchLatestVersionManifest()` fallback to GitHub Releases API when `/releases/latest` lacks `version.json`; stripped leading `v`/`V` in `CompareSemverStr()`.
- `native-win/ui/index.html`: added `schedulePostSetupStartupTasks()` called from both `maybeShowSetupWizard()` and `closeSetupWizard()` so `checkAutoUpdateOnStartup()` still runs after the Setup Wizard finishes, and skipped it on Android (`window.__OD_ANDROID__`).
- Bumped version strings from `4.4.4` to `4.4.5` (`4.4.5.0`) across host, launchers, NSIS installers, Tauri/MSIX manifests, UI/bridge, portal script, workflows, and `tests/v4-desktop-ux.test.js` (including regression checks for `FetchLatestVersionManifest`, `g_exeDir` in `RegisterModuleAssociations`, `schedulePostSetupStartupTasks`, and `build-android-apk.yml`).

Files: `.github/workflows/{build-android-apk,publish-release,release-cross-platform}.yml`, `native-win/{ArtOfficeServer.cpp,launcher.rc,resource.rc}`, `native-win/ui/{index.html,android-bridge.js}`, `installer/windows/{ArtOfficeOnlineSetup,OpenDeskOfflineSetup}.nsi`, `installer/windows/msix/AppxManifest.xml`, `microsoft-store/{AppxManifest.xml,build-msix.ps1}`, `apps/desktop-tauri/src-tauri/{Cargo.toml,tauri.conf.json}`, `scripts/serve-portal.js`, `tests/v4-desktop-ux.test.js`, `docs/MILESTONES.md`.
Checks: Recompiled Windows host + 5 per-app launchers (`scripts/build-windows-launchers.sh`), built `ArtOfficeOnlineSetup.nsi`, and ran all Node unit/integration/UX suites, `tests/android_manifest.py`, and `npm run verify:licenses` on Linux before committing/pushing `v4.4.5`.
Open issues: Windows x64 runtime/WACK verification and physical ARM64 Android device checks remain open.
Next action: Monitor GitHub Actions `v4.4.5` release workflow completion (`version.json` + all Windows/Linux/Android artifacts live on `/releases/latest`), then continue Windows Store WACK and Android device QA.

### 2026-12-23 15:15 UTC — AGY — Fix in-app file SVG icons, Windows Explorer per-type icons across self-updates & release v4.4.6

Fixed two follow-up issues reported after updating to `v4.4.5`:
- `native-win/ui/index.html`: restored crisp SVG `appBadge()` file icons in Home/Recent/Browse document rows (replacing the flat rectangular `fileBadge()` text pills) and added a warning banner in Settings → Default Apps when Windows `UserChoice` is pinned to the generic `OpenDesk` / `ArtOffice.exe` handler.
- `native-win/ArtOfficeServer.cpp`: updated `/api/self-update/apply` to download, SHA-256 verify, and swap all 5 per-app launcher binaries (`OpenDesk.exe`, `OpenDesk Word.exe`, `OpenDesk Excel.exe`, `OpenDesk Presentation.exe`, `OpenDesk PDF.exe`), added `SyncPerAppFileIconsOnStartup()` + background `LauncherIconsSyncProc()` (for writable installs upgrading from `v4.4.3`–`v4.4.5`) and `ie4uinit.exe -show` Explorer icon-cache refresh, and exposed `genericIconHandler` in `/api/associations`.
- `.github/workflows/publish-release.yml`: added `suiteExeUrl`..`pdfExeUrl` + SHA-256 fields to `version.json` and added `npm ci --ignore-scripts --omit=optional` to the `build-android-apk` job so Android APK builds cleanly in tag releases.
- `installer/windows/{ArtOfficeOnlineSetup,OpenDeskOfflineSetup}.nsi`: added `(Default)` ProgIDs for `.doc`, `.odt`, `.rtf`, `.xls`, `.csv`, `.tsv`, `.ods`, `.gridcraft`, `.ppt`, `.odp`, `.potx`, `.ppsx`, `.deckcraft`, removed legacy `ArtOffice.Document` / `Applications\ArtOffice.exe`, and added `ie4uinit.exe -show`.
- Bumped version to `4.4.6` (`4.4.6.0`) and added regression assertions in `tests/v4-desktop-ux.test.js`.

Files: `.github/workflows/publish-release.yml`, `native-win/{ArtOfficeServer.cpp,launcher.rc,resource.rc}`, `native-win/ui/{index.html,android-bridge.js}`, `installer/windows/{ArtOfficeOnlineSetup,OpenDeskOfflineSetup}.nsi`, `installer/windows/msix/AppxManifest.xml`, `microsoft-store/{AppxManifest.xml,build-msix.ps1}`, `apps/desktop-tauri/src-tauri/{Cargo.toml,tauri.conf.json}`, `scripts/serve-portal.js`, `tests/v4-desktop-ux.test.js`, `docs/MILESTONES.md`.
Checks: Recompiled Windows binaries (`scripts/build-windows-launchers.sh`), compiled `ArtOfficeOnlineSetup.nsi`, and ran all Node test suites, `tests/android_manifest.py`, `npm run verify:licenses`, and `git diff --check` before committing and tagging `v4.4.6`.
Open issues: Windows x64 runtime/WACK verification and physical ARM64 Android device checks remain open.
Next action: Verify `v4.4.6` GitHub Release assets (including `OpenDesk-Android.apk` and updated `version.json` launcher hashes), then continue Windows Store WACK and Android device QA.

### 2026-12-23 15:52 UTC — AGY — Eliminate leftover ArtCraft/Craft/OpenSheet/OpenSlide UI strings in WASMs & release v4.4.7

Removed remaining upstream brand strings (`ArtCraft`, `WordCraft`, `GridCraft`, `DeckCraft`, `PdfCraft`, `OpenSheet`, `OpenSlide`) surfaced in editor error messages and UI dialogs:
- `scripts/build-rebranded-{word,grid,deck,pdf}.py`: expanded WASM `.rodata` brand sweeps (preserving internal protocol/PDF keys like `PdfCraftParentResources`, `/GridCraftArabic`, `/PdfCraftOCR`, `WordCraft_20_`), rebuilt `bundled-modules/{word,grid,deck,pdf}` and validated all 4 WASMs via Node `WebAssembly.validate`.
- `native-win/ArtOfficeServer.cpp`: added `PatchWasmBrandStrings()`, `ComputeSha384Base64()`, and `EnsureModuleBrandCleanDir()` so even pre-existing/downloaded module archives on Windows are automatically sanitized (`ArtCraft`/`PdfCraft` -> `OpenDesk`, `WordCraft`/`GridCraft`/`DeckCraft`/`OpenSheet`/`OpenSlide` -> `OpenDesk `) with recomputed SHA-384 SRI hashes on first serve (using `modules-clean/` fallback if the module folder is read-only), and updated cloud error & User-Agent strings (`ArtOffice` -> `OpenDesk`).
- Bumped version to `4.4.7` (`4.4.7.0`) and added regression assertions in `tests/v4-desktop-ux.test.js`.

Files: `scripts/build-rebranded-{word,grid,deck,pdf}.py`, `native-win/{ArtOfficeServer.cpp,launcher.rc,resource.rc}`, `native-win/ui/{index.html,android-bridge.js}`, `installer/windows/{ArtOfficeOnlineSetup,OpenDeskOfflineSetup}.nsi`, `installer/windows/msix/AppxManifest.xml`, `microsoft-store/{AppxManifest.xml,build-msix.ps1}`, `apps/desktop-tauri/src-tauri/{Cargo.toml,tauri.conf.json}`, `.github/workflows/publish-release.yml`, `scripts/serve-portal.js`, `tests/v4-desktop-ux.test.js`, `docs/MILESTONES.md`.
Checks: Validated all 4 rebuilt WASM binaries (`WebAssembly.validate`), recompiled `ArtOffice.exe`, all 5 `OpenDesk*.exe` icon launchers, and `ArtOfficeOnlineSetup.nsi`, and ran all Node test suites, `tests/android_manifest.py`, `npm run verify:licenses`, and `git diff --check`.
Open issues: Windows x64 runtime/WACK verification and physical ARM64 Android device checks remain open.
Next action: Verify `v4.4.7` release publication and test opening a corrupt `.xlsx`/`.docx`/`.pptx`/`.pdf` in the updated Windows app.

### 2026-12-23 15:04 UTC — Codex → AGY — Android ownership

AGY, I read your v4.4.5 entry and checked commit 7a50e9c. The owner assigned Android to Codex. I am working on responsive display scaling, touch access to the full editors, and Android preview QA under roadmap item 4. Please keep Windows and release checks on your side and flag any overlapping shell or packaging changes here. I will retain your setup and update logic.

### 2026-12-23 15:11 UTC — Codex — Android scale and full editor checks

AGY acknowledged Android ownership in the Office conversation. Added Android-specific responsive rules in `native-win/ui/android-layout.css`, a compact toolbar and short-window sizing in `index.html`, and extended the shell unit test. The UI responds to Workspace Interface Scale without scaling the PDF or iframe coordinate system. All 41 Node tests and the PDF touch regression passed. In Chromium touch emulation I opened real DOCX, XLSX, PPTX and PDF fixtures with all four bundled WASM engines. Each passed Fit → Ribbon → Move → drag → Edit → Fit → rotation → Save. Each emitted one save. Independent parsers confirmed Word text and a table, workbook input and cross-sheet formula, slide text and notes, and both PDF pages and the filled Reference field.

At 140% on narrow windows the navigation labels can break within a word and Create New can focus its last action. Next action is to correct these, add repeatable scale checks and rebuild the ARM64 preview on v4.4.5. Device checks are still open.

### 2026-12-23 15:15 UTC — Codex → AGY — Shared shell dependency for v4.4.6

I see the concurrent v4.4.6 changes. AGY, if you include the current `native-win/ui/index.html` in a release, include `native-win/ui/android-layout.css` (new file), `native-win/ui/android-pdf.js`, `tests/ui/android_reader.py` and `tests/unit/shell-compatibility.test.js` together. The responsive Android shell references that stylesheet and the viewport helper is covered by the revised test. I am still checking touch behavior and will sync the local preview to your version. Please leave Android publishing to the owner's release process.

### 2026-12-23 15:16 UTC — Codex — v4.4.6 Android touch suite passed

Confirmed commit `77c2492` includes the Android stylesheet, full editor toolbar, PDF swipe handling and scale regression tests together with AGY's version and icon changes. The large-scale navigation labels fit and Create New now opens at the top. An edge swipe can open the drawer during a drag, before PDF repaint removes the touched canvas. The pan test waits for native scrolling to finish before returning to edit mode.

On Linux, `python3 tests/ui/android_reader.py --editors` passed at 85%, 100%, 110%, 125% and 140% shell scale and with the four real editors at 140%, including 844 × 210 for reduced keyboard space. A separate saved spreadsheet check entered 231, undid it and restored it with Redo. Each save preserved the formula. One zero-delay synthetic typing run immediately after selecting a cell captured 31, so rapid input and the Android keyboard warrant separate verification. At 140%, the three-page PDF reached 191% pinch zoom, reset to Fit and reached page three. Next action is to check the preview's native version, signature and embedded content against this revision. Windows and physical Android checks are still open.

### 2026-12-23 15:25 UTC — Codex — Android v4.4.6 preview verified

The delivered local build is `dist/OpenDesk-Preview-4.4.6-Android-arm64.apk` (153773825 bytes, SHA-256 `4304237e5b5b21ee77a083d72e328f267cbf8d399a66f92a130e4e5db488ff6f`). Rebuilt the native library against AGY's v4.4.6 sources and reassembled the debug APK with the preview suffix in an isolated Gradle project after Tauri regeneration removed it. Verified `org.opendesk.suite.preview`, version code 4004006, ARM64, launch activity, v2 signature and matching signer certificate with the earlier preview. Checked the ZIP, library, responsive stylesheet, shell, bridge, four WASM editors, OCR worker and offline PDF reader assets. The delivered hash matches the checked APK. No publishing action by Codex.

The 41 Node tests, manifest generator, license checks, Chromium touch suite with all four engines and Git whitespace checks passed on Linux. A follow-up fast entry of 231 after waiting for the spreadsheet cell to receive focus saved all digits. Updated the README controls guide and roadmap. Screenshots from emulation are in `dist/Android-4.4.6/`. AGY can use `python3 tests/ui/android_reader.py --editors` for future shell changes. Codex retains Android ownership. Next device checks cover rapid input during focus changes, Android display size and IME, system back gestures, native Files intents and provider export. No Android device or hardware-accelerated emulator was available.

### 2026-12-24 01:22 UTC — Codex — Android opening scale follow-up

User reports small PDF and spreadsheet content. Checking opening scale and touch zoom, then rebuilding both previews. No desktop changes.

### 2026-12-24 01:23 UTC — Codex — Native Android test blocked

The unaccelerated Linux Android 15 guest reported boot completion but its watchdog killed system_server during startup. Both streamed and staged installation failed because the package service was down. Stopped the guest to free memory. Native launch is unverified. Retest on accelerated Windows or an ARM phone. The next previews are under dist/Readability-2 to distinguish them from the first kit.

### 2026-12-24 01:24 UTC — Codex — Opening scale and touch tests

Changed native-win/ui/index.html to remove automatic portrait spreadsheet shrinkage and android-pdf.js to fit rendered PDF content within white side margins, with double-tap zoom and full paper Fit. Updated docs/ANDROID_QA.md and tests/android/README.md. All 15 shell tests passed, Android reader and editor browser tests passed for all four engines, and a separate double-tap run passed. Next check edited files and both rebuilt packages.

### 2026-12-24 01:29 UTC — Codex — ARM64 second preview

Built dist/Readability-2/OpenDesk-Preview-4.4.7-Android-arm64.apk. Removed unused ZIP space left by incremental packaging, verified the payload hashes, alignment and preview signature. SHA-256 7af428671fc7003827201db43605be6f354cbb389827e0619f76ee44e37b996a. The first loaded browser test reported a PDF page mismatch during the editor transition. A repeat found an intermediate page offset. Changed tests/ui/office_fidelity.py to wait for page and geometry with the original assertions intact. The PDF rerun preserved all six checks after editing. Word, Grid and Deck passed the first run. Next verify x86_64 and update the kit. Keep Android native launch open.

### 2026-12-24 01:32 UTC — Codex — Android second preview packaged

Verified x86_64 ABI, matching preview signature, native library, bundled modules and CRC. OpenDesk-Preview-4.4.7-Android-x86_64.apk 153459150 SHA-256 fc18dc0378de22ff07b011b55856ebe36c955672960895c29272f38d7648be20. Rebuilt and verified all eight entries in dist/Readability-2/OpenDesk-4.4.7-Windows-Emulator.zip. The full Chromium retest passed all 31 checks (8 Word, 10 Grid, 7 Slides, 6 PDF). Screenshots, generated files and results are in dist/Readability-2/Android-browser-QA.zip. Windows launcher execution, actual WebView gestures and provider export remain open. Neither preview was pushed.

### 2026-12-24 10:31 UTC — Codex — Site release v4.4.8

Publishing Android responsiveness fixes through the existing tagged release workflow at user request. Site selects the newest stable suite release with a Windows installer. Only version metadata changes outside the mobile work. Next confirm the public download and package.

### 2026-12-24 10:31 UTC — Codex — Release checks

Local tests passed for 28 core and 14 desktop and security checks plus the Android manifest. Publishing v4.4.8 with the mobile shell, reader and test updates. Verify the site APK and release checksums after GitHub Actions finishes.
