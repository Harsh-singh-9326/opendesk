# OpenDesk — Microsoft Partner Center Store Listing & Submission Data

Copy-paste ready fields verified directly against OpenDesk `v4.4.4.0` capabilities.

## Product Identity
- **Store ID:** `9NX1N1WR6H2G`
- **Store URL:** `https://apps.microsoft.com/detail/9NX1N1WR6H2G`
- **Package Identity Name:** `OpenDesk.OpenDesk`
- **Publisher ID:** `CN=014BF8B8-78C7-44E5-9228-BC764635E232`
- **Publisher Display Name:** `OpenDesk`
- **Package Family Name (PFN):** `OpenDesk.OpenDesk_5hccg0erjpnxw`

---

## 1. Pricing and Availability
- **Base Price:** Free ($0.00)
- **Free Trial:** None
- **In-App Purchases:** None
- **Markets:** All available countries / regions (except where legally restricted)
- **Visibility / Discoverability:**
  - **Audience:** Public
  - **Discoverability:** **Direct link only** (*"Make this product available but not discoverable in the Store — Stop acquisition: No, available with direct link (`https://apps.microsoft.com/detail/9NX1N1WR6H2G`)"*)
- **Schedule / Release:** Release as soon as certification passes
- **Signing Option:** Microsoft Store-managed digital signing (automatically applied by Store upon MSIX upload)

---

## 2. Properties
- **Category:** Productivity
- **Subcategory:** Office suites (if offered)
- **Privacy Policy URL:** `https://github.com/Harsh-singh-9326/opendesk/blob/main/microsoft-store/privacy-policy.md` (or `https://opendeskapp.in/privacy` once published)
- **Website:** `https://opendeskapp.in` (GitHub: `https://github.com/Harsh-singh-9326/opendesk`)
- **Support Contact / URL:** `https://github.com/Harsh-singh-9326/opendesk/issues`
- **Copyright and Trademark Info:** `Apache-2.0 — OpenDesk Contributors`
- **Product Declarations:**
  - **App can be installed cleanly on Windows 10/11 desktop (`Windows.Desktop`)**: Yes
  - **Restricted Capability Declaration**: Check **`runFullTrust`** (see `certification-notes.md` for justification text)
- **System Requirements (Minimum):**
  - **OS:** Windows 10 version 1809 (Build 17763.0) or higher, Windows 11 (x64)
  - **Architecture:** x64
  - **Memory:** 4 GB RAM (8 GB recommended for large PDFs/OCR)
  - **Runtime:** Microsoft Edge WebView2 Runtime (built into Windows 11 and modern Windows 10)
  - **Keyboard & Mouse:** Integrated touch/keyboard/mouse supported
- **Accessibility Guidelines**:
  - High-Contrast theme support (`[data-contrast="high"]`), Light & Dark themes, RTL layout (`ar`, `ur`), UI zoom (`75%–150%`), keyboard navigation & ARIA dialogs (`role="dialog"`, `aria-modal="true"`).

---

## 3. Age Ratings (IARC Questionnaire Guide)
Based on the verified local-first office suite functionality:
- **Software Category:** Utility / Productivity (Office documents, spreadsheets, presentations, PDF tools)
- **Violence / Fear / Sexuality / Gambling / Substances / Profanity:** **No / None**
- **Users interact / share info online / unrestricted internet access:** **No** (does not include social feeds, chat, or browser navigation)
- **Collects/shares personal info / location:** **No**
- **In-app digital purchases / loot boxes:** **No**
- **Expected IARC Rating:** **3+ / Everyone (ESRB E, PEGI 3, USK 0)**

---

## 4. MSIX Package Upload
- **File to Upload:** `microsoft-store\output\OpenDesk_4.4.4.0_x64.msix`
- **Build Command:** Run `powershell -ExecutionPolicy Bypass -File .\microsoft-store\build-msix.ps1` on Windows 10/11 with Windows SDK installed.
- **Note:** Upload the **unsigned** `OpenDesk_4.4.4.0_x64.msix` (not `*LocalDevTest.msix`) so Microsoft Partner Center signs it with Microsoft's Store production certificate.

---

## 5. Store Listing (English — United States `en-US`)

