# OpenDesk architecture and remaining work for AGY

Read the newest entry in the [shared milestone log](MILESTONES.md) before choosing a task. Both AGY and Codex follow the [repository instructions](../AGENTS.md) and append each completed milestone there.

## Android design review

Start with the [four-editor interaction plan](MOBILE_DESIGN.md), [interactive study](MOBILE_STUDY.html) and [command audit](MOBILE_COMMANDS.csv). The user approved the direction and requested planning first. Implementation begins with a real PDF workflow after review.

## Android PDF v4.4.8 release blocker

AGY acknowledged the device report. Codex owns Android. This is a proposal pending review. Preserve every existing command. Defer changes to other editors until PDF works on a phone.

- **Reported on device.** Little visible improvement, cramped appearance, stalls, unreliable one-finger movement, small unreadable tools and inaccessible right-side options. Earlier reports include overflow, tiny or partial pages and unreliable left navigation. Excel and other editors are unverified by the user this round.
- **Navigation first.** Reproduce separately in Reader and Edit PDF. In native-win/ui/index.html inspect watchMenuSwipe, zoomEngine and the Ribbon/Move toggle. In android-layout.css inspect pointer capture by the editor and the move-viewport rule. One finger should scroll continuously or pan a zoomed page without a mode switch. Reserve drawing for an explicitly active tool. Keep pinch zoom and a visible Hand action. An edge swipe must not steal a pan. Provide a visible Pages button.
- **Controls.** The reader hides the right drawer. The editor scales its desktop canvas and tools together. Put labeled controls outside that transform, with 48 dp minimum targets. Show Pages, Edit and Tools in portrait. Open a scrollable bottom sheet with labeled commands. In landscape collapse stacked bars into a compact rail and show only the active tool options. Offer landscape on entering Edit without requiring rotation. Preserve document, page, focus, zoom, selection, undo and unsaved changes during resizing. Map all PDF commands to the engine API and list missing bindings before removing any desktop access.
- **Performance.** Profile android-pdf.js on device. contentBounds reads all pixels and paint can render the page twice. Compare against single-pass rendering. Keep the last bitmap while zooming, measure frame times and memory and move optional margin analysis off the scrolling path if confirmed.
- **Release evidence.** Record actual ARM64 phone, Android and WebView versions, display scale and touch traces. On a normal PDF, long scan and mixed-orientation form, test one-finger scrolling, zoomed pan, both menus, annotation, rotation mid-edit, undo, save and reopen. Repeat at larger text and display settings. Check for dropped frames and page jumps. Verify every command remains reachable. Browser screenshots and file checks alone cannot close this item.

