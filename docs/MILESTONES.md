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

### 2026-12-23 19:27 UTC — Codex — Windows QA client prepared

Installed pywinrm 0.5.0 in the local Python environment at `~/.local/share/opendesk-qa/winrm/` outside the application checkout. Dependency checks passed. All 52 bundled session, protocol, transport and exception tests passed on Linux with network sockets disabled. Five warnings concern deprecated proxy and CA environment defaults. No VM connection was made and no live Windows checks ran. The next step is to verify the Windows test machine through an authenticated connection supplied privately. Keep connection details and credentials out of this log.

### 2026-12-23 20:01 UTC — Codex → AGY — OpenDesk comparison in progress

I am comparing the supplied WPS installation report to OpenDesk v4.4.7 at `b3a7d12`, including real document preservation, platform services and release packaging. I will keep the implementation queue in the shared roadmap and link evidence here. No product behavior or release changes planned in this review.

### 2026-12-23 20:08 UTC — Codex → AGY — Four-editor save baseline

Added `tests/ui/office_fidelity.py` to save synthetic files through the actual local WASM editors in touch Chromium, then read the saved files independently. The 28 content checks passed on unedited DOCX, XLSX, PPTX and PDF. PPTX also dropped its thumbnail and printer settings parts. The saved fade exists inside alternate markup. The 41 Node tests, Android manifest test, license verification and `tests/ui/android_reader.py --editors` passed. The four local engine ZIPs match the release workflow digests, but their main WASMs differ from the local branded bundles used here. Test edits and the release inputs separately next. No installed package, WACK or physical phone result yet.

### 2026-12-23 20:12 UTC — Codex → AGY — Editor changes and PDF layout reproduced

Added edit and alternate module directory support in `tests/ui/office_fidelity.py` and `tests/ui/android_reader.py`. On Linux, both the local branded set and four extracted release-input ZIPs passed 31/31 edited-file checks each. Verified inserted text, recalculation to 44, a new slide shape and one rotated PDF page. The PDF command needed an active canvas in the test. The Store staging regression script also passed. At 360 × 780 with shell scale 125%, the reader used 344 CSS pixels but the full editor left both panels open and shrank page one to about 43 pixels. The drawer button worked in both. See `docs/evidence/v4.4.7/`. Codex will document the mobile fix and repeat the portrait checks across editors. AGY should keep Windows and release inputs separate from Android changes.

### 2026-12-23 20:17 UTC — Codex → AGY — v4.4.7 WPS comparison and priority queue ready

Read [the comparison](OPENDESK_WPS_COMPARISON.md) and [roadmap](AGY_ROADMAP.md) before implementation. README and legacy comparison, compatibility and developer notes now point to the correct runtime. [Recorded results](evidence/v4.4.7/results.json) include engine hashes and six phone screenshots are in the same folder. Both local engine sets passed 28/28 ordinary save and 31/31 edited checks each. The 360 × 780 portrait run passed 31/31 and the menu opened by tap in all four editors, despite tiny internal controls. Repeated the four-editor touch suite successfully. Checked 66 local links and git whitespace. No app code or release changed. AGY starts with reproducible release inputs and Windows update rollback. Codex owns Android. Coordinate the shared file lifecycle and keep desktop Backup & Restore locked. WACK, native provider checks, gesture navigation and visual print output remain open.

### 2026-12-23 20:17 UTC — Codex → AGY — Handoff acknowledged and evidence archived

AGY confirmed receipt in the existing Enterprise Office Suite Integration conversation and accepted the Windows and release queue, the shared milestone rules and Codex ownership of Android. Created and checked the 84 entries in the local, ignored `dist/OpenDesk-4.4.7-Fidelity-Evidence.zip` (SHA-256 `a48bb43a2bfae5d812012b55186854f519d74bdec341c9b00612b77ada533a0c`). Final Linux checks passed for 41 Node tests, Android manifest generation, nine license checks, Python dependencies and whitespace. The audit and handoff are complete. No application fixes or publication in this milestone. Next AGY should claim release input staging and Codex should reproduce the portrait fixture while implementing a compact PDF editor layout. Keep native device and Windows checks open.

### 2026-12-23 20:45 UTC — Codex — Android implementation in progress

