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
- Lazy-loaded `pdf-lib` (`vendor/pdf-lib/pdf-lib.esm.js`) and per-app OOXML engines (`fflate`, `jszip`, `docx-preview`, `docx`, `pptxgenjs`, `marked`, `turndown`) on demand so initial launch stays fast.

---

## 5. Architecture & Files (`v4.6.0` Full 4-App Touch Upgrade)

- `native-win/ui/android-icons.js` — 108 crisp Lucide stroke SVG icons (ISC License) replacing all UI/toolbar emojis across Home, Drawers, PDF, Excel, Word, and Slides.
- `native-win/ui/android-layout.css` — Material 3 tokens, spring bottom-sheet/drawer motion (`cubic-bezier(.22, 1, .36, 1)`), active pill animations, reduced-motion guard, and responsive styles across Home + all 4 touch workspaces.
- `native-win/ui/android-pdf.js` — Upgraded PDF Pro: Paged swipe vs Vertical scroll, Sepia/Night reading themes, floating Page pill, clickable links, Text Selection action popover, Strike/Squiggly, Bezier Ink + Marker opacity, Shapes (`Rect`/`Oval`/`Line`/`Arrow`), Stamps, Reusable Signature Library, Watermark & Page Numbers, Duplicate/Extract/Image-to-Page, Comments inspector, and binary `.pdf` save.
- `native-win/ui/android-grid.js` — Touch-native Excel Pro (`fflate` OOXML R/W + 50+ recursive-descent Excel formulas, Selection Stats Pill, Function Catalog modal, Charts, PivotTables, Sort/Filter/Merge/Freeze).
- `native-win/ui/android-word.js` — Touch-native Word Writer (`docx-preview` reader + `docx` writer + `marked`/`turndown`, Reflow vs Print Page view, Sepia/Night paper, Table row/col controls, Image insertion, Outline, Find & Replace, Page Setup).
- `native-win/ui/android-deck.js` — Touch-native Slides Studio (`fflate` + `PptxGenJS`, auto-fitted 16:9 stage, drag & resize handles, element action bar, Shapes/Tables/Charts/Images, Filmstrip, Speaker Notes, Fullscreen Present Mode with swipe + laser pointer).
- `native-win/ui/android-bridge.js` & `native-win/ui/index.html` — IndexedDB `/api/file/{rename,duplicate,delete}`, Android M3 Home, unified routing across all 4 touch editors (`openPdfReader` / `openAndroidNativeEditor`), unified `saveAndroidNativeTab`, searchable M3 Tools sheets, and Android `popstate` Back stack.
- `scripts/patch-android-project.py` & `docs/THIRD_PARTY_LICENSES.md` — Offline vendor staging (`vendor/pdfjs/`, `vendor/pdf-lib/`, `vendor/office/`) and full license disclosures.
- `tests/ui/android_reader.py` & `tests/unit/shell-compatibility.test.js` — Automated Playwright + Node coverage across Home, PDF, Excel, Word, and Slides.

---

## 6. Verification Results & Before/After Evidence

- **Before (`v4.4.7` / `v4.4.9`):** Shrunken desktop `egui` canvases (`pdfcraft` / `deckcraft` `68×39 px` slides) + emoji labels.
- **After (`v4.6.0` screenshots captured in touch Chromium 360×780 DPR 2):**
  - `docs/evidence/v4.6.0/android-home-v46.png`
  - `docs/evidence/v4.6.0/android-pdf-v46.png`
  - `docs/evidence/v4.6.0/android-grid-v46.png`
  - `docs/evidence/v4.6.0/android-word-v46.png`
  - `docs/evidence/v4.6.0/android-deck-v46.png`
- **Automated Tests Run After Final Edits:** See latest entry in `docs/MILESTONES.md`.

---

## 7. Remaining Limitations & Recommended Next Steps

1. **Specialist Legacy PDF Ops on Mobile:** Features outside `pdf-lib` (encrypted PDF password removal, redaction scrubbing, offline OCR) remain desktop `PDF Studio` features on `v4.6.0`.
2. **Legacy Binary Office Imports (`.doc` / `.xls` / `.ppt`):** Modern OOXML (`.docx`, `.xlsx`, `.pptx`, `.csv`, `.tsv`, `.md`, `.txt`, `.rtf`, `.html`, `.pdf`) opens natively; legacy OLE2 binary formats remain desktop-supported.
3. **Android Release Signing & Physical Device QA:** Configure a persistent release keystore in GitHub Actions so future Android APKs upgrade cleanly in-place without signature mismatch, and verify `v4.6.0` across physical ARM64 devices.
