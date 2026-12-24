# Android preview verification

OpenDesk 4.4.7 · Android ARM64 and x86_64 · 24 December 2026

The preview package uses `org.opendesk.suite.preview`. Its storage is separate from the main app. Test with copies. **Save** keeps a local document. **Save a copy to device** opens the Android provider picker.

## Repeatable checks

Install tests/ui/requirements.txt and Chromium via Playwright. Use the browser tests with the same four module folders used for the APK. From the repository root, run the following in the Python environment with Chromium installed. The output directory must be new.

```sh
python3 tests/android_manifest.py
node --test tests/unit/shell-compatibility.test.js
python3 -B tests/ui/android_reader.py --editors
python3 -B tests/ui/office_fidelity.py --portrait --edit --out /tmp/opendesk-android-edits
```

| Check | What the test covers |
| --- | --- |
| Home and dialogs | Shell widths spanning 280 to 1024 CSS pixels and workspace settings from 85% to 140%. |
| PDF reader | Automatic white margin removal, full-width Fit, double tap, zoom, page changes and rotation. A short last page has room to scroll into view. |
| All editors | Tap the menu and swipe from within an actual editor iframe. Use Ribbon, Move, Edit and Fit. Resize through portrait, short landscape, keyboard-height and tablet viewports. |
| PDF Studio | Start on page two of a mixed-orientation PDF, verify the active page, switch pages, open Tools, restore Fit and use Scroll. Inspect the page rectangle inside the editor for centering and visibility. |
| Editing | Insert Word text, change a Grid input and check the calculated sum, add a slide shape and rotate one PDF page. Editor commands perform the edits. The test taps the shell controls and checks the saved files with independent parsers. |
| Storage | Cancel and retry Save a copy. Check acknowledged blocks, output name, size and every byte. Reload the page and compare the stored file with the exported copy. Chromium simulates the Android message port. |

The [baseline screenshot](evidence/v4.4.7/editor.png) shows the squeezed page before this change. On a simulated 360 × 780 phone at 125% workspace scale, the first page grew from about 43 to 248 CSS pixels after the panels collapsed and the editor centered the page. PDF Studio may briefly display a desktop F8 hint. Tap **Tools** or **Ribbon** to show tools on a phone. The full ribbon can require panning.

## Opening scale in the second preview

Grid opens at 100% on a 320–412 CSS pixel phone at the standard workspace setting. Larger settings can enlarge the grid while preserving at least 320 logical pixels for controls. Short windows still scale down to make room for the keyboard and sheet.

The PDF reader checks each rendered page for white side margins and enlarges the visible content by up to 2×. Full-width artwork and nonwhite backgrounds can leave the opening size unchanged. Double-tap to magnify a region and tap **Fit** to show the full paper width. The original document, exports and PDF Studio editing view retain their page boundaries.

## Native device coverage still open

The [Windows emulator kit](../tests/android/README.md) targets Android 15 x86_64. See SHA256SUMS.txt inside the kit for the exact APK digest. The ZIP includes the APK, launcher, guide, checksums and four generated documents. The Windows launcher has only been checked statically.

The Linux build host had no attached phone or hardware acceleration. The Android 15 software emulator repeatedly restarted system services during installation. Native launch remains unverified. The browser tests exercise real editor code with simulated Android input and storage callbacks. Package verification checks files, identity and signing. Neither check establishes installed WebView behavior.

On an ARM64 phone, test cold and warm launches from Files with two documents sharing a name. Check the drawer button and swipe while Android back gestures are enabled. Verify keyboard input, cutouts, display and font scales, rotation, multi-window, reading and editing with a real provider. Export to local and cloud storage, cancel and retry, force-stop, reopen and compare the exported documents. Include revoked access and incoming files near the 64 MiB limit. Record actual device, WebView version, package SHA-256, results and remaining failures in [MILESTONES.md](MILESTONES.md).
