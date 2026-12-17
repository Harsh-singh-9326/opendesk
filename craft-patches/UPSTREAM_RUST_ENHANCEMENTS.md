# Upstream Craft Rust Source Enhancement Specifications

During Phase 1 source inspection of the four Rust 2024 (`MSRV 1.95`) upstream workspaces in `extracted/`, we verified exact file locations for the highest-priority user-reported gaps. All four gaps are **already live and working** in ArtOffice's unified local editors (`packages/editor-*`), and the exact upstream Rust changes below document how to mirror them into the native Rust binaries when built on a Rust 1.95 CI runner.

## 1. DeckCraft — Collapsible Slide Thumbnail Pane (Issue #3059)
- **Verified root cause:** `extracted/deckcraft/deckcraft-main/crates/ui-egui/src/panels.rs:173-180` unconditionally pushes `Pane::Thumbs` (with `spec.closable = false` at line 124), and `crates/ui-egui/src/state.rs:52-91` has no `thumbs_collapsed: bool` field.
- **Exact files to change:**
  1. `crates/ui-egui/src/state.rs`: Add `pub thumbs_collapsed: bool` (default `false`) to `UiState`.
  2. `crates/ui-egui/src/panels.rs`: Gate `Pane::Thumbs` push on `!app.ui.thumbs_collapsed`; allow closing `Pane::Thumbs` via `spec.closable = matches!(pane, Pane::Task(_) | Pane::Thumbs)`.
  3. `crates/ui-egui/src/app/catalog.rs`: Register UI command `view.toggleThumbs` (shortcut `Ctrl+Shift+T`).
  4. `crates/ui-egui/src/ribbon/view.rs` & `status.rs`: Add "Slides Pane" toggle button bound to `view.toggleThumbs`.
- **Verification:** `egui_kittest` asserting `Pane::Thumbs` disappears on `view.toggleThumbs` and canvas width expands.

## 2. DeckCraft — Vector SVG Slide Export (Issue #3056)
- **Verified root cause:** `crates/engine/src/cmd/file.rs:561` (`WRITABLE_EXTENSIONS`) omits `"svg"`, and `crates/render` currently only rasterizes to `vello_cpu` RGBA pixmaps.
- **Exact files to change:**
  1. `crates/render/src/svg.rs` (new): Walk resolved `Slide` model (background, preset/custom geometry via `kurbo::BezPath::to_svg()`, text spans, tables, charts) and emit deterministic UTF-8 SVG 1.1 markup.
  2. `crates/engine/src/cmd/file.rs`: Add `"svg"` to `WRITABLE_EXTENSIONS` and dispatch `.svg` in `file.export` / `file.saveAs`.
  3. `crates/ui-egui/src/dialogs/export.rs`: Add "Vector SVG (Current Slide)" option.
  4. Update negative regression tests in `crates/engine/src/tests.rs` and `apps/deckcraft-cli/tests/it/convert.rs` to assert valid `<svg ...>` output.

## 3. GridCraft — PivotTable Drag-and-Drop Fields & Existing-Sheet Placement Dialog
- **Verified root cause:**
  - `crates/ui-egui/src/dnd.rs:1` defines shared list drag-and-drop, but `crates/ui-egui/src/pivot_pane.rs` never imports it.
  - `crates/engine/src/cmd/pivot/create.rs:115-148` already accepts `destination: "Sheet1!H3"`, but `crates/ui-egui/src/ribbon/insert.rs:9-11` invokes `insert.pivotTable` with `{}` (always new sheet).
- **Exact files to change:**
  1. `crates/ui-egui/src/pivot_pane.rs`: Wire `crate::dnd` drag-and-drop handles between Field List and Rows/Columns/Values/Filters drop zones, and expose `PivotDateGroup::Days` in the grouping menu.
  2. `crates/ui-egui/src/dialogs.rs` & `ribbon/insert.rs`: Open a "Create PivotTable" modal dialog letting users select Source Range and choose "New Worksheet" or "Existing Worksheet" (`destination` cell reference) before dispatching `insert.pivotTable`.

## 4. WordCraft — Custom Envelope Width & Height Inputs in GUI
- **Verified root cause:** `crates/engine/src/cmd/mailings/labels.rs:20-97` already accepts custom `width`/`height` (144–1584 pt), but `EnvelopeForm` in `crates/ui-egui/src/dialogs/dialogs_layout/print.rs:23-92` only exposes a dropdown of the 8 fixed presets.
- **Exact files to change:**
  1. `crates/ui-egui/src/dialogs/dialogs_layout/print.rs`: Add `"Custom…"` entry to `EnvelopeForm` size selector with numeric Width/Height inputs validated to `144..=1584 pt`, passing `width` and `height` to `mailings.envelopes`.
