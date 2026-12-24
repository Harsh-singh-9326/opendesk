# Third-Party Licenses, Copyright Notices & Attribution

ArtOffice is dual-licensed under **MIT OR Apache-2.0**. All original open-source copyright notices and license obligations from the supplied Craft applications and runtime libraries are preserved below.

## 1. Upstream Craft Applications (Dual-Licensed: MIT OR Apache-2.0)

The following four open-source repositories were audited and integrated via the ArtOffice Craft Bridge and upstream enhancement specifications:

- **WordCraft** (`https://github.com/storytold/wordcraft`) — Copyright (c) 2026 ArtCraft Team / Learning Machines LLC and the WordCraft contributors — Licensed under `MIT OR Apache-2.0`.
- **GridCraft** (`https://github.com/storytold/gridcraft`) — Copyright (c) 2026 ArtCraft Team and the GridCraft contributors — Licensed under `MIT OR Apache-2.0`.
- **DeckCraft** (`https://github.com/storytold/deckcraft`) — Copyright (c) 2026 ArtCraft Team and the DeckCraft contributors — Licensed under `MIT OR Apache-2.0`.
- **PDFCraft** (`https://github.com/storytold/pdfcraft`) — Copyright (c) 2026 ArtCraft Team and the PdfCraft contributors — Licensed under `MIT OR Apache-2.0`.

### Trademark Compliance Notice

Per the upstream `NOTICE` and `docs/brand/LICENSE-brand.txt` files, the **ArtCraft** name, wordmark, and proprietary logos in `docs/brand/` are trademarks excluded from the MIT/Apache-2.0 code licenses. **None of those proprietary brand assets are copied, bundled, or redistributed in ArtOffice.** All ArtOffice UI icons in `packages/design-system/icons.js` are 100% original geometric SVGs.

## 2. Runtime Dependencies (Verified via `npm run verify:licenses`)

| Package | Version | License | Role |
|---|---|---|---|
| `pdf-lib` | `1.17.1` | **MIT** | Real binary PDF creation, merging, splitting, rotation, compression, annotations, and AcroForm filling |
| `pdfjs-dist` | `4.10.38` | **Apache-2.0** | High-DPI PDF canvas rendering and selectable text extraction |
| `fflate` | `0.8.4` | **MIT** | Fast OOXML ZIP compression/decompression for XLSX, PPTX, and DOCX on Android |
| `docx` | `9.20.0` | **MIT** | Standards-compliant OOXML `.docx` document writer for Android Word |
| `docx-preview` | `0.4.1` | **Apache-2.0** | Fidelity OOXML `.docx` reader & layout extractor for Android Word |
| `pptxgenjs` | `4.0.1` | **MIT** | Standards-compliant `.pptx` writer for Android Slides |
| `marked` / `turndown` | `18.4.4` / `7.2.5` | **MIT** | Markdown `.md` import and export in Android Word |
| `lucide` | `1.96.0` | **ISC** | Clean vector UI icons derived into `native-win/ui/android-icons.js` |

Zero GPL, LGPL, AGPL, ad SDK, analytics SDK, or paid AI API dependencies are present.

## 3. Bundled Offline Engine & AI Model Notices

OpenDesk offline installers and release bundles distribute compiled WASM office engines and local OCR neural models whose original upstream copyright notices, license texts (`LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE`, `ATTRIBUTION.md`), and asset licenses are preserved inside each `modules/<app>/` folder:

- **PDFCraft Local OCR ONNX Models** (`modules/pdf/models/text-detection.onnx`, `modules/pdf/models/text-recognition.onnx`) — **CC-BY-SA-4.0** (ShareAlike attribution preserved in `modules/pdf/models/ATTRIBUTION.txt` and `text-detection.onnx.LICENCE.txt`).
- **Fonts & Typography**: **SIL OFL-1.1** (`Noto Sans`, `BizUD`, `LXGW WenKai`, `Nanum Gothic`, `Shippori Mincho`, `Inter`, `JetBrains Mono`), **Ubuntu Font Licence 1.0**, and **Bitstream Vera + MIT** (`Hack`).
- **Icons, Audio, CMap & Locale Libraries**: **ISC AND MIT** (`Lucide`), **BSD-3-Clause** (Foxit PDF fonts & Adobe CMap resources), **MPL-2.0** (`symphonia` media decoder in DeckCraft), **Unicode-3.0** (`ICU4X` / CLDR locale data), and **CC0-1.0** (ICC profiles & hyphenation patterns).
- **Transitive npm Runtime Packages**: `@pdf-lib/standard-fonts` (**MIT**), `@pdf-lib/upng` (**MIT**), `pako` (**MIT AND Zlib**), `tslib` (**0BSD**), `@napi-rs/canvas` (**MIT**).

---

### Microsoft Edge WebView2 SDK (`WebView2Loader.dll`, v1.0.2903.40)
- **Copyright:** Copyright (C) Microsoft Corporation. All rights reserved.
- **License:** Microsoft WebView2 SDK Redistributable License (BSD-style; full license text preserved in `native-win/webview2/LICENSE.txt`).
- **Usage:** Embedded native Chromium desktop host window for Windows 10/11 inside `ArtOffice.exe`.