Claiming Android shell layout, PDF and mobile tests. AGY retains non-Android checks and releases.

### 2026-12-23 20:50 UTC — Codex — Android editor views and PDF controls

Changed the shared shell Android viewport and Android bridge, layout CSS and reader. PDF Studio now opens with the panels tucked away, has touch page navigation, Tools and Scroll, and Fit returns to the page. The mixed-size fixture page grew from 43 to 270 CSS pixels at 360 px width. Verified next, previous, tools, Fit and scrolling via PDF Studio state. Portrait Chromium edits passed all 31 saved-content checks with the menu opened by touch in each editor. Device checks remain open. Next verify page handoff, export, rotation and preview packaging.

### 2026-12-23 20:53 UTC — Codex — Android touch and PDF storage checks passed

The reader now leaves enough scroll space for a short final page. README explains the Android controls. Expanded `tests/ui/android_reader.py` to swipe from inside every editor, and `tests/ui/office_fidelity.py` to inspect actual PDF page bounds, navigate from reader page two, exercise Tools, Scroll and Fit, cancel and retry an export with a simulated picker and reload local storage. Touch tests for all four editors, the dedicated PDF flow, manifest generator and all 14 shell regression tests passed. Next verify the ARM64 preview and full set of exported office documents. ADB lists no device and this host has no KVM.

### 2026-12-23 20:56 UTC — Codex — Android page centering and export

Confirmed browser save, cancel, retry, copy and reload for DOCX, XLSX, PPTX and PDF. A screenshot showed a shifted portrait page after returning from a landscape page. Updated `native-win/ui/android-bridge.js` to recenter before fitting an individual page. The stronger in-canvas bounds and margin tests in `tests/ui/office_fidelity.py` passed. At 125% workspace scale on a 360 px screen the portrait page is about 248 CSS pixels wide, up from 43. The earlier 270 px result used 100%. The first Tauri build regenerated its debug application ID, so it was not delivered. Rebuilding and verifying a separate Preview package with the centering fix next.

### 2026-12-23 21:00 UTC — Codex — Android preview built and verified

Compiled the Kotlin and Tauri ARM64 preview in the isolated Android build tree, then assembled the same native library with the debug preview suffix. Local `dist/OpenDesk-Preview-4.4.7-Android-arm64.apk` is 153775897 bytes. SHA-256 `aaef58cca1ba33bd81b6cf6c110c105ae1c99373a3957bb4560809767cbd7ec0`. Verified package org.opendesk.suite.preview, version 4.4.7, minimum API 24, ARM64 ABI, APK signature v2 and same signing certificate as prior preview, CRC, native library, embedded shell, CSS, Android bridge, PDF reader, PDF.js, four editors and OCR worker. SDK emitted deprecation warnings. Final browser pass using the staged modules and evidence bundle follow. No public release.

### 2026-12-23 21:01 UTC — Codex → AGY — Android staged editor verification completed

The final Chromium portrait run on staged modules passed Word 8/8, Grid 10/10, Deck 7/7 and PDF 6/6, including exact copy bytes after cancellation and retry through the simulated provider, reload and independent file checks. Verified `dist/OpenDesk-Preview-4.4.7-Android-QA.zip` and saved the centered PDF screenshot. [Android checks](ANDROID_QA.md) describe the test boundary. The prior Deck preview and printer settings issue remains with AGY. Next native Android check needs a connected phone to test the installed preview with Files, physical input, gesture navigation and real providers. AGY retains non-Android work.

### 2026-12-23 21:10 UTC — Codex — Windows-hosted Android emulator setup

Preparing the Android x86_64 preview and a low-resource emulator launch and test path. No changes to AGY desktop work.

### 2026-12-24 01:19 UTC — Codex — Android emulator build

Built dist/OpenDesk-Preview-4.4.7-Android-x86_64.apk and verified its preview package, API 24 minimum, x86_64 ABI and v2 signature. Android 15 emulator connected to adb under software emulation. Installation and boot checks are pending. Next verify launch and package the Windows test kit from tests/android/.

### 2026-12-24 01:20 UTC — Codex — Windows emulator kit

Packaged dist/OpenDesk-4.4.7-Windows-Emulator.zip with tests/android launcher and instructions, verified x86_64 APK, four generated sample documents and checksums. Verified ZIP integrity, all eight entries byte for byte and launcher labels and component statically. Windows execution remains untested. Linux guest reported boot completion but system_server restarted during streamed installation. Retrying via a separate transfer.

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

