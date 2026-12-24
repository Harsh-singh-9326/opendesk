# OpenDesk Android UI/UX Revamp & Touch PDF Architecture (`v4.5.0`)

Date: 2026-12-24  
Target Audience: College students (18–25) managing lecture PDFs, study notes, assignments, sheets, and presentations on Android phones and tablets.

---

## 1. Original Problems Identified

Real-device Android feedback and screenshots (`v4.4.7`–`v4.4.9`) exposed critical architectural and usability defects:

1. **Shrunken Desktop Canvas Inside Phone Viewports (`pdfcraft` WebGL/`egui`):**
   - `Edit PDF` and `Blank PDF` opened the desktop Rust `pdfcraft` UI inside an iframe scaled by `0.5–0.65×`.
   - Internal sidebars (`All tools`, `Create a PDF`, `Open File`, `Preferred tools`) rendered at `7–9 px` equivalents — unreadable and impossible to tap reliably without misfiring into `Create a PDF` or `Open`.
   - Desktop chrome (`🏠 Home`, `+ Open...`, `File | Edit | View | Sign | Window | Help`, and an external `💬 Discord` strip) appeared inside the phone editor and trapped users inside nested desktop screens.
2. **Broken Mobile Touch Gestures:**
   - Defaulting Studio to desktop `Select` blocked 1-finger panning; 2-finger pinch-to-zoom did not work natively on the WebGL canvas; zoomed horizontal reader drags near the left bezel accidentally pulled open the navigation drawer.
3. **Reader Performance Lag & Visual Flashing:**
   - Initial `paint()` rendered a full multi-megapixel canvas, blocked the JS thread scanning up to 4M pixels in `contentBounds()`, destroyed the canvas, and rendered a second time.
   - `refresh()` cleared rendered bitmaps (`slot.replaceChildren()`) before replacement canvases finished, causing blank flashes on zoom/rotation.
4. **Outdated Desktop-First Home & Non-Working Android File Actions:**
   - Android Home showed desktop table metaphors, lacked an always-visible search pill, lacked list/grid/sort switching, lacked Android implementations for `/api/file/rename`, `/api/file/duplicate`, and `/api/file/delete` (showing `Windows Recycle Bin` wording), and squished browser-style tabs into the narrow mobile top bar.

---

## 2. Design Decisions & Architectural Shift

### Why Material Design 3 + Option 1 (`PDF.js` + `pdf-lib`)
Instead of wrapping CSS around desktop `egui` canvases on Android PDF, **Android now runs a 100% touch-native `PDF.js` + `pdf-lib` PDF Viewer & Editor**, while **Windows/Linux desktop preserves full `PDF Studio` (`pdfcraft`) untouched**:

- **Zero desktop `pdfcraft` iframe on Android:** Eliminates `Create a PDF`, `All tools`, `🏠` nested home, `File/Edit` menus, and `Discord` completely from phones.
- **Material Design 3 Visual Identity (`native-win/ui/android-layout.css`):**
  - Clean tonal paper palette (`--md-bg: #f5f7fb`, `--md-surface: #ffffff`, cobalt primary `#1a56db` in light mode; `#101217` / `#191c23` / `#7aa8ff` in dark mode) with semantic file-type badges (`Word`, `Excel`, `Slides`, `PDF`).
  - Consistent corner radii (`10px` / `16px` / `22px` / `28px`), `>= 48dp` interactive targets, safe-area top/bottom/side insets, and reduced-motion support (`prefers-reduced-motion` + `[data-motion="reduced"]`).
- **Predictable Android Back Handling (`popstate`):** Closes modals → closes open drawers/sheets → exits active annotation/search sub-tool back to `Hand` → returns from active document to Home.

---

## 3. Screens & Components Redesigned

1. **Android Home Screen (`renderAndroidHome` in `native-win/ui/index.html`):**
   - Clean M3 top bar (`☰`, logo + `OpenDesk`, Theme toggle, Settings) with desktop tab-strip and extra `+` clutter hidden on narrow mobile viewports (`+ New` lives in the primary Home CTA and Bottom Nav).
   - Global search pill (`#md-home-search`) with instant clear `✕`.
   - 2-up Hero action cards (`Open File` + `Create New`) and 4-app quick-create tiles (`Blank PDF`, `Word Doc`, `Sheet`, `Slides`) + Templates shortcut.
   - Segmented `Recent` / `Pinned` switcher, sort dropdown (`Latest`, `Name`, `Size`), list/grid layout toggle, file-type filter chips (`All Types`, `PDF`, `Word`, `Excel`, `Slides`), and friendly empty states.
   - M3 bottom navigation focused cleanly on 4 primary destinations: **`Home`**, **`New`**, **`Files`**, **`Settings`**.
2. **File Management (`native-win/ui/android-bridge.js` & `index.html`):**
   - Implemented real IndexedDB handlers for **`/api/file/rename`**, **`/api/file/duplicate`**, and **`/api/file/delete`** (with clean `400` validation and Android-appropriate `"Delete Local Copy"` messaging).
   - File cards expose `★` Pin/Unpin and `⋯` contextual actions (`Open`, `Pin`, `Rename…`, `Duplicate Copy`, `Export / Save a copy…`, `Delete Local Copy…`).
