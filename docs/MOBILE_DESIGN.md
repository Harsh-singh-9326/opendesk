# OpenDesk for Android · Interaction and delivery plan

**Design proposal · v4.4.8 baseline · 24 December 2026**

[Open the interactive study](MOBILE_STUDY.html) · [Inspect the command inventory](MOBILE_COMMANDS.csv) · [Shared handoff](MILESTONES.md)

The product promise is that a user can finish the same document tasks on a phone without knowing the desktop ribbon, shrinking a toolbar or rotating against their preference. Keep the four document engines, existing file formats and local-first storage. Build the mobile controls around the document. The study uses illustrative data and menus. It does not execute commands, persist edits, or demonstrate native performance.

## 1. What the user should experience

Open a file directly from Android Files or from Recent. The first usable screen is the document with its name, current position, and an obvious next action. One finger moves the document. No preliminary tap on Move. When the user finishes an edit, the page, cell or slide stays where they left it.

| Surface | Portrait | Landscape and larger windows |
| --- | --- | --- |
| Home | Search field, recent files as a list with type, location, modified time and save state. Open and Create actions. Long press or visible menu for file actions. | Keep search and list. Add a preview and details only if both remain usable. |
| Open files | Menu opens a list of open documents with location, unsaved marker and switch or close actions. Keep navigation separate from editing. | Optional pinned list on tablets. On phones it dismisses after selection. |
| Header | Menu, ellipsized name, secondary position or save state, primary Edit or Done. In edit mode expose Undo and a route to Redo. Tap name for full path and details. | One short header. Never add a second full ribbon. Hide nonessential metadata before shrinking labels. |
| Main actions | Up to four icon-and-text actions on a single bottom surface. Tools always opens the full action list. | Move the same labels to a narrow side rail when the window is wide and short. Allow vertical scrolling at extreme text sizes. |
| Tool options | Bottom sheet, grouped rows with text and meaningful values, tool search, recent actions and a clear close action. Picking a tool returns focus to the document. | A temporary side sheet on phones. Pin one inspector only when enough canvas remains. No simultaneous permanent left and right panels on a phone. |
| Editing | Selection opens relevant commands. The keyboard replaces the bottom navigation with one editing row. Done exits the mode. Save and Save a copy stay explicit. | Preserve selection, focus and keyboard composition. Keep the selected area clear of the inspector and keyboard. |
| Recovery and settings | Open local drafts, choose display and accessibility preferences, review storage and permissions. Explain file errors in context with Retry, Save a copy and Cancel where applicable. | Use the same actions and wording. Avoid duplicating settings per editor. |

**Design language.** Use a quiet neutral workspace and white paper in light mode. Use a dark graphite workspace with separate paper appearance in dark mode. Never invert exported artwork. Reserve color for selection, focus, status and the primary action. Use restrained editor accents (PDF brick, Grid forest, Word blue, Slides copper). Buttons belong in coordinated bars and lists. Avoid a wall of equal-size tiles, emoji icons, decorative gradients, unlabeled arrows and permanent tutorial banners.

Use the Android system typeface, 16 sp body and menu rows, 14 sp secondary text and 12–14 sp short action labels. Use 20–24 dp consistent outline icons inside at least 48 × 48 dp touch areas. Start with 16 dp side insets and 8 dp spacing. Use a single rounded primary action, selected backgrounds, subtle dividers and visible keyboard focus. Use live style swatches, alignment diagrams, slide thumbnails and number examples when they communicate the result better than an icon. Label status in words as well as color. Target contrast of 4.5 to 1 for normal text and 3 to 1 for meaningful graphics. Support TalkBack, large text, RTL, external keyboard, stylus and reduced motion. Verify physical targets at the actual WebView density.

**Sizing rules.** Measure usable bounds after cutouts, system gestures, split screen and keyboard. Start with a bottom bar below 600 dp width, a 64–80 dp rail for wide short windows, and a 280–320 dp inspector only when at least 480 dp remains for content. These are starting values for testing. Use measured fit and font scale to decide. Drop lower-frequency actions into named Tools groups before labels collide. On very short screens collapse the header and let the sheet expand to full screen. Offer a wide editing view on entry to PDF or Slides, respect rotation lock, and support every action in portrait. Restore the previous view on exit. Never resize controls through the document zoom transform.

## 2. Four workspaces

### PDF · Read, annotate and edit