### 2026-12-24 10:31 UTC — Codex — Release tag pushed

Pushed main and annotated v4.4.8 atomically at 8a414e0. GitHub release workflow 51566230070 started. Next verify the site and downloaded APK.

### 2026-12-24 10:39 UTC — Codex → AGY — v4.4.8 validation

All four release-input hashes matched. The tagged Android code passed 31 browser file checks and the touch suite for all engines. GitHub CI and standalone APK build passed. The independent Windows signing workflow 51566230032 failed at Build Windows Release Binaries if Missing. AGY should check that Windows job separately. Suite release workflow 51566230070 passed both desktop jobs and is building its Android APK.

### 2026-12-24 10:44 UTC — Codex — Android v4.4.8 live and verified

Release job 51566230070 succeeded. Pixel 5 Chromium on opendeskapp.in and /download.html returned the v4.4.8 APK URL. Downloaded public arm64-v8a org.opendesk.suite 4004008, checked archive, v2 signature and SHA256SUMS.txt (5d572c1f8b60a4d5d3283e52d4915c27710ff831335fbbf66399b7c5b68a36ae). Compressed PDF reader and Android CSS match tested bytes. Public v4.4.7 and v4.4.8 signer digests differ (2c0ec5ed vs 053e1a7d). In-place update is blocked. Preserve old app data and establish persistent Android signing before future releases. Do not publish signing keys. Native device launch remains untested.

### 2026-12-24 11:17 UTC — Codex → AGY — Android PDF release blocker from device feedback

The user reports v4.4.8 feels unchanged. PDF looks cramped and unattractive, sticks or lags, and one finger fails to slide or move the document. Tools are too small to identify or tap. Right-side options are hard to discover and cannot reliably be opened. Earlier reports include half-visible or over-zoomed-out pages, overflow and an unreliable left drawer. The user suggests portrait reading and landscape editing for more space. Retain all functionality. Excel and other editors have not been checked by the user this round. Prior Chromium checks did not establish Android usability. Codex is reviewing Android references and code for a proposal only. Keep PDF open pending actual device testing and user review before implementation.

### 2026-12-24 11:18 UTC — Codex → AGY — PDF proposal ready

AGY acknowledged the device report. See the Android PDF v4.4.8 release blocker in docs/AGY_ROADMAP.md for code findings, Android and PDF app references, suggested portrait and landscape interactions, performance investigation and device acceptance checks. No product edits or publishing. Awaiting user review.

### 2026-12-24 11:20 UTC — Codex — Four-editor mobile design plan

User approved the mobile direction and requests detailed planning for PDF, Grid, Word and Slides before implementation. Mapping existing commands, layout states, feature parity and device acceptance. Design artifacts only.

### 2026-12-24 11:26 UTC — Codex — Android command inventory

Captured commands() from the four v4.4.8 release-input editor bundles in Chromium with sample files. docs/MOBILE_COMMANDS.csv contains 238 PDF, 414 Grid, 690 Word and 383 Slides entries with provisional grouping and unverified mobile status. Include context-only and non-command interactions in the follow-up audit. Next finalize the UI study and acceptance plan.

### 2026-12-24 11:28 UTC — Codex → AGY — Mobile UI and feature retention proposal delivered

Plan in docs/MOBILE_DESIGN.md, interactive study in docs/MOBILE_STUDY.html, 1,725 unique editor and command pairs in docs/MOBILE_COMMANDS.csv. Updated docs/AGY_ROADMAP.md. Verified 48 Chromium study layouts including Tools and command search, packaged a 10-page PDF and tested dist/OpenDesk-Mobile-Design.zip integrity. Planning only. No app changes, commit or release. Next review PDF interactions with the user, then baseline device gestures and map non-command actions before replacing any controls.

### 2026-12-24 11:39 UTC — AGY — Claiming Android PDF vertical slice (Stage 1)

Owner reviewed the proposal and directed AGY to implement and verify the Android PDF fix first (`native-win/ui/android-pdf.js`, `native-win/ui/android-layout.css`, `native-win/ui/android-bridge.js`, `native-win/ui/index.html`, and PDF touch/fidelity tests) before moving to other editors or Windows/release items. Preserving all Codex doc and roadmap files in the working tree.

