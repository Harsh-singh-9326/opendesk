# OpenDesk compatibility audit and release plan

Local development build based on 4.4.4, 22 December 2026. No release published.

## Scope and implementation

The Windows C++ host and the Tauri WebView load the shared shell in
`native-win/ui/index.html`. That shell hosts four WebAssembly editors in
iframes. Windows uses native file APIs. Tauri currently loads the Android
bridge, which stores document copies in IndexedDB. The Node test server
uses separate JavaScript format implementations. A successful Node round trip
does not establish that the shipped editor preserves the same document.

| Module | Windows and Tauri associations | Additional picker formats | Windows launcher |
| --- | --- | --- | --- |
| Word | DOCX, DOC, ODT, RTF, TXT, MD | HTML, HTM | Blue W |
| Excel | XLSX, XLS, CSV, TSV, ODS, GRIDCRAFT | | Green X |
| Presentation | PPTX, PPT, ODP, POTX, PPSX, DECKCRAFT | | Orange P |
| PDF | PDF | | Red PDF |

This inventory describes routing only. HTML remains available through Open to avoid claiming browser associations. Windows displays the registered icon when the corresponding OpenDesk application is the selected handler. Other defaults, pinned shortcuts and cached icons can vary. Use the full installer for an existing install so that all four launcher binaries are replaced.

### File safety and Android export

- Recent and Browse label the exact suffix, including XLSX versus CSV. The shared shell and Windows host reject unsupported extensions before dispatch. The picker accepts 21 extensions. These checks classify filenames only.
- The shared save handler rejects a different extension from the format supplied by the editor. Cross-editor exports and exports such as PNG leave the original tab and its unsaved changes intact.
- Android Save writes to OpenDesk storage. **Save a copy** in the save notification, document drawer or More menu requests an Android system destination. Each copy uses a new picker request. Editing a local copy never updates the original provider URI. The Android generator uses ACTION_CREATE_DOCUMENT and sends 24 KiB blocks after acknowledgment. Only a successful close after the expected byte count triggers confirmation. A provider failure can leave an incomplete destination. The local file remains available.
- Android Browse lists stored document keys independently of Recent. Clearing the history keeps documents accessible. Saving preserves pinned status. The shared Tauri bridge hides Windows-specific file commands and returns an explicit unavailable response for unknown endpoints.
- The Android manifest generator reads the 19 associations from the Tauri configuration and refreshes its generated filters on repeated runs.

### Previous changes

- Replaced the shared launcher icon with per-editor resources. Verified nine embedded PNG sizes per executable, from 16 through 256 pixels.
- Aligned Windows dialogs, both current NSIS installers, Tauri associations, Android path filters and the shared file input. Uninstall removes the suite's OpenWithProgids entries. The shared shell supplies Android routing.
- Made the editor stage follow available height and tablet width. Preserved horizontal position on keyboard resize and recalculated on rotation. Added landscape touch controls, larger buttons and cutout padding. Disconnect old observers when an engine reloads.
- Separated Android picker events from fallback events. Isolated equal filenames and Save As copies. The Android generator now checks readiness before reading, uses a worker thread and enforces the 64 MiB incoming intent limit during streaming.
- Implemented manual Android snapshots, respected automatic backup preferences and retention, removed expired backup content and made Restore As produce a separate local copy.

## Priorities before a public release

| Priority | Gap and evidence | Implementation and acceptance check |
| --- | --- | --- |
| P0 | Android device copy needs native validation. Reopening and writing to an original external URI are separate features. | Test ACTION_CREATE_DOCUMENT with local and cloud providers. Add persisted URI grants for optional write-back to an existing original. Reopen from Files after restart and compare bytes. Test revoked grants and full storage. |
| P0 | File routing and import fidelity are different. Node tests do not cover the bundled WASM editors. | Create a capability table per engine for read, edit, export and preservation. Validate actual file content before editing. For each listed type, open a fixture in the packaged editor, edit, save a copy and reopen in an independent reader. Compare formulas, layout, images, annotations and page counts. Keep originals untouched on conversion. |
| P0 | Desktop and mobile still share settings and some desktop labels. | Define a platform capability list for the remaining update, exit and plugin actions. Test that each visible action has a real handler and failures reach the user. |
| P1 | Editor toolbars still have a desktop minimum width. Reader mode assumes a fixed ribbon crop. Intent transfer still creates a large Base64 string. | Add editor-level compact ribbons, touch selection and accessible zoom. Replace Base64 with streamed file access. Exercise typing, pinch, split screen, RTL and keyboard dismissal on physical devices. |
| P1 | A launcher icon identifies the editor family. CSV and XLSX share one icon. | Consider distinct ProgIDs for high-use formats if needed. Test Windows hidden extensions, Open With, Send To and cached icons after upgrade. |
| P1 | Filters and registry lists are maintained in multiple languages. Legacy Node and current Windows versions differ. The Android workflow downloads latest engines. | Generate metadata from one versioned format list. Pin engine versions and digests per release. Build Windows, Android and Tauri from a clean checkout and verify packaged versions and checksums. |
| P2 | Additional requested parity requires evidence of preservation. | Evaluate XLSB import, macro-enabled Office formats, legacy conversion, font substitution reporting and a compatibility warning before lossy saves. Avoid registering additional formats until fixture tests pass. |

## Verification record

- 33 of 38 Node tests passed, including all 12 shell compatibility tests. Five require a loopback listener denied by the workspace. Rerun desktop, enterprise, installer/updater and security integration tests plus the performance benchmark on a network-enabled test runner.
- Android manifest regeneration and Kotlin template checks passed. The device copy test reconstructed 60,001 bytes across three blocks and exercised cancellation and failure responses with a simulated native port. Kotlin was not compiled. Bridge tests use simulated storage and picker events. Geometry tests exercise the layout function with simulated dimensions. Chromium startup was denied and no Android SDK or device was available.
- License verification passed. The native Windows host, suite launcher, four editor launchers and online and offline installers compiled. These are unsigned local builds. No Windows runtime was available.
- Before release, check fresh install and upgrade in both Windows scopes, double-click each association, verify default-app choice, uninstall and check for stale entries. On Android test 320 and 390 pixel portrait widths, landscape, tablet, rotation during editing, two same-name files, restoring a copy and a file larger than the intent limit.