- **Open and read.** Show a stable complete page width first, continuous vertical scrolling and a page counter that opens thumbnails. Offer fit content, actual size, full page, search and bookmarks. Remember the chosen zoom per document. Allow one-finger pan at zoom, pinch about the midpoint and double tap at the touched point. A tap on blank paper toggles chrome, never during a drag. Preserve mixed page orientations and form bounds.
- **Mark and edit.** Mark opens labeled Highlight, Note, Underline, Draw and Eraser options. Choosing ink exposes color, thickness and Done. Finger navigation remains available with a stylus. Finger drawing requires explicit ink mode with a visible Hand exit and two-finger pan. Selection exposes its own actions. Keep form filling separate from editing field definitions. Undo must operate on the last document change.
- **More space.** Landscape moves Hand, Mark, Review and Tools to the rail. Show one contextual sheet for the active tool. Keep page management, comments, attachments, signatures, OCR, protection, redaction, export and print discoverable through named groups subject to existing support. Distinguish a visible signature mark from certificate signing. Never imply an unsupported operation succeeded.
- **First engineering task.** Trace gesture ownership across the PDF.js reader, iframe, editor canvas and drawer in native-win/ui/index.html. Remove the need to switch Ribbon → Move just to pan. Instrument android-pdf.js pixel reads, repeat painting, bitmap lifetime and scrolling on hardware. Preserve the old bitmap until a replacement is ready, bound cache by bytes, defer margin detection and cancel obsolete renders. Keep original PDF bytes and translate selected page, normalized position and zoom once when entering Studio. Never open a second stale copy over unsaved edits.
- **Proof.** Scroll a long scanned file, pan a 2× page, open both menus, highlight text, fill a field, rotate during an edit, undo, export and reopen. Check page order, links, outline, comments, annotations and forms. Include a protected file and a large mixed-size PDF.

### Grid · Work from the active cell

- **Open.** Preserve useful cell size. Keep the name box and formula line visible. Only the sheet scrolls in two dimensions. Pin row and column headings, respect frozen panes and show a hint at the scrollable edge. Sheet tabs scroll independently with a searchable Sheets list for long workbooks.
- **Edit.** Tap selects, double tap edits, long press opens selection actions. Large corner handles extend a range and auto-scroll at edges. Keep a separate fill handle. The formula line expands above the keyboard with cancel and apply. Color and outline referenced ranges, support sheet changes during formula entry, and never commit partial input on rotation.
- **Tools.** Show format previews using the selected cell value. Expose sort and filter on headers, and show the affected range before sorting. Group conditional formatting, tables, validation, named ranges, data, analysis, pivots, charts, protection and print setup. Landscape adds a wider formula editor or one property pane. A chart selection replaces cell actions with chart options.
- **Proof.** Scroll both axes without editing, select across frozen panes, enter a cross-sheet formula, rotate mid-entry, filter and restore, edit a chart and reopen. Compare values, dates, references, calculations, styles, hidden rows, merges, charts, pivots and sheet order. Check external keyboard navigation.

### Word · Write, format and review

- **Read.** Offer a reflowed reading view only when the engine can map positions back to the original document. Keep accurate print layout one tap away. Never save the temporary reading layout into the file. Offer outline, page navigation, find and replace, and review markers.
- **Write.** Tap places the caret in Edit mode. Long press selects text with handles. Use a keyboard accessory row for undo, styles, emphasis, list and more. Show style samples and a color preview. Tap an image or table to reveal its own tools. Keep caret and selection visible through IME composition, dictation, resize and undo.
- **Review.** Anchor threaded comments and changes to their text. Step between changes, accept or reject individually and confirm bulk changes. Landscape can show a review pane alongside the paragraph. Keep sections, page setup, headers, footers, references, fields, mailings, drawing, equation and export commands in Tools.
- **Proof.** Type with a composing keyboard, change paragraph style, edit a table, move an image, add a comment and review revisions. Rotate mid-selection. Reopen in print layout and compare pagination, section breaks, headers, footers, notes, tracked changes and embedded objects. Record baseline engine limitations separately.

### Slides · Arrange, refine and present