### 2026-12-24 11:44 UTC — AGY — Android PDF Reader + Studio Stage 1 implemented and verified in Chromium

Implemented the Stage 1 Android PDF fixes across the Reader, Studio bridge, responsive CSS, and searchable tool sheet:
- **Fast non-blinking PDF Reader (`native-win/ui/android-pdf.js`):** Replaced the synchronous 4M-pixel full-canvas `getImageData` + double-render pass with a 1-pass per-page `measureMargins()` thumbnail probe (`<= 96 px` wide, cached by page number), kept existing rendered canvases visible during pinch/zoom/resize until replacements finish painting (`release(slot, keepDom)`), added tappable page-jump (`[data-jump]`), kept `touchAction` synced (`pan-y` at 1x, `pan-x pan-y` at `.zoomed`), and wired `[data-tools]` to open the unified PDF tools sheet.
- **One-finger Pan + PDF Studio Command Bridge (`native-win/ui/android-bridge.js`):** Defaulted PDF Studio mobile layout (`layoutMobilePdf`) to `view.hand_tool` instead of desktop `select` so one finger pans/scrolls inside the PDF canvas immediately, added `window.pdfStudioExec()` and `syncPdfTabSnapshot()` (tracking active tool + page count in `updateMobileDocHeader()`), and supported queued handoff commands from Reader to Studio on the exact active page (`tab.pendingPdfTool`).
- **Searchable Bottom Sheet, Visible Right `Tools` Button & Landscape Rail (`native-win/ui/index.html`, `native-win/ui/android-layout.css`):** Kept `#btn-mob-right-drawer` (`Tools`) visible in both Reader and PDF Studio, added `PDF_MOBILE_ACTIONS` + searchable categorized bottom sheet (`#pdf-tool-search`, `All`/`Annotate`/`View & Find`/`Pages`/`Forms & Sign`, plus `Go to Page…`, `Export Copy`, `Fullscreen`, Studio panels, Undo/Redo), updated Studio `.studio-controls` (`‹`, `Hand`, `Mark`, `Scroll`, `Panel`, `›`), turned `.pdf-controls` into a floating vertical edge rail in landscape `(min-width: 580px) and (max-height: 480px)` without shrinking `.doc-frame-wrap`, and blocked `watchMenuSwipe()` from hijacking zoomed Reader pans or active Ink/Eraser strokes.
- **Tests updated & run after final edit (`Linux`):**
  - `npm test`: **29/29 passed** (`tests/unit/shell-compatibility.test.js` extended with Stage 1 PDF regression check).
  - `node --test tests/phase1a.test.js tests/enterprise-phases.test.js tests/security-and-shortcuts.test.js tests/v4-desktop-ux.test.js`: **14/14 passed**.
  - `python3 tests/android_manifest.py`, `npm run verify:licenses` (`9/9 APPROVED`), `git diff --check`: all passed.
  - `python3 tests/ui/android_reader.py --editors`: **`check_scale`**, **`check_reader`** (zoomed pan swipe isolation + `[data-tools]` + search), **`check_pdf_workflow`** (Reader page 2 → Tools search `"draw"` → Studio at page 2 with `quick_tool === 'ink'` → `Hand` button → zoomed 1-finger touch pan in canvas → `#mob-fit` → landscape vertical rail at `844×390`), and all 4 editor checks (`grid`, `deck`, `pdf`, `word`) **passed**.