3. **Touch-Native Android PDF Viewer & Editor (`native-win/ui/android-pdf.js`):**
   - **Modes Bar (`[data-mode-strip]`):** 1-tap readable pills for **`✋ Hand`**, **`🔤 Select`** (real `PDF.js` `TextLayer`), **`🖍 Highlight`**, **`✏️ Draw`**, **`T Text`**, **`💬 Note`**, **`✍ Sign`**, **`🧹 Erase`**, and **`📄 Pages`**.
   - **Contextual Sub-Bar (`[data-context-bar]`):** Color swatches (`Red`, `Blue`, `Black`, `Green`, `Amber`), stroke widths (`Thin`, `Med`, `Bold`), inline **Find in PDF** (`▲` / `▼`), and **`Done`** pill — never overlapping document content.
   - **Interactive Overlay Layers:** Resolution-independent SVG annotation layer (`viewBox` in PDF points mapped via `viewport.convertToPdfPoint` for exact rotated/zoomed fidelity) + interactive HTML AcroForm widgets (`input` / `checkbox`).
   - **Signature Pad & Page Organizer (`openPdfPageOrganizer`):** Finger signature modal (`<canvas class="pdf-sig-canvas">`), live page thumbnail grid with Rotate 90° CW, Move Earlier/Later, Insert Blank Page, Delete Page, and Merge Another PDF.
   - **Real `.pdf` Saving (`saveAndroidPdfTab` + `pdf-lib`):** Compiles vector ink, highlights, underlines, text, notes, signatures, page edits, and form values into standard `.pdf` bytes stored atomically in IndexedDB with Undo/Redo stacks (`#btn-mob-undo` / `#btn-mob-redo`) and 1-tap `Export to Files…`.
   - **Searchable Tools Sheet (`renderMobileRightDrawer`) & Landscape Rail:** `48dp+` categorized sheet (`All`, `Annotate`, `View & Find`, `Pages`) + book outline navigation + floating edge rail in landscape `(min-width: 580px) and (max-height: 480px)`.

---

## 4. Performance Optimizations

- Replaced 4M-pixel synchronous `contentBounds()` scan + double render with cached `≤ 96 px` thumbnail probing (`measureMargins`, `< 1 ms` per page) and single high-res `PDF.js` paint.
- Retained existing rendered page canvases during pinch/zoom/rotation (`release(slot, true)`) until replacement bitmaps finish rendering — eliminating blank flicker.
- Kept `.pdf-annot-svg` non-blocking (`pointer-events: none`) in `Hand` mode so compositor 1-finger pan/scroll and 2-finger pinch zoom run cleanly at native WebView frame rate.
- Lazy-loaded `pdf-lib` (`vendor/pdf-lib/pdf-lib.esm.js`) only when creating a blank PDF or saving/organizing pages, keeping initial PDF open minimal.

---

## 5. Files Modified

- `scripts/patch-android-project.py` — Bundles `node_modules/pdf-lib/dist/pdf-lib.esm.min.js` + `LICENSE.md` alongside `pdfjs-dist` into `native-win/ui/vendor/`.
- `.gitignore` — Ignores generated `native-win/ui/vendor/`.
- `native-win/ui/android-layout.css` — Material 3 tokens, Home/Browse responsive cards, 4-destination bottom nav, touch PDF canvas/layers/sub-bar/sheet styles, landscape rail, reduced motion.
- `native-win/ui/android-pdf.js` — Touch-native `PDF.js` + `pdf-lib` viewer, annotator, AcroForms, search, outline, undo/redo, page transforms, and binary PDF export.
- `native-win/ui/android-bridge.js` — Added `idbDelete`, `/api/file/rename`, `/api/file/duplicate`, `/api/file/delete` (`400` on empty path), and `4.5.0` metadata.
- `native-win/ui/index.html` — Android M3 Home (`renderAndroidHome`), unified `openPdfReader` routing (desktop `pdfcraft` preserved strictly for desktop), `saveAndroidPdfTab`, `openPdfPageOrganizer`, Header Undo/Redo/Save, searchable PDF Tools sheet, Android `popstate` back stack, and Android Delete wording.
- `tests/ui/android_reader.py` & `tests/unit/shell-compatibility.test.js` — Updated & expanded automated coverage for the redesigned Home, ink draw, Undo, `pdf-lib` real `.pdf` save, Blank PDF, and Android file management APIs.
- `README.md`, `docs/MILESTONES.md`, and version metadata (`4.5.0`).

---

## 6. Verification Results & Before/After Evidence

- **Before (`v4.4.7` / `v4.4.9`):** `docs/evidence/v4.4.7/editor.png` (shrunken desktop canvas with 2 left/right panels) & user WhatsApp captures (`All tools` / `Create a PDF` / `Discord` desktop chrome on phone).
- **After (`v4.5.0` screenshots captured in touch Chromium 360×780 DPR 2):**
  - `docs/evidence/v4.5.0/android-home-light.png` & `docs/evidence/v4.5.0/android-home-dark.png`
  - `docs/evidence/v4.5.0/android-pdf-clean.png`
  - `docs/evidence/v4.5.0/android-pdf-draw.png`
  - `docs/evidence/v4.5.0/android-pdf-tools-sheet.png`
  - `docs/evidence/v4.5.0/android-pdf-pages-organizer.png`
- **Automated Tests Run After Final Edits:** See latest entry in `docs/MILESTONES.md`.

---

## 7. Remaining Limitations & Recommended Next Steps

1. **Other 3 Android Editors (`Grid` / `Word` / `Slides`):** Still render responsive scaled desktop WASMs until Stages 3–5 build matching touch-native mobile shells (`packages/editor-*` / `packages/formats/*`).
2. **Specialist Legacy PDF Ops on Mobile:** Features outside `pdf-lib` (encrypted PDF password removal, redaction scrubbing, offline OCR) remain desktop `PDF Studio` features on `v4.5.0` unless wired headless later.
3. **Android Release Signing & Physical Device QA:** Configure a persistent release keystore in GitHub Actions so future Android APKs upgrade cleanly in-place without signature mismatch (`v4.4.7`/`v4.4.8` had different dynamic debug keys), and validate `v4.5.0` on an ARM64 Android phone.