- **View.** One undistorted slide with a horizontally scrollable filmstrip and expandable speaker notes. The slide counter opens an overview for reordering, duplicating, hiding and deleting slides. Preserve aspect ratios of custom slides.
- **Edit.** Tap selects an object, double tap enters text. Drag blank space to pan and the selected object to move. Show resize and rotation handles, alignment guides and snap feedback. Offer precise numeric position, size and angle, layer order, group selection and accessible nudge actions. Keep notes out of the way when positioning.
- **Landscape.** Maximize the stage and collapse thumbnails. Keep Insert, Format, Arrange and playback available with one temporary inspector. Provide layout, theme, master, transition, animation order and timing, media, chart, table, review and export groups. Preview effects without saving or changing the selection.
- **Present.** Start here or from the beginning. Hide editor controls, keep exit visible on tap, restore the selected slide on exit and prevent accidental editing. Keep speaker notes off the audience display.
- **Proof.** Reorder slides, edit a grouped object, enter notes, adjust a transition and present from the middle. Reopen and compare geometry, notes, masters, media, themes, transitions and animations. Track the known presentation preservation gaps in the existing comparison.

## 3. Architecture and feature retention

### Preserve a baseline before replacing any controls

[The CSV](MOBILE_COMMANDS.csv) records 1,725 editor-scoped IDs from v4.4.8 release-input modules in touch Chromium. The counts are 238 PDF, 414 Grid, 690 Word and 383 Slides. The enabled column is a snapshot with one generated sample open per editor. Groups inferred from command names are candidate destinations. A reported command can be internal, unsupported on Android, hidden behind a selection, read-only or duplicated by another control. Some features have no command. The inventory is the starting point for review.

1. For each exact release artifact, record editor digest, API version and command metadata. Run the existing office_fidelity fixtures. After each sample opens, query the matching iframe's Word, Grid, Deck or PDF control API via commands(). Normalize the PDF commands property and the other three arrays. Compare by editor plus ID, label and parameter schema. Review additions, aliases, changed parameters and removals.
2. Expand the baseline with a manual walkthrough of every ribbon, menu, dialog, sidebar, context action, right click, keyboard shortcut, drag gesture, selection handle and OS workflow. Include home, settings, open-with, share, local history, multiple tabs, clipboard, offline use, exports, accessibility and external input. Test empty, selected, protected, dirty and mixed-selection states. Capture which features actually work before the redesign.
3. Give each existing action a stable mobile location, label, synonym, eligibility reason, typed parameters and expected outcome. Record the exact tap sequence, accessible name, device result and file evidence in the matrix. Link grouped aliases to their tested action. Separate internal calls from user-facing commands. Never auto-publish a raw command list as Tools or expose privileged operations simply because the engine reports them.
4. Keep a clearly named Full editor fallback during migration with pan, zoom and a visible return path. If an essential command cannot be reached comfortably, implement the missing engine binding. A fallback alone cannot count as mobile parity. Keep a per-editor rollback switch and the existing route until all its user-facing actions have a usable replacement.
5. Block promotion if a working baseline feature disappears, a required path is untested, saved data regresses, or a disabled command gives no explanation. Document pre-existing unsupported features honestly. No silent format conversion. Warn before a lossy save and offer a copy.

### Implementation boundaries

| Component | Responsibility | Guardrail |
| --- | --- | --- |
| Android host | Window insets, keyboard, back gesture, file provider grants, activity restoration | Handle user cancellation, revoked access, process death and low storage. Keep content local. |
| Shared mobile shell | Home, tabs, navigation, top bar, action rail, tool sheet, focus, search, theme, accessibility | Screen controls render outside scaled canvases. Share behavior and tokens across all editors. Scope styles to Android. |
| Document session | Stable ID, source URI, revision, dirty state, local draft, active selection and view anchor | One authoritative session per document. Key by identity, never filename. Reject stale callbacks. Do not remount a document for orientation changes. |
| Four adapters | Bind selected tool, enabled state, engine command, parameter form, selection, undo and save results | Prefer structured APIs over simulated keys. Inspect state and acknowledge completion. Add narrow engine hooks for missing capabilities. Preserve desktop behavior. |
| Document surface | Render content, hit-test and own one gesture at a time | Translate touch coordinates with insets, device density, content zoom and scroll exactly once. Keep chrome at user scale. |
| Save and recovery | Journal accepted changes, checkpoint drafts, export through Android providers | Distinguish Saved locally, Exported, Saving and Failed. Confirm destination write before reporting success. Preserve the last good file on failure. |

