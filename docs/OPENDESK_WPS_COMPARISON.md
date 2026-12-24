# OpenDesk v4.4.7 compared with the supplied WPS report

23 December 2026 · OpenDesk `b3a7d12` · [Implementation queue](AGY_ROADMAP.md) · [Shared log](MILESTONES.md)

**Keep the four specialized editors.** The largest gaps are in how OpenDesk sizes the editors, protects work between saves and installs the exact editor versions it tested. There is also a confirmed presentation file preservation issue. Fix these before expanding the format list.

The comparison uses the owner’s `REA of Wps.md` for WPS Office **12.2.0.21179 on Windows**. Section numbers below refer to that report. It inventories files, registrations, signatures and tasks. The report's §§2, 26–29 and 34–35 describe the limits. WPS was never launched. Its call graph, use of a single document model, rollback behavior, speed, document fidelity and mobile behavior remain unverified. The engineering reasons below are our assessment. No WPS assets or implementation are needed.

## What users can see today

This section records the original v4.4.7 baseline. The [Android preview verification](ANDROID_QA.md) covers the subsequent changes and outstanding device checks.

A 360 × 780 touch Chromium session at device scale 2 and workspace scale 125% opened a two-page PDF containing a form and comment. The reader gave the first page **344 CSS pixels** with 8 pixels on each side. Edit PDF switched to a 960-pixel-wide virtual desktop at **37.5%** scale. All tools and Comments occupied both sides. The first page was only **about 43 CSS pixels** wide, measured from the screenshot at twice the CSS resolution. A test that only checks whether the iframe fits will miss this failure.

| Reader | After Edit PDF | Menu in the editor |
| --- | --- | --- |
| [<img src="evidence/v4.4.7/reader.png" width="180" alt="PDF reader using the phone width">](evidence/v4.4.7/reader.png) | [<img src="evidence/v4.4.7/editor.png" width="180" alt="Small page squeezed between PDF Studio panels">](evidence/v4.4.7/editor.png) | [<img src="evidence/v4.4.7/editor-drawer.png" width="180" alt="OpenDesk file drawer opened by touch">](evidence/v4.4.7/editor-drawer.png) |

The drawer button worked here. The separate reader test also opened it by swiping. The reported failure with Android system gestures still needs a device reproduction. Keep the menu button usable regardless of gesture navigation.

**Codex owns this fix.** Start with the embedded editor's layout. On narrow screens show the page first, fit it to the usable width, collapse side panels into labeled drawers and restore the active page when switching modes. A comment or form should never force permanent split panes. Make Tools, Comments, the form panel and the full ribbon reachable. Preserve selection, edits, undo and zoom through rotation and keyboard resize. Apply compact controls to Word, Grid and Deck too. Keep the current full-tool fallback until each command is accessible.

## What transfers from WPS

| Report evidence | Why it matters | OpenDesk today and the decision |
| --- | --- | --- |
| §§3–14, 30–33 show a launcher, separate Writer, ET, WPP and PDF families, shared libraries and API components. | A common entry point keeps opening files and switching editors consistent. Each editor still needs its own layout and data structures. | Windows launchers and a Win32/WebView2 shell already host four independent Rust/WASM editors. Keep the models separate. Share file identity, capabilities, save state and recovery through a versioned interface. |
| §§15–17 list Qt, CEF, UI resources, dictionaries, templates and document themes. | Tool layout, text shaping and printed pages must survive display and language changes. | OpenDesk uses an HTML shell and editor canvases. CSS can fit the outer frame while the inner ribbon remains tiny. Share scale, language and input preferences. Test engine layout, font replacement, spelling and printed output independently. |
| §§11–16 and 28 describe file registrations, a dedicated PDF engine, export tools, automation and extensions. | Opening a suffix, rendering a page and safely editing an existing file are distinct promises. | Keep the PDF.js reader and PDF Studio. Record per-format operations and limitations. Reuse the existing engine commands for tests and compact controls. Preserve originals when a conversion is incomplete. |
| §§18–21 list associations, dedicated launch targets, startup and crash helpers. | Users expect the right editor, one workspace and recoverable work. A crash helper alone proves little about drafts. | Windows already embeds WebView2, handles `WM_CLOSE`, routes files and has a previous-session banner. Test shell dispatch and restore real unsaved content. Retire the corresponding v3.6 assumptions. |
| §§22–25 and 33 show versioned folders, retained older executables, update helpers and signed components. | A partial update can strand an offline user. A release needs a known combination of shell, UI and editors. | Build from pinned inputs, verify the final bytes and retain a working version during updates. Keep Store-managed deployment separate from standalone updates. |
| §§4, 16–17, 20, 22 and 24 also list search helpers, extensions, account and background components. | Find, offline templates and opening a document without an account matter for daily work. | Improve search within recent, pinned and user-selected files. Keep enterprise services optional. Leave background indexing, mandatory accounts, paid activation, AI, push services and telemetry out of this plan. |