### App Name
`OpenDesk`

### Short Description (<= 100 chars)
`Free, local-first desktop office suite unifying Word, Excel, Presentation, and PDF with local OCR.`

### Full Description
OpenDesk is a free, open-source, local-first desktop office suite that brings Word processing, Spreadsheets, Presentations, and a full PDF Studio together inside a single tabbed Windows window — with zero ads, zero tracking telemetry, and zero mandatory subscriptions.

Unified Office Modules:
• OpenDesk Word: Create, open, edit, and export DOCX, DOC, ODT, RTF, TXT, Markdown, HTML, and PDF documents with rich formatting, tables, styles, headers/footers, find and replace, undo/redo, and word count.
• OpenDesk Excel: Work across multiple worksheets with formulas, cell formatting, sorting, filtering, charts, PivotTables, and XLSX/XLS/CSV/ODS compatibility.
• OpenDesk Presentation: Design slide decks with layouts, themes, shapes, transitions, speaker notes, presenter mode, and PPTX/PPT/ODP compatibility.
• OpenDesk PDF Studio: View high-DPI PDFs, search, zoom, rotate/reorder/merge/split pages, fill forms, add annotations, sign, and run local on-device OCR without uploading files to external cloud services.

Designed for Native Windows Desktop Workflows:
• Single-window tabbed workspace with side-by-side Split View so you can compare documents, spreadsheets, and PDFs simultaneously.
• Native Windows Open/Save file pickers, Explorer drag-and-drop, and built-in file associations.
• Local-first privacy: your files, settings, and recent history stay on your device, with Strict Offline Mode available in Settings.
• Light, Dark, and High-Contrast themes, adjustable UI scaling (75%–150%), and 22-language interface catalog including RTL scripts.

OpenDesk is open-source software licensed under the Apache-2.0 License (`https://github.com/Harsh-singh-9326/opendesk`).

### Product Features (Store Bullet Points — up to 20)
1. Unified tabbed workspace for Word, Excel, Presentation, and PDF in one window
2. Open and edit DOCX, DOC, ODT, RTF, TXT, MD, XLSX, XLS, CSV, ODS, PPTX, PPT, ODP, and PDF
3. High-DPI PDF reader with merge, split, rotate, reorder, annotate, form fill, and local OCR
4. Side-by-side Split View to inspect two documents simultaneously
5. Native Windows file dialogs, Explorer drag-and-drop, and file type associations
6. Strict Offline Mode with zero telemetry, zero ads, and zero mandatory accounts
7. Atomic file saving (`MoveFileExW`) to prevent half-written files on interruption
8. Light, Dark, and High-Contrast themes plus 75%–150% UI zoom

### Search Terms (Max 7 terms, <= 30 chars each)
1. `office suite`
2. `word processor`
3. `spreadsheet editor`
4. `pdf reader ocr`
5. `presentation maker`
6. `docx xlsx pptx`
7. `open source office`

### What's New in This Version (`4.4.4.0`)
- Added native Microsoft Store MSIX packaging with file-type associations for Word, Excel, Presentation, and PDF files.
- Enabled GPU WebGL2 acceleration across all four modules including PDF Studio for faster startup on Windows laptops.
- Improved local file opening performance with adaptive `2 MB` streaming, immutable WASM caching, and parallel file prefetch.
- Hardened local IPC token authentication, ZIP archive safety guards, and Strict Offline Mode enforcement.

### Screenshots Required (Capture on Windows 10/11 at 1920x1080 or 1366x768)
Upload 4–6 clean PNG screenshots (`1366x768` minimum, `1920x1080` recommended):
1. **Home Screen** showing quick-create cards, templates, and Recent Documents.
2. **OpenDesk Word** editing a `.docx` document with Ribbon toolbar.
3. **OpenDesk Excel** viewing a multi-sheet `.xlsx` workbook with formulas/charts.
4. **OpenDesk Presentation** editing slides with slide thumbnails.
5. **OpenDesk PDF Studio** showing PDF viewer & page tools side-by-side in **Split View**.

---

## 6. Submission Options
- **Publish automatically once certified:** Yes (As soon as possible)
- **Notes for Certification:** Paste contents of `microsoft-store/certification-notes.md`.