Start by isolating mobile behavior from native-win/ui/index.html into shared navigation, tool search and viewport controllers. Use android-layout.css for mobile tokens, android-bridge.js for document and provider operations, and android-pdf.js for the lightweight reader. Introduce small per-editor adapters using docInspect, uiInspect and execute where available. Prove a no-ribbon surface, live selection state and coordinate mapping on each engine before relying on them. A canvas toolbar cannot be restyled from parent CSS. If a hook is missing, change the corresponding editor source and rebuild a versioned bundle instead of masking a control.

**Interaction contract.** Android system gestures win at the system edge. A visible menu button is always available. A drag starting on content belongs to content until release or cancellation. A second pointer cancels a pending tap or drawer gesture. A selected handle captures its own drag. Pinch preserves the midpoint and applies only to content. Back dismisses an open sheet or keyboard, then exits the active mode, then asks about unsaved work. Restore focus to the initiating control. Provide non-gesture equivalents for every required action.

**Enterprise states.** Show current file location and permission status where relevant. For a read-only document explain why and offer a copy. If a provider vanishes or export fails, keep the unsaved revision, destination and retry action. Keep local data out of analytics and logs. Respect existing protection and restrictions. Request access only for the selected operation. Do not introduce a login, cloud dependency or new permissions for the redesign.

## 4. Delivery and acceptance

| Stage | Deliverable | Evidence before moving on |
| --- | --- | --- |
| 0 · Baseline | Freeze commands, non-command workflows, file samples and current behavior. Capture the reported faults on ARM64. | Reproduction clips, WebView version, device, input traces, slow frames and current limitations. |
| 1 · PDF vertical slice | Open a real PDF, scroll, pinch, pan, find Tools, highlight, rotate, undo, export, reopen. | User can complete the entire task one-handed with no desktop escape. Show a recording on a real phone before expanding. |
| 2 · PDF completion | All remaining PDF groups, gesture alternatives, recovery and long-file behavior. | Completed PDF matrix, independent file checks and large-file traces. |
| 3 · Grid | Cell and formula editing, selection, sheets, data and object tools. | Range and keyboard tests, calculation checks, complex workbook preservation. |
| 4 · Word | Caret, composition, contextual formatting, layout and review. | IME, accessibility, tracked edits, printing and layout comparison. |
| 5 · Slides | Stage, object manipulation, thumbnails, notes, effects and presentation. | Touch precision, media, export and slideshow exit tests. |
| 6 · Release candidate | Cross-editor switches, memory pressure, process death, updates and staged rollout. | Matrix signed off, tagged APK tested on hardware, rollback and signing continuity proved. |

**Proposed quality targets, to validate on agreed hardware**

- Test 320, 360 and 412 dp phones, wide short windows, tablet and split screen. Cover both orientations, system navigation styles, dark and light themes, keyboard open, large display settings and font scaling through 200%. Include a lower-memory ARM64 phone. Verify focus, screen reader labels, logical traversal and keyboard equivalents. Zero cropped shell controls, obscured active inputs or unreachable actions. Intentional content scrolling is allowed.
- Have at least five representative users try core flows without coaching. Require each to find Tools, move the document and save or export without help. Record errors, time and unintended gestures. Repeat after changes. Never equate a screenshot with completing a task.
- On a named 60 Hz reference phone target visible tap feedback within 100 ms at the 95th percentile and at least 95% of steady scrolling frames within one refresh interval. Capture frame timing and memory with Android traces before and after. Separate file loading from interaction time. Test 20 consecutive pans and menu opens, a 10-minute session, short documents, long scans and files near the current limit. No hangs, accidental marks or blank pages after settling.
- Run automated shell and document tests on each build. Add real tap sequences to the current engine-command fixtures. Verify reopen with independent parsers, rendered comparisons and provider readback. Include conflicts, duplicate names, offline mode, cancellation, revoked permissions and forced termination. Require zero unexplained loss of content, formatting, formulas or metadata.
- Release only after the signed package installs over the supported prior build without data loss. The published 4.4.7 and 4.4.8 signer digests differ. Establish persistent protected signing and a tested migration route for older installations. Keep drafts recoverable. Never ask users to uninstall without protecting their files.

**Ownership.** Codex owns the Android shell, adapters and device evidence. Coordinate shared editor API, bundle pinning and file integrity work with AGY through the milestone log. Review the PDF slice before committing to the other three rollouts. Do not promise a date or full parity from this study alone.