## What the tests establish

These are local results on Linux with touch Chromium, the shared shell, its Android bridge and real WASM files. The test simulates arrival from Android, activates Save, reads the stored copy back from IndexedDB and reopens it in an independent parser. The edit variant uses each engine's documented commands, including opt-in PDF control mode. It tests file contents separately from typing and touch accuracy.

| Editor and reported version | Unedited save | Edited save | Highest-value next test |
| --- | --- | --- | --- |
| Word 0.21.0 | 7/7 including bold text, header, footer, table, image, comment and tracked insertion | 8/8 including inserted text | Accept and reject revisions, check comment anchors, footnotes, fields, equations and section pagination in a second reader and printed PDF. |
| Grid 0.20.0 | 10/10 including inputs, formula, result 42, date, fill, comment, freeze, filter, validation and chart range | 10/10 after changing B2 from 17 to 19 and verifying the saved cross-sheet sum became 44 | Recalculate lookups, errors, dynamic arrays and pivot tables. Check refresh, chart rendering, dates, leading zeroes and quoted CSV/TSV. |
| Deck 0.20.0 | 6/6 including slide count, text position, notes, image, master/layout and fade markup | 7/7 including an inserted shape | Compare actual slide playback, inherited styles, grouped objects, charts, animations, media and exported pages. Check preview and printer settings below. |
| PDF Studio 0.23.2 | 5/5 including text/order, page sizes, form value, note position and outline. The bytes were identical. | 6/6 after rotating page one 90° and leaving page two unchanged | Edit a field, save annotations, reopen in another viewer, check rotated coordinates, merge/split and scanned OCR offline. Verify redaction output, signature status after editing and printed appearance separately. |

**Confirmed loss outside the content checks.** Both Deck saves omitted `docProps/thumbnail.jpeg` and `ppt/printerSettings/printerSettings1.bin` and their relationships. The fade still exists inside `mc:AlternateContent`. This proves loss of two package parts. Playback and the effect on actual printing remain unmeasured. Preserve compatible printer settings and regenerate a current thumbnail after edits. Check relationships and content types, view the preview and compare print settings in an independent application. Never keep a stale preview that shows removed content.

**Why the release input matters.** All four local `dist/packages/*.zip` checksums match the expected hashes in the tagged workflow. The cache manifest says 3.6.0. The editor handshake reports protocol 1 and the versions above for both input sets. Every main WASM differs between the extracted archive and the local branded build. Branding can explain byte changes. Version labels alone cannot establish which bytes passed. The first 12 hex digits of SHA-256 are shown below.

| Editor | ZIP | Main WASM from ZIP | Main WASM in local bundle |
| --- | --- | --- | --- |
| Word | `77f63a68bbaf` | `0aea7e186647` | `e450385e65e4` |
| Grid | `1cf919744f0e` | `d2fe24de45ef` | `ddb5aa5df722` |
| Deck | `1f1c3179156f` | `8ad4353a4d6a` | `0e7a6db79056` |
| PDF | `1d66e1b9e81b` | `afafa037be17` | `c60eca81ee66` |

These fixtures establish narrow examples. They leave UI command coverage, layout fidelity, other files, full formula coverage, OCR accuracy, production APK and Windows behavior open. A parser recognizing a slide fade does not test the animation.

## Architecture and work order

P0 marks work that protects user files or establishes whether a build is ready for its advertised use. P1 is important daily workflow work. P2 needs a real document or deployment requirement before implementation. The ordering is a recommendation for this project.