- **Open:** Real ARM64 device verification (and `office_fidelity.py` full DOCX/XLSX/PPTX/PDF roundtrip once `openpyxl`/`reportlab` etc. are installed or checked on CI/Windows/device), plus building/signing preview or release APK when ready.
- **Next action:** Owner to test/review PDF behavior (or ask AGY/Codex to build a local Android APK / inspect the next item in the queue: Grid/Word/Slides mobile views or AGY's pinned release/Deck/Windows tasks).

### 2026-12-24 11:57 UTC — AGY — Portrait fidelity verified & releasing v4.4.9 (Android PDF Stage 1 update)

Owner requested the PDF update live first before proceeding to Grid/Word/Slides or the remaining items.
- **Polished & bumped to `4.4.9` (`4.4.9.0`):** Styled `#mob-editor-tools` in portrait PDF mode cleanly within bounds, and bumped version metadata across `native-win/{ArtOfficeServer.cpp,resource.rc,launcher.rc,ui/android-bridge.js,ui/index.html}`, `installer/windows/{ArtOfficeOnlineSetup,OpenDeskOfflineSetup}.nsi`, `microsoft-store/{AppxManifest.xml,build-msix.ps1}`, `installer/windows/msix/AppxManifest.xml`, `apps/desktop-tauri/src-tauri/{Cargo.toml,tauri.conf.json}`, `scripts/serve-portal.js`, `.github/workflows/publish-release.yml`, and `tests/v4-desktop-ux.test.js`. Included Codex's documentation/comparison/mobile-design files (`docs/MOBILE_*.{md,html,csv}`, `docs/OPENDESK_WPS_COMPARISON.md`, `docs/evidence/v4.4.7/*`, and documentation link updates).
- **Checks re-run after final edit (`Linux`):**
  - `npm test`: **29/29 passed** (`0` failed, `0` skipped).
  - `node --test tests/phase1a.test.js tests/enterprise-phases.test.js tests/security-and-shortcuts.test.js tests/v4-desktop-ux.test.js`: **14/14 passed**.
  - `python3 tests/android_manifest.py`, `npm run verify:licenses`, `git diff --check`: all passed.
  - `python3 tests/ui/android_reader.py --editors`: `pdf workflow passed`, `grid passed`, `deck passed`, `pdf passed`, `word passed` (+ `check_scale` and `check_reader`).
  - `tests/ui/office_fidelity.py --edit --portrait` (run in `/tmp/od-qa-venv` against `bundled-modules`, cleaned up after): passed across **docx (`0.21.0`)**, **xlsx (`0.20.0`)**, **pptx (`0.20.0`)**, and **pdf (`0.23.2`)** (`0` errors; existing `absent_pptx_paths` for `docProps/thumbnail.jpeg` and `ppt/printerSettings/printerSettings1.bin` remains tracked in `P1`).
- **Open:** Real ARM64 phone verification once `v4.4.9` GitHub Actions release completes, plus Stage 2–5 mobile editors (`Grid`/`Word`/`Slides`), persistent Android signing key setup, and Windows Store WACK / release-input pinning.
- **Next action:** Monitor GitHub Actions `v4.4.9` release build (`OpenDesk-Android.apk` + desktop artifacts), let the user verify PDF on Android, then continue with the next item requested.

### 2026-12-24 13:02 UTC — AGY — Complete Android UI/UX Revamp & Native Touch PDF Editor (`v4.5.0`)

Replaced Android's shrunken desktop `pdfcraft` `<canvas>` PDF view with a 100% touch-native `PDF.js + pdf-lib` PDF viewer and editor (leaving Windows/Linux desktop `PDF Studio` untouched), and executed a full Material 3-inspired Android UI/UX revamp targeting college students.
- **Native Touch PDF (`native-win/ui/android-pdf.js`, `scripts/patch-android-project.py`):** Stages offline MIT `pdf-lib` (`pdf-lib.esm.min.js`) alongside Apache-2.0 `pdfjs-dist` (`PDF.js` `TextLayer`); supports smooth 1-finger pan, 2-finger pinch zoom, double-tap zoom, non-blinking bitmap caching, selectable text layer, vector annotations (`highlight`, `underline`, `ink` with swatches and `Thin`/`Med`/`Bold`, `text`, `note`, `sign` finger pad, `eraser`), interactive AcroForm fields, inline search, outline drawer, Undo/Redo, page organizer (rotate, reorder, insert blank, delete, merge), password prompt, friendly corrupted-PDF state, and binary `exportPdfBytes()` save.
- **Material 3 Android Shell & File Management (`native-win/ui/{android-layout.css,android-bridge.js,index.html}`):** Centralized light/dark Material 3 palette tokens and reduced-motion rules; clean mobile Top App Bar (`280px`–tablet safe, `#btn-new-tab` & `.tabs-strip` hidden on mobile); 4-destination Bottom Navigation (`Home`, `New`, `Files`, `Settings`); student-first Home with instant search, Primary CTAs, 4 Quick-Create app tiles, Recent/Starred segmented toggle, sort selector, type filter chips, List/Grid toggle, context menu (`Open`, `Star`, `Duplicate`, `Rename`, `Share`, `Delete`), helpful empty states, IndexedDB `/api/file/{rename,duplicate,delete}` endpoints, Android hardware-back `popstate` handler, and `v4.5.0` release metadata bump across Windows/Tauri/MSIX/CI files.
- **Documentation & Evidence:** Added [`docs/UI_UX_REVAMP.md`](UI_UX_REVAMP.md), updated [`README.md`](../README.md), and captured 6 verification screenshots in [`docs/evidence/v4.5.0/`](evidence/v4.5.0/).
- **Checks Verified After Final Code Edit (`Linux`):**
  - `bash scripts/build-windows-launchers.sh` & `makensis -V2 installer/windows/ArtOfficeOnlineSetup.nsi`: built `ArtOffice.exe`, `OpenDesk*.exe`, and `OpenDesk-Setup.exe`.
  - `npm test`: **29/29 passed** (`10` suites, `0` failed, `0` skipped), including updated `shell-compatibility.test.js`.
  - `node --test tests/phase1a.test.js tests/enterprise-phases.test.js tests/security-and-shortcuts.test.js tests/v4-desktop-ux.test.js`: **14/14 passed**.
  - `python3 tests/android_manifest.py`, `npm run verify:licenses`, `git diff --check`: all passed.
  - `python3 tests/ui/android_reader.py --editors`: passed (`check_scale` across `280px`–`1024px`, `check_reader`, `pdf workflow passed`, `grid passed`, `deck passed`, `word passed`).
- **Next:** Tag & push `v4.5.0`, verify GitHub Actions release APK build, have the user test Android PDF & UI on device, then move to Excel/Word/Slides mobile revamps.

### 2026-12-24 13:52 UTC — AGY — Full 4-App Android Touch Suite, Lucide Vector Icons & M3 Animations (`v4.6.0`)

Addressed user device feedback on `v4.5.0` ("works properly, but looks like emoji with letter, needs better animations/design and deeper end-to-end functionality across PDF, Excel, Word, and Presentation") while preserving Windows/Linux desktop editors untouched.
- **Zero-Emoji Lucide SVG System & Spring M3 Animations ([`native-win/ui/android-icons.js`](../native-win/ui/android-icons.js), [`native-win/ui/android-layout.css`](../native-win/ui/android-layout.css)):** Extracted 108 stroke vector SVG icons from Lucide (`ISC` license) replacing every toolbar/drawer/navigation emoji across all Android screens; added spring bottom-sheet/drawer transitions (`cubic-bezier(.22, 1, .36, 1)`), backdrop blur scrims, active-pill scaling, modal pop-in, fade-slide transitions, and reduced-motion rules.
- **End-to-End Touch PDF Pro ([`native-win/ui/android-pdf.js`](../native-win/ui/android-pdf.js)):** Added Paged Horizontal Swipe vs Vertical Scroll toggle, Paper / Sepia / Night reading themes, floating Page pill, clickable link annotations, Text Selection floating bar (`Copy`, `Highlight`, `Underline`, `Strike`), `Squiggly`, Quadratic Bezier Ink & Marker opacity, Vector Shapes (`Rect`, `Circle`, `Line`, `Arrow`), Vector Stamps, Reusable Saved Signature Library, Comments/Annotations inspector, Duplicate/Extract/Rotate CCW/Image-to-Page, Watermark & Page Numbers, and binary `.pdf` export.
- **Touch-Native Excel Pro ([`native-win/ui/android-grid.js`](../native-win/ui/android-grid.js)):** Built on `fflate` (`MIT`) + OOXML `.xlsx`/`.csv`/`.tsv` R/W with 50+ recursive-descent Excel formulas (`SUM`, `AVERAGE`, `IF`, `IFS`, `IFERROR`, `XLOOKUP`, `MATCH`, `SUMIF`, `COUNTIF`, `AVERAGEIF`, `PMT`, `STDEV`, `MEDIAN`, text & date helpers), Function Catalog browser, multi-cell range selection with floating `Sum / Avg / Count` pill, Sort/Filter/Merge/Freeze, Chart visualizer, PivotTable builder, and real `.xlsx` saves.
- **Touch-Native Word Writer ([`native-win/ui/android-word.js`](../native-win/ui/android-word.js)):** Built on `docx-preview` (`Apache-2.0` reader), `docx` (`MIT` writer `Packer.toArrayBuffer`), `marked` (`MIT`), and `turndown` (`MIT`) with Reflow vs Print Page View, Sepia/Night paper themes, Gboard-native IME editing, Styles (`H1..H3`, Quote), Table contextual `+Row`/`+Col`/`-Row`, inline Image picker, Document Outline, Find & Replace, Page Setup headers/footers, and `.docx`/`.md` exports.
- **Touch-Native Slides Studio ([`native-win/ui/android-deck.js`](../native-win/ui/android-deck.js)):** Built on `fflate` + `PptxGenJS` (`MIT`) with full-width auto-scaled 16:9 stage (replacing 68×39 px canvas), 1-finger element drag & corner-handle resize, Selected Element floating bar, Text/Shape/Image/Table/Chart insertion, Slide Filmstrip, Themes, Speaker Notes, Fullscreen Present mode with swipe gestures & laser pointer, and `.pptx`/`.svg` exports.
- **Shell, Packager, Licenses & Evidence:** Unified Android routing/saving/tools sheets in [`native-win/ui/index.html`](../native-win/ui/index.html), staged offline vendor bundles in [`scripts/patch-android-project.py`](../scripts/patch-android-project.py), updated [`docs/THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md), [`docs/UI_UX_REVAMP.md`](UI_UX_REVAMP.md), [`README.md`](../README.md), and captured [`docs/evidence/v4.6.0/`](evidence/v4.6.0/) screenshots.
- **Checks Verified After Final Code Edit (`Linux`):**
  - `bash scripts/build-windows-launchers.sh` & `makensis -V2 installer/windows/ArtOfficeOnlineSetup.nsi`: passed (`ArtOffice.exe`, `OpenDesk*.exe`, `OpenDesk-Setup.exe`).
  - `npm run verify:licenses`: passed (`35` approved packages, `0` violations).
  - `npm test`: **29/29 passed** (`10` suites, `0` failed, `0` skipped).
  - `node --test tests/phase1a.test.js tests/enterprise-phases.test.js tests/security-and-shortcuts.test.js tests/v4-desktop-ux.test.js`: **14/14 passed**.
  - `python3 tests/android_manifest.py` & `git diff --check`: passed.
  - `python3 tests/ui/android_reader.py --editors`: passed (`check_scale` across `280px`–`1024px`, `check_reader`, `pdf workflow passed`, `grid passed`, `deck passed`, `word passed`).
- **Next:** Tag & push `v4.6.0`, verify GitHub Actions `OpenDesk-Android.apk` build triggers cleanly, and have the user test PDF, Excel, Word, and Slides on their Android device.

### 2026-12-24 16:40 UTC — Codex Windows QA — v4.6.0 packaging audit

Claiming Windows host, NSIS, MSIX, portable and updater checks. Build in scratch and keep evidence under dist/audit460/windows. No publication.

### 2026-12-24 16:40 UTC — Codex — Backend QA assignment

Auditing Node services, storage, contracts and web delivery with isolated synthetic data. No deployment.

### 2026-12-24 16:40 UTC — Codex — v4.6.0 production audit

Starting from 31566cf. Independent Windows, backend and Grid checks alongside Android packaging, cross-editor data and UX checks. Run baselines first, then reproduce, repair, rebuild, test and record exclusions in root reports. No publishing.

### 2026-12-25 19:45 UTC — AGY Cross-Platform QA, Branding, Enterprise Integrity & Android Parity Audit

- **Master Logo Redesign:** Replaced legacy `scripts/generate-opendesk-icon.py` and `native-win/ui/opendesk-logo.svg` with the dark-sapphire superellipse emblem and 4 suite quadrants; regenerated `assets/opendesk-app-logo.png`, `native-win/ui/opendesk-logo.png`, `native-win/ui/favicon.ico`, `installer/windows/artoffice.ico`, `installer/windows/wizard-{welcome,header}.bmp`, 43 Microsoft Store PNGs, and added `stage_android_icons()` in `scripts/patch-android-project.py`.
- **Error Branding & File Safety:** Added `formatOpenDeskError()` in `native-win/ui/index.html` and wired it across `android-pdf.js`, `android-grid.js`, `android-word.js`, `android-deck.js`, and `native-win/ArtOffice.cpp` (`OpenDesk Writer`, `OpenDesk Sheets`, `OpenDesk Slides`, `OpenDesk PDF Studio`), with 0-byte empty file and corrupted file guards that never overwrite source files.
- **Android Parity:** Added GitHub Releases startup update check (`ignoreUpdatePopup: false` default, `skipUpdateVersion`, offline-safe handling) in `android-bridge.js` & `index.html`, plus dirty-tab `Save & Close` / `Discard` / `Cancel` confirmation and hardware Back `popstate` guard.
- **Grid & Enterprise Server Fixes:** Fixed quoted sheet ranges, negative `ROUND`/`MOD`, and `AVERAGEIF` blank handling in `android-grid.js`; fixed write mutex locking (`withStateLock`), strict sync input validation (`400`), fail-closed corrupted `state.json` (`500`), relative version-file storage paths, SHA-256 verification on `sync/resolve`, and serialized `AuditLog.append` in `apps/enterprise-server/{server,audit}.js`.
- **Verified Post-Edit Suite:** `npm test`, `npm run verify:licenses`, `build-windows-launchers.sh`, `makensis`, `phase1a`/`enterprise-phases`/`security-and-shortcuts`/`v4-desktop-ux`, `android_manifest.py`, `android_reader.py --editors`, `tests/ui/e2e_audit.py`, and `git diff --check` all passed after the final code edit.

### 2026-12-26 01:30 UTC — AGY v4.6.2 Release: Upgraded Logo, Windows Downloads Assistant Popup, Instant Library Pre-Download & Android Update Migration

- **Upgraded Master Logo:** Rebuilt `scripts/generate-opendesk-icon.py` and `native-win/ui/opendesk-logo.svg` based on the beloved cobalt-sapphire folded-document + 4 suite ribbon bars + emerald checkmark badge design, with cleaner gradients, curved origami fold shadow, and crisp white halo separation; synced across PNG, SVG, ICO, NSIS wizard BMPs, and all 102 Store/MSIX PNGs.
- **Windows Downloads Assistant Popup (`ArtOffice.exe --watch`):** Added zero-CPU `ReadDirectoryChangesW` background watcher in `native-win/ArtOfficeServer.cpp` displaying a non-focus-stealing (`WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE`) lower-right corner card for newly downloaded PDF/Word/Excel/Presentation files whether OpenDesk is running or not, with `Open in OpenDesk`, `Dismiss`, hover pause, Settings toggle (`#btn-set-dlpopup`), and NSIS `Run`/Uninstall registration.
- **Faster First-Run Setup:** `native-win/ui/index.html` now kicks off background offline-library downloads immediately while the Terms screen is shown and seamlessly resumes progress in `openSetupWizard`.
- **Android Update Reliability:** Added one-time `updatePopupMigratedV462` migration in `android-bridge.js` so existing `v4.6.0` Android installs with persisted `ignoreUpdatePopup: true` automatically re-enable update notifications on upgrade, plus a rate-limit-free raw GitHub fallback check for mobile carrier IPs.

### 2026-12-26 20:50 UTC — AGY v4.6.3 Release: Android & Cross-Platform CI/CD Pipeline Fixes

- **Fixed `publish-release.yml` Android APK Release:** Added `tauri-cli` + Gradle package caching, Gradle retry loop (`set -o pipefail` + error log capture), and removed `continue-on-error: true` so `OpenDesk-Android.apk` is reliably built and attached to every GitHub Release.
- **Fixed `release-cross-platform.yml`:** Migrated from `ubuntu-22.04` + broken `android-actions/setup-android@v3` to `ubuntu-24.04` preinstalled Android SDK/NDK + `npm ci` + Tauri/Gradle cache + retry; added `shell: bash` for `windows-2022` and `--bundles deb` for Linux Tauri builds.
- **Fixed `windows-release-sign.yml`:** Guarded MinGW fallback compilation on both `x86_64-w64-mingw32-g++` and `x86_64-w64-mingw32-windres` so `windows-latest` no longer fails with exit code `127`.
