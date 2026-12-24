# Format Compatibility & Honest Limitations

This older inventory concerns the JavaScript desktop path and optional native bridge. For the Windows and Tauri WASM editors, use the [v4.4.7 tests, routing table and limitations](OPENDESK_WPS_COMPARISON.md). Verify each operation in its intended package before advertising support.

## Historical desktop feature inventory

| Module | Formats | Listed capabilities | Known limitations of the JavaScript path |
|---|---|---|---|
| **WordCraft** | `.docx` (R/W), `.txt` (R/W), `.md` (R), `.html` (R/W), `.pdf` (Export) | Headings, paragraphs, bold/italic/underline/strikethrough, font family/size, colors, highlight, alignment, lists, tables, hyperlinks, page breaks, page size/orientation/margins, headers/footers, page numbers, vector PDF export. | Complex OOXML features such as Track Changes markup, OMML math equations, footnotes, and legacy binary `.doc` require installing the optional native Rust WordCraft binary (`CraftBridge`). |
| **GridCraft** | `.xlsx` (R/W), `.csv` (R/W) | Multiple sheets, cell values, formulas (30+ functions including `SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, `IF`, `XLOOKUP`, `MEDIAN`, `STDEV`, `COUNTIF`, `SUMIF`, cross-sheet refs), circular-ref protection, bold/colors, merges, frozen panes, sorting, filtering, conditional formatting, data validation, charts, PivotTables with drag-and-drop & date grouping. | Full 507-function Excel parity (including `LET`/`LAMBDA`/dynamic spills/Solver) and `.xls`/`.xlsb`/`.ods` import are provided when the optional native Rust GridCraft binary is installed. |
| **DeckCraft** | `.pptx` (R/W), `.svg` (Export), `.pdf` (Export) | Slides, reorder/duplicate/delete, collapsible thumbnail pane (#3059), themes, layouts, backgrounds, text boxes, shapes, images, tables, charts, transitions, speaker notes, Presentation Mode, crisp vector SVG export (#3056), multi-page PDF export. | Complex PowerPoint animations, embedded audio/video codecs, SmartArt diagrams, and legacy `.ppt` import require the optional native Rust DeckCraft binary. |
| **PDFCraft** | `.pdf` (R/W), `.docx`/`.txt`/`.png`/`.jpg` → `.pdf` | High-DPI canvas rendering (`pdfjs-dist`), page navigation, zoom, selectable text extraction, full-document search, print, merge, split, reorder, delete, rotate, extract, insert, compress, highlights, comments, signatures, interactive AcroForm filling, AES-256-GCM password protect & authorized unlock. | Offline OCR (`ocrs`/Tesseract), destructive content-stream redaction, PDF/A-2b/3b preflight, and PAdES X.509 cryptographic signing are provided by the optional native Rust PDFCraft binary. |

## Policy on Unsupported Features

Offer a command only when its platform and editor support it. Test the action and its failure handling in the installed application. Record conversions and known losses separately from original-format saves.