### P0 · AGY · Release inputs and Windows

1. **Use one verified editor set per release.** [Tagged build](../.github/workflows/publish-release.yml) and [cross-platform build](../.github/workflows/release-cross-platform.yml) can ignore extraction errors. The tagged upload checks a separate later download. [Android preview](../.github/workflows/build-android-apk.yml) also selects a mutable latest release with an older fallback. The tagged MSIX job stages UI and a launcher wildcard separately from the [offline Store builder](../microsoft-store/build-msix.ps1). The wildcard can include Setup. A clean checkout lacks the ignored engine directories.
   - Put shell and protocol compatibility, editor versions, pinned URLs, archive hashes, transformation version, final asset hashes and required files in one release manifest. Fetch once. Reuse a validated staging directory and explicit executable list across channels. Include the OCR worker, PDF.js worker, character maps, fonts, notices and launcher resources. Give online installs an explicit first-download path. Keep preview debug APKs visibly distinct from release builds.
   - Replace absolute source paths in `scripts/build-rebranded-*.py` and move branding into build configuration where possible. Account for `PatchWasmBrandStrings` on Windows. Retain upstream license and attribution content. Display the actual editor versions from the handshake instead of hard-coding the shell version in [android-bridge.js](../native-win/ui/android-bridge.js).
   - **Pass when** a missing or changed required file fails packaging, all final offline artifacts launch each promised editor without network access, and the installed hash list matches the list tested in CI. Confirm version and channel for NSIS, portable, Store, Tauri, APK, DEB, WinGet and Chocolatey before advertising each.
2. **Keep the previous version usable until the replacement starts.** In [ArtOfficeServer.cpp](../native-win/ArtOfficeServer.cpp) the module installer verifies the ZIP, then calls `RemoveDirRecursiveW(destDir)` before `ExtractZipNative`. The standalone self-update script backs up the host EXE but copies UI, loader and launchers separately. The [Node updater](../updater/index.js) has its own rollback path. Its tests exercise different code.
   - Extract to a new version directory. Validate the full set and launch a sample offline. Switch the active version atomically when documents are safe. Roll back the whole set if the first start fails. Leave Store updates to the Store.
   - **Pass when** interrupted downloads, extraction errors, low disk space, a locked file and failed first launch each leave a complete working version. Reopen a saved document offline after every failure. Install, upgrade and uninstall in both Windows scopes. Check single-window routing, split view, default apps, cloud placeholders and Store behavior. Retain the installed package hash and a passing WACK XML result. Linux staging alone cannot close this item.

### P0 · Shared shell · AGY coordinates with Codex before editing

3. **Track document state through the whole save.** The [shell](../native-win/ui/index.html) already queues saves, protects pending writes, distinguishes exports and handles failures. `pushPayloadToTab` transfers bytes after `:ready`, which means the receiver is listening. The shell has no confirmed parse result. `editVersion` advances on dirty messages, which may represent transitions rather than each edit. `saveSessionSnapshot` stores a title, editor key and path. Restoring a new tab can create a blank file. Windows atomic writes and Android IndexedDB transactions protect committed saves. They cannot by themselves reconstruct unsaved edits.
   - Introduce a negotiated interface with a stable document ID, source identity, revision number, operation ID and explicit open success or failure. Distinguish a save request, its bytes and the host's committed revision. Mark clean only through that revision. Keep existing protocol 1 engines operational during migration. Test whether any engine already persists drafts before adding another copy.
   - Store recoverable private drafts for new and changed files, with bounded retention and explicit discard. Compare the source version before replacing it. Offer recovery or conflict resolution as a separate copy. On Android distinguish the local commit from a provider export. Keep desktop Backup & Restore locked.
   - **Pass when** a slow or invalid open cannot overwrite an original, editing during a save stays dirty, cancel and disk-full retain work, and killing the app with two dirty tabs restores the latest checkpoint of each without replacing a newer external file.
4. **Make format promises precise.** The current routing inventory below comes from the [Tauri associations](../apps/desktop-tauri/src-tauri/tauri.conf.json), shell picker and `:save` handler. A format in the final column is eligible to become the active document after saving. Each operation still needs its own fixture.