References include [Acrobat mobile editing](https://helpx.adobe.com/acrobat/mobile/edit-text-images/edit-text.html), [Xodo input modes](https://feedback.xodo.com/support/solutions/articles/35000202905-stylus-and-fingers), [Android touch targets](https://developer.android.com/guide/topics/ui/accessibility/apps) and [adaptive windows](https://developer.android.com/develop/adaptive-apps/guides/use-window-size-classes).

## Resume from here

The [v4.4.7 comparison with WPS](OPENDESK_WPS_COMPARISON.md) covers commit `b3a7d12` on 23 December 2026. Read it before starting a feature. It explains why each change matters and how to verify it. Check tracked and untracked work with `git status --short` and preserve it.

| Order | Owner | Next work and required evidence |
| --- | --- | --- |
| 1 | AGY | Pin and stage one verified editor set before building release artifacts. Reject missing payloads. Test the staged bytes and keep their digests. Install Windows updates into a new directory and prove offline recovery after interrupted extraction and failed startup. |
| 2 | AGY with Codex | Agree on document IDs, load results, revision-aware saves, recoverable drafts and per-format capabilities before changing the shared shell. Test cancellation, conflicts, interrupted saves and two dirty tabs. Keep desktop Backup & Restore locked. |
| In parallel | Codex | Fix the tiny full-editor page and tool sizing on Android. Verify touch input, drawer gestures, keyboard, rotation and export on a device. The [phone comparison](OPENDESK_WPS_COMPARISON.md#what-users-can-see-today) shows why passing frame-size checks alone is insufficient. |
| Before release | AGY | Test the intended Windows package and retain the WACK XML. Investigate the dropped PPTX thumbnail and printer settings, check the remaining formats and publish accurate limitations for each channel. |

Claim shared files in [MILESTONES.md](MILESTONES.md) before editing. Append the test outcome and next action at each milestone. Leave AI, mandatory cloud accounts and unrelated background services outside this queue.

The Store manifest, assets, packaging scripts and submission copy already exist. A Linux build produced the unsigned v4.4.4.0 MSIX. Its 151 payload files matched staging after SDK unpack. The next Store check is installation and WACK on Windows using a build of the intended version. See the shared log for artifact hashes.

The current checkout passed 41 Node tests. The Android manifest generator check and license verifier also ran successfully. The previous handoff records a successful Windows cross-build. Installed Windows behavior, WACK certification checks, physical Android file export and complex document fidelity still need evidence. Keep desktop Backup & Restore locked. The Store target uses Store-managed signing, with no paid certificate or Azure dependency. Public release and final Store submission require owner approval. [Prior handoff](../CODEX_HANDOFF.md) · [Compatibility audit](COMPATIBILITY_AUDIT.md)

## Where a change belongs

| When working on | Start here | Boundary to preserve |
| --- | --- | --- |
| Windows open, save, launch, update and associations | `native-win/ArtOfficeServer.cpp`, `installer/windows/`, `microsoft-store/` | The native host owns file dialogs and disk writes. The standalone installer and Store package have different update and association behavior. |
| Tabs, dirty state, editor routing and platform settings | `native-win/ui/index.html` | The shell sends documents to four iframe editors and handles their save messages. Exercise the full open → edit → save → reopen path. |
| Document layout, formulas, slide rendering and PDF operations in shipped builds | `bundled-modules/{word,grid,deck,pdf}`, `scripts/build-rebranded-*.py` | Record the engine version and input artifact. Apply durable fixes in the engine source or reproducible build step. Generated bundles are ignored by Git. |
| Android file intents, local copies and export | `apps/desktop-tauri/`, `native-win/ui/android-bridge.js`, `scripts/patch-android-project.py` | IndexedDB holds the local document. Export to a provider goes through the Android picker and native bridge. Change the generator so fixes survive project regeneration. |
| Android display scaling, PDF reading and touch controls | `native-win/ui/index.html`, `native-win/ui/android-layout.css`, `native-win/ui/android-pdf.js`, `tests/ui/android_reader.py` | Keep interface scale separate from document zoom. Edit PDF passes the original document to PDF Studio. Run `python3 tests/ui/android_reader.py` with local npm dependencies, Python Playwright and Chromium. Add `--editors` with all four engines in `bundled-modules/` to exercise the real canvases. |
| Node desktop and enterprise workflows | `apps/desktop/`, `packages/formats/`, `apps/enterprise-server/` | JavaScript codecs have independent coverage. Record which implementation passed each fixture. Enterprise services remain optional for offline editing. |
| Release artifacts | `.github/workflows/`, `scripts/build-windows-launchers.sh`, `microsoft-store/` | Trace each installer, module and APK to the same intended release and retain its checksum. |

## Release verification checklist

1. **MSIX staging and Linux package verification completed.** The builder updates Identity.Version through XML. CI exercises version overrides and missing launcher, loader and WASM failures. Both manifests use the schema-defined uap5 execution alias. The packaged editor inputs and unpacked files were verified. [Pinned inputs and staging instructions](../microsoft-store/README.md)
2. **Exercise the actual package on Windows x64.** Build the unsigned upload artifact with the free Windows SDK. Build a separate locally signed test copy on a disposable Windows profile with the test certificate trusted there. Make the validator fail when a requested package, SDK tool or successful WACK result is missing. Retain the package hash and inspect the WACK XML result. Launch offline, open each editor, save and reopen, double-click files into one window, exercise Split View and check Store-managed settings and clean uninstall. Separately test fresh install, upgrade and uninstall of both standalone scopes, Open With, Send To, and cloud-only file feedback. [Store build instructions](../microsoft-store/README.md)
3. **Prove format support in packaged editors.** Inventory all 19 associations and both HTML picker suffixes. For each record platform, module version, fixture, read/edit/export support, and preserved or lost features. Start with DOCX, XLSX, PPTX and PDF. Edit a copy offline, reopen it in an independent reader and compare the features in the table below. Check content against the selected format, preserve originals during conversion, and warn before a lossy save. Record unsupported operations in the user guide.
4. **Verify Android touch and storage on a device.** Open a mixed-orientation PDF offline from Files. Confirm both page edges are visible at Fit, pinch to zoom, rotate on page two and verify the page stays in view. Test the menu button and left swipe-in with Android gesture navigation enabled on Home, in the reader and inside the full editor. Check the new Ribbon → Move → Edit → Fit sequence at small and large Android display settings and 85%–140% workspace scale. Verify touch targets, rapid input after cell selection, keyboard dismissal and system bars on a narrow phone.

   Open two same-name documents from different sources, cancel and retry Save a copy, export through local and cloud providers, restart and reopen from Files. Compare exported bytes, including multi-block transfers. Exercise low storage, revoked access, interrupted writes and the 64 MiB incoming limit. Keep the local copy recoverable after failure. Treat optional write-back to an original as a separate feature requiring persisted URI permission and explicit destination selection.
5. **Finish platform-specific controls.** Give update, exit, default-app and plugin controls a platform capability check. Test that each offered action has a working handler, that errors reach the user, and that the locked backup screen stays locked. Cover Windows Store, standalone Windows and Tauri/Android separately.
6. **Check the release inputs first.** Reuse the verified payload in the Android and desktop workflows. AGY removed the hard-coded Android upload target in v4.4.5 and added the reader dependencies to the tagged build in v4.4.6. Verify the tagged APK and desktop assets land on the intended release. Choose and document the intended Android release build/signing configuration (the current workflow builds a debug APK). On a clean checkout, verify artifact versions, checksums, offline launch and retry after a failed build.
7. **Prepare the owner’s Store review.** After Windows QA, collect real screenshots, confirm the public privacy link, and prepare listing, age ratings, package and capability notes for Store ID 9NX1N1WR6H2G. Preserve Free, Public, Direct link only, no trial and release ASAP. Present the WACK result, outstanding limitations and draft listing to the owner before final submission. [Submission checklist](../microsoft-store/submission-checklist.md)

## Editor feature backlog

The [tested fixtures and limits](OPENDESK_WPS_COMPARISON.md#what-the-tests-establish) cover a first edit in all four editors. Use the [repeatable browser checks](OPENDESK_WPS_COMPARISON.md#repeat-the-checks) on the release payload. Each candidate below needs a fixture before implementation. If it already works, record the result and close the item.

| Editor | First preservation fixture | Follow-up features and checks |
| --- | --- | --- |
| Word | DOCX with styled paragraphs, headers, tables, images, comments and tracked revisions. Compare placement, text and review markup after a small edit. | Footnotes, equations, citations, mail merge, custom envelope setup, page layout and font substitution reporting. Exercise long-line caret movement and closing one of two dirty documents. |
| Excel | XLSX with two linked sheets, formulas, dates, styles, charts and a pivot. Change an input, recalculate, reopen and compare formulas and results. Test CSV and TSV separately for delimiter and text fidelity. | Dynamic arrays, lookup functions, pivot field dragging and existing-sheet placement, data cleaning, crash recovery and large-workbook memory use. Evaluate XLSB and legacy imports with fixtures. |
| Presentation | PPTX with a slide master, embedded image, speaker notes and transitions. Edit one slide and compare slide count, positions, notes and playback. | Verify thumbnail collapse, SVG/PDF export, presenter view, animations, SmartArt, embedded media, template and slide-show formats. Document how unsupported objects survive saving. |
| PDF | Multi-page PDF with searchable text, annotations and a filled form. Save a copy and compare page order, text, field values and annotation positions. | Offline OCR, merge/split/rotate, redaction output, print fidelity, PDF/A export, signature status after edits and large-file memory use. Test offline Office-to-PDF conversion for each supported source. |

## Improvements after the release checks

- **One format registry.** Generate or validate host filters, file associations, Android intent filters, editor icons and user-facing format labels from one versioned list. Preserve HTML as picker-only. Check hidden extensions, upgrade behavior and icon caching before deciding whether CSV and XLSX need separate ProgIDs.
- **Mobile editing and accessibility.** Move compact ribbons and reader controls into the editors, add touch selection and accessible zoom, and stream large incoming files to reduce Base64 memory overhead. Test 320 px and 390 px portrait widths, landscape, tablet, split screen, rotation during typing, keyboard dismissal, RTL, screen-reader labels and focus order.
- **Reliability and speed.** Benchmark cold start, idle CPU and peak memory with a large workbook and PDF. Exercise interrupted saves, engine reload and graphics fallback. Record hardware, fixture size and baseline, then compare the same workload after each change.
- **Shared workspace.** Verify recent and pinned file search, templates, offline first launch, keyboard shortcuts and localized shell labels across editors. Check that clearing history preserves documents. Keep desktop recovery work scoped to save integrity and existing behavior.
- **Advanced compatibility.** Evaluate legacy conversion and macro-enabled document preservation using inert fixtures. Expose precise import/export limits and offer a separate converted copy. Reconcile the capability matrix, README, user guide and Store listing with measured results.
- **Optional enterprise deployment.** Exercise existing SSO/RBAC, audit, sync conflicts, WOPI and plugin permissions through their supported entry points. Verify Docker/Helm startup and server backup recovery with a sample deployment. Track enterprise results separately from desktop release evidence.

## Instructions to give AGY

Resume the next open action from the [shared milestone log](MILESTONES.md). Use the smallest fixture that reproduces the issue. If Windows SDK or a physical Android device is unavailable, leave that check open and continue independent fixture and CI work. Supply the package hash, WACK report and device results when available. Keep publication behind the owner’s approval.

Run the baseline from the repository root after changes:

```sh
node --test tests/*.test.js tests/unit/*.test.js tests/integration/*.test.js tests/installer-updater/*.test.js
python3 tests/android_manifest.py
npm run verify:licenses
```