| Editor | Associated file extensions | Picker additions | Host accepts as editable save target |
| --- | --- | --- | --- |
| Word | DOCX, DOC, ODT, RTF, TXT, MD | HTML, HTM | DOCX, ODT, RTF |
| Grid | XLSX, XLS, CSV, TSV, ODS, GRIDCRAFT | — | XLSX |
| Deck | PPTX, PPT, ODP, POTX, PPSX, DECKCRAFT | — | PPTX, POTX, PPSX, DECKCRAFT |
| PDF | PDF | — | PDF |

Use one registry to generate or check associations, picker filters, icons and Android intents. Track **open, view, edit, save in original format, export and known losses** per engine and platform. Inspect actual content and document type before accepting a renamed file. Where an edit could discard objects, warn before writing and offer a separate copy. Keep HTML picker-only. Test all 19 associations plus the two picker additions, misleading extensions, invalid inputs and a cancelled conversion. Preserve the original bytes on every rejected or cancelled operation.

### P0 · Codex · Phone editing and storage

5. **Make the document usable at the device's scale.** [Shell](../native-win/ui/index.html) functions `engineFitScale` and `applyResponsiveEngineViewport` fit desktop canvases by transforming the iframe and adjusting density. [Android layout CSS](../native-win/ui/android-layout.css) controls the outer UI. Implement narrow layouts in the engines or use their supported commands for compact controls where available. Feature-detect commands. Keep a path to all existing tools. Test actual text selection, cell input, shape manipulation and PDF form entry, including the first keystroke after changing cells.
   - **Pass when** users see both page edges at Fit, can read and edit without a permanently open side panel, and can open the drawer by button in Home, reader and every editor. Test a gesture with system navigation enabled. Use widths 320, 360, 390 and tablet, portrait and landscape, workspace scale 85%–140%, Android display and font scaling, cutouts, split screen, keyboard resize, rotation, RTL and accessibility focus. Capture page and tool geometry inside the editor in addition to frame bounds.
6. **Protect Android files at the provider boundary.** The [Android generator](../scripts/patch-android-project.py) imports VIEW and EDIT intents into separate local copies. The incoming path buffers bytes and Base64 with a 64 MiB cap. Save a copy uses a system destination and acknowledged chunks. A failed provider write can leave a partial external copy.
   - Stream incoming data into temporary private storage with bounded buffers, progress, cancellation and an explicit limit. Publish the local entry only after successful completion. Keep an editable copy on failure. Make any future write-back to the original an explicit choice with suitable permission and conflict checks.
   - **Pass when** two identical filenames stay distinct, cancelled or interrupted transfers leave the source intact, and local and cloud exports reopen correctly from Files after restart. Compare bytes across multiple blocks. Check below, at and above the limit, revoked access and low storage.

### P1 · Important daily work

| Area | Evidence and next change | Completion check |
| --- | --- | --- |
| **Presentation preservation** | AGY should track the lost preview and printer settings in the Deck writer or reproducible engine build. Promote this check to a failure once fixed. | A no-edit save preserves compatible settings. An edited copy has a current preview, correct relationships and usable print options. |
| **Actual platform services** | [Tauri](../apps/desktop-tauri/src-tauri/src/lib.rs) offers platform info and an atomic file write. The shell currently loads the Android bridge for any Tauri host. That bridge marks the platform Android, reports no self-update and has no handler for `/api/app/exit`. Select the adapter from the platform and expose supported actions individually. | Exercise Open, Save, Save As, Print, Exit, Updates, Default Apps and plugin controls on each target. Show errors. No visible control should silently fail. Keep Windows Store policy separate. |
| **Linux and alternative engines** | The tagged DEB starts [the Node desktop](../apps/desktop/server/index.js). It serves its own renderer and looks for `craft-web`, absent from the DEB copy list. `packages/editor-*`, `packages/formats`, `packages/core`, `packages/design-system` and `packages/craft-bridge` have a different runtime path. | Install on a clean Linux profile. Identify the renderer and editor for each format. Package the intended implementation or document the smaller feature set. Run the same file checks on that path. |
| **Reader accessibility and navigation** | [Android PDF reader](../native-win/ui/android-pdf.js) paints nearby pages to canvas. Add text selection, find, accessible reading order and links for text PDFs. Keep annotation and OCR work in PDF Studio. | Find and copy a phrase across pages, follow a link, read with assistive technology, rotate and return to the same page without unbounded bitmap growth. |
| **Fonts, language and print** | Word reported a missing font and Deck reported substituting Calibri. Check existing warnings first. Use shared language and fallback preferences, user-installable or redistributable fonts, dictionary selection, consistent units and print preview. | Compare page breaks, margins, formulas, chart labels, slides and PDF exports against known output in English, Hindi and Arabic. Verify spelling, RTL input, keyboard shortcuts, high contrast and screen-reader labels in the shell and canvases. |
| **Workspace and performance** | Existing recent files, browse, pins and templates cover common entry points. Verify real templates and useful filename search before extending them. Record cold start, memory, open, recalc, edit and save times on defined hardware. | Clearing history preserves files. Use a long DOCX, large workbook, media-heavy deck and scanned PDF. Check out-of-memory feedback, tab switching and graphics fallback with unsaved work. Compare results with the same fixtures on each release. |

### P2 · Add only after demonstrating a need

- The report names additional WPS, WPT, XLSB, XLSM, XLT, SLK, DIF, POT and DPT formats. They are outside today's normal picker list. Prioritize safe conversion of existing DOC, XLS, PPT, ODF and delimited files. Evaluate additional imports using representative customer files. Preserve unsupported embedded objects and macro content in inert test copies. Avoid adding a macro runtime to achieve file preservation.
- Verify existing mail merge, citations, envelopes, advanced formulas, presenter workflows and export features before scheduling engine changes. A missing test is an open question. A reproducible failure or repeated user need justifies work.
- Keep `packages/plugin-sdk` and `apps/enterprise-server` optional. Test existing plugin permissions, deployment, sync conflicts, WOPI and identity integrations only in the channels offering them. Offline editing must remain independent. No Qt rewrite, whole-disk search service, legacy equation executable or extra account infrastructure is justified by this comparison.

## Repeat the checks

[Recorded results and full hashes](evidence/v4.4.7/results.json) cover two sets of four editors in landscape and the branded set in portrait. Each set passed 28/28 unedited and 31/31 edited checks in landscape. Portrait passed 31/31 edited checks and the menu button opened in the reader and all four editors. These repeat the same content checks. The PPTX part loss is recorded separately in every run.

The portrait captures show [Word](evidence/v4.4.7/word.png), [Grid](evidence/v4.4.7/grid.png) and [Deck](evidence/v4.4.7/deck.png). Grid fits about 96 rows into the screen. A date rendered as hash marks in a narrow cell still had the correct date in the saved file. Verify touch selection and column resizing. Deck's thumbnail rail competes with the slide for horizontal space.

Run from the repository root with npm dependencies installed and the four local editor folders available. The local checks used Python with the [UI test dependencies](../tests/ui/requirements.txt) and Playwright Chromium. Use a new output folder for each invocation. The first command prepares an isolated Python environment.

```sh
python3 -m venv /tmp/opendesk-ui
. /tmp/opendesk-ui/bin/activate
python -m pip install -r tests/ui/requirements.txt
python -m playwright install chromium
python -B tests/ui/android_reader.py --editors
python -B tests/ui/office_fidelity.py --out /tmp/bundle-save
python -B tests/ui/office_fidelity.py --edit --out /tmp/bundle-edit
python -B tests/ui/office_fidelity.py --edit --portrait --out /tmp/phone-edit
```

Use `--modules DIRECTORY` to repeat both save modes with a verified extracted set containing `word/`, `grid/`, `deck/` and `pdf/`. The [test](../tests/ui/office_fidelity.py) keeps generated inputs, screenshots, saved copies, engine versions and checksums. The Android preview enables PDF Studio view inspection so the browser test can wait for a loaded document and check the page rectangle.

The 41 Node tests, Android manifest generator, nine-package license check, Store staging regression script and four-editor touch suite passed on Linux. [CI](../.github/workflows/ci.yml) should run the browser suite against the staged editor set and retain its results before packaging. Installation, WACK, physical Android file providers, gesture navigation and visual print comparisons remain open. Record further results and the exact tested package in [MILESTONES.md](MILESTONES.md).
