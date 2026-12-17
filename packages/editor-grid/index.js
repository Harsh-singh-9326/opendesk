// ArtOffice GridCraft Editor Module — Full Multi-Sheet Spreadsheet with Formulas,
// PivotTables (Drag-and-Drop Fields, Date Grouping, Existing/New Sheet Placement), Charts,
// Sorting, Filtering, Conditional Formatting, Data Validation, Freeze Panes & Merge Cells.

import { colIndexToLetters, evaluateWorkbook, formatCellRef, parseCellRef, buildPivotTable } from '../formats/formulas.js';

export function mountGridEditor(container, { doc, api, onDirty, onStatus, notify, openModal }) {
  const wb = structuredClone(doc && doc.sheets ? doc : {
    title: 'Untitled Workbook',
    activeSheet: 0,
    sheets: [{ name: 'Sheet1', cells: {}, merges: [], freezeRows: 0, freezeCols: 0, conditionalFormats: [], validations: [], charts: [] }]
  });

  const ROWS = 45;
  const COLS = 16;
  let activeSheetIdx = wb.activeSheet || 0;
  let selectedRef = 'A1';
  let filterQuery = '';
  let pivotOpen = false;
  let chartsOpen = (wb.sheets[activeSheetIdx]?.charts?.length || 0) > 0;
  const undoStack = [JSON.stringify(wb)];
  const redoStack = [];
  let computedAll = [];

  const getSheet = () => wb.sheets[activeSheetIdx] || wb.sheets[0];

  function recalc() {
    computedAll = evaluateWorkbook(wb).computed;
  }

  function pushUndo() {
    const snap = JSON.stringify(wb);
    if (undoStack[undoStack.length - 1] !== snap) {
      undoStack.push(snap);
      if (undoStack.length > 50) undoStack.shift();
      redoStack.length = 0;
    }
  }

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;height:100%;width:100%;overflow:hidden;">
      <div class="ao-ribbon" data-gc-ribbon>
        <div class="ao-ribbon-group">
          <button class="ao-btn-icon" data-act="undo" title="Undo">↶</button>
          <button class="ao-btn-icon" data-act="redo" title="Redo">↷</button>
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn-icon" data-act="bold" title="Bold"><b>B</b></button>
          <input type="color" value="#eef1f6" data-act="cellBg" title="Fill color" style="width:24px;height:24px;border:none;background:none;cursor:pointer;">
          <input type="color" value="#141923" data-act="cellColor" title="Text color" style="width:24px;height:24px;border:none;background:none;cursor:pointer;">
          <button class="ao-btn" data-act="merge">Merge</button>
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn" data-act="insertRow">+ Row</button>
          <button class="ao-btn" data-act="deleteRow">- Row</button>
          <button class="ao-btn" data-act="freeze">Freeze Row 1</button>
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn" data-act="sortAsc">Sort A–Z</button>
          <button class="ao-btn" data-act="sortDesc">Sort Z–A</button>
          <input class="ao-input" data-gc-filter placeholder="Filter rows..." style="width:130px;">
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn" data-act="condFormat">Cond. Format</button>
          <button class="ao-btn" data-act="validation">Validation</button>
          <button class="ao-btn" data-act="togglePivot">PivotTable</button>
          <button class="ao-btn" data-act="addChart">Chart</button>
          <button class="ao-btn" data-act="findReplace">Find</button>
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn" data-act="exportCsv">Export CSV</button>
          <button class="ao-btn" data-act="print">Print</button>
        </div>
      </div>

      <div style="display:flex;align-items:center;gap:6px;padding:4px 10px;background:var(--ao-bg-surface);border-bottom:1px solid var(--ao-border-subtle);flex-shrink:0;">
        <input class="ao-input" data-gc-namebox value="A1" style="width:68px;text-align:center;font-weight:600;font-family:var(--ao-font-mono);">
        <span style="color:var(--ao-text-muted);font-style:italic;font-weight:600;padding:0 4px;">fx</span>
        <input class="ao-input" data-gc-formula placeholder="Enter value or formula (e.g. =SUM(B2:B6), =IF(C2>B2,&quot;Over&quot;,&quot;OK&quot;))" style="flex:1;font-family:var(--ao-font-mono);">
      </div>

      <div style="flex:1;display:flex;min-height:0;overflow:hidden;">
        <div data-gc-grid-wrap style="flex:1;overflow:auto;background:var(--ao-bg-surface);position:relative;"></div>

        <div data-gc-side style="width:300px;border-left:1px solid var(--ao-border-subtle);background:var(--ao-bg-sidebar);overflow-y:auto;padding:12px;display:none;flex-direction:column;gap:12px;flex-shrink:0;"></div>
      </div>

      <div data-gc-sheets style="height:32px;background:var(--ao-bg-subtle);border-top:1px solid var(--ao-border-subtle);display:flex;align-items:center;gap:4px;padding:0 8px;flex-shrink:0;"></div>
    </div>
  `;

  const gridWrap = container.querySelector('[data-gc-grid-wrap]');
  const formulaInput = container.querySelector('[data-gc-formula]');
  const nameBox = container.querySelector('[data-gc-namebox]');
  const sheetsBar = container.querySelector('[data-gc-sheets]');
  const sidePane = container.querySelector('[data-gc-side]');

  const styleTag = document.createElement('style');
  styleTag.textContent = `
    .gc-tbl { border-collapse: collapse; table-layout: fixed; font-size: 12.5px; }
    .gc-tbl th { background: var(--ao-bg-subtle); color: var(--ao-text-secondary); font-weight: 600; border: 1px solid var(--ao-border-subtle); padding: 3px 6px; user-select: none; position: sticky; top: 0; z-index: 2; }
    .gc-tbl th.gc-row-hdr { left: 0; z-index: 3; width: 42px; text-align: center; }
    .gc-tbl td { border: 1px solid var(--ao-border-subtle); padding: 2px 6px; min-width: 92px; max-width: 180px; height: 24px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: cell; background: var(--ao-bg-surface); color: var(--ao-text-primary); }
    .gc-tbl td.selected { outline: 2px solid var(--ao-accent-grid); outline-offset: -2px; z-index: 1; position: relative; }
    .gc-tbl tr.frozen-row td { position: sticky; top: 24px; z-index: 2; box-shadow: 0 2px 0 var(--ao-accent-grid); }
    .gc-dropzone { border: 1px dashed var(--ao-border-strong); border-radius: 6px; padding: 8px; min-height: 36px; background: var(--ao-bg-surface); font-size: 12px; }
    .gc-chip { display: inline-block; padding: 3px 8px; margin: 2px; border-radius: 12px; background: var(--ao-accent-grid-soft); color: var(--ao-accent-grid); font-weight: 500; cursor: grab; font-size: 12px; }
  `;
  container.appendChild(styleTag);

  function checkValidation(sheet, ref, rawValue) {
    for (const v of sheet.validations || []) {
      const [a, b] = v.range.split(':');
      const p = parseCellRef(ref), p1 = parseCellRef(a), p2 = parseCellRef(b || a);
      if (!p || !p1 || !p2) continue;
      if (p.row >= p1.row && p.row <= p2.row && p.col >= p1.col && p.col <= p2.col) {
        if (v.type === 'list') {
          const allowed = v.options.split(',').map(s => s.trim());
          if (rawValue !== '' && !allowed.includes(String(rawValue))) {
            return `Value "${rawValue}" is not in allowed list: ${allowed.join(', ')}`;
          }
        } else if (v.type === 'number') {
          const n = Number(rawValue);
          if (rawValue !== '' && (Number.isNaN(n) || n < Number(v.min) || n > Number(v.max))) {
            return `Value must be a number between ${v.min} and ${v.max}.`;
          }
        }
      }
    }
    return null;
  }

  function applyCondFormat(sheet, ref, displayVal) {
    for (const cf of sheet.conditionalFormats || []) {
      const [a, b] = cf.range.split(':');
      const p = parseCellRef(ref), p1 = parseCellRef(a), p2 = parseCellRef(b || a);
      if (!p || !p1 || !p2) continue;
      if (p.row >= p1.row && p.row <= p2.row && p.col >= p1.col && p.col <= p2.col) {
        const s = String(displayVal ?? '');
        const n = Number(displayVal);
        const targetN = Number(cf.value);
        let hit = false;
        if (cf.type === 'contains') hit = s.toLowerCase().includes(String(cf.value).toLowerCase());
        else if (cf.type === 'gt') hit = !Number.isNaN(n) && n > targetN;
        else if (cf.type === 'lt') hit = !Number.isNaN(n) && n < targetN;
        else if (cf.type === 'eq') hit = s.toLowerCase() === String(cf.value).toLowerCase();
        if (hit) return { bg: cf.bg || '#fbe9eb', color: cf.color || '#b82832' };
      }
    }
    return null;
  }

  function renderGrid() {
    recalc();
    const sheet = getSheet();
    const vals = computedAll[activeSheetIdx] || {};
    const q = filterQuery.trim().toLowerCase();

    let html = '<table class="gc-tbl"><thead><tr><th class="gc-row-hdr"></th>';
    for (let c = 0; c < COLS; c++) html += `<th>${colIndexToLetters(c)}</th>`;
    html += '</tr></thead><tbody>';

    for (let r = 0; r < ROWS; r++) {
      if (q && r > 0) {
        let rowMatches = false;
        for (let c = 0; c < COLS; c++) {
          const ref = formatCellRef(c, r);
          if (String(vals[ref] ?? '').toLowerCase().includes(q)) { rowMatches = true; break; }
        }
        if (!rowMatches) continue;
      }
      const frozenClass = sheet.freezeRows > 0 && r < sheet.freezeRows ? ' class="frozen-row"' : '';
      html += `<tr${frozenClass}><th class="gc-row-hdr">${r + 1}</th>`;
      for (let c = 0; c < COLS; c++) {
        const ref = formatCellRef(c, r);
        const cell = sheet.cells?.[ref] || {};
        const val = vals[ref] ?? '';
        const cf = applyCondFormat(sheet, ref, val);
        const styles = [];
        if (cell.bold) styles.push('font-weight:700');
        if (cf?.bg || cell.bg) styles.push(`background:${cf?.bg || cell.bg}`);
        if (cf?.color || cell.color) styles.push(`color:${cf?.color || cell.color}`);
        if (typeof val === 'number') styles.push('text-align:right');
        const sel = ref === selectedRef ? ' selected' : '';
        const display = typeof val === 'number' ? (Number.isInteger(val) ? String(val) : Number(val.toFixed(4)).toString()) : String(val);
        html += `<td data-ref="${ref}" class="${sel}" style="${styles.join(';')}">${display.replace(/</g, '&lt;')}</td>`;
      }
      html += '</tr>';
    }
    html += '</tbody></table>';
    gridWrap.innerHTML = html;

    // Update formula bar
    nameBox.value = selectedRef;
    const selCell = sheet.cells?.[selectedRef] || {};
    formulaInput.value = selCell.f ?? selCell.v ?? '';

    // Update sheet tabs
    sheetsBar.innerHTML = wb.sheets.map((s, idx) => `
      <button class="ao-btn ${idx === activeSheetIdx ? 'ao-btn-primary' : ''}" data-sheet-idx="${idx}" style="height:24px;font-size:12px;">${s.name}</button>
    `).join('') + `<button class="ao-btn-icon" data-act="addSheet" title="Add Sheet">+</button>`;

    renderSidePane();
    updateStatus();
  }

  function updateStatus() {
    const sheet = getSheet();
    const vals = computedAll[activeSheetIdx] || {};
    const nums = Object.values(vals).filter(v => typeof v === 'number' && Number.isFinite(v));
    const sum = nums.reduce((a, b) => a + b, 0);
    onStatus(`${sheet.name} · Cell ${selectedRef} · ${Object.keys(sheet.cells || {}).length} cells · Numeric Sum: ${Number(sum.toFixed(2))}`);
  }

  function commitCell(ref, rawText) {
    const sheet = getSheet();
    const err = checkValidation(sheet, ref, rawText);
    if (err) {
      notify(err, 'warning');
      return false;
    }
    const existing = sheet.cells[ref] || {};
    if (rawText === '') {
      delete sheet.cells[ref];
    } else if (String(rawText).trim().startsWith('=')) {
      sheet.cells[ref] = { ...existing, f: String(rawText).trim(), v: undefined };
    } else {
      const num = Number(rawText);
      sheet.cells[ref] = { ...existing, f: undefined, v: (!Number.isNaN(num) && String(rawText).trim() !== '') ? num : rawText };
    }
    pushUndo();
    onDirty();
    renderGrid();
    return true;
  }

  function renderChartSvg(chart) {
    const vals = computedAll[activeSheetIdx] || {};
    const parseRangeVals = (rng) => {
      const [a, b] = String(rng || '').split(':');
      const p1 = parseCellRef(a), p2 = parseCellRef(b || a);
      if (!p1 || !p2) return [];
      const out = [];
      for (let r = p1.row; r <= p2.row; r++) {
        for (let c = p1.col; c <= p2.col; c++) out.push(vals[formatCellRef(c, r)] ?? '');
      }
      return out;
    };
    const labels = parseRangeVals(chart.labelRange);
    const nums = parseRangeVals(chart.valueRange).map(v => Number(v) || 0);
    const maxV = Math.max(1, ...nums);
    const W = 264, H = 160;
    const step = (W - 30) / Math.max(1, labels.length);
    const barW = Math.max(14, step * 0.55);
    const bars = labels.map((lbl, i) => {
      const bh = Math.round((nums[i] / maxV) * (H - 52));
      const x = Math.round(18 + i * step + (step - barW) / 2);
      const y = H - 24 - bh;
      return `<rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="3" fill="#157a4b"/>
              <text x="${x + barW / 2}" y="${H - 8}" text-anchor="middle" font-size="9" fill="currentColor">${String(lbl).slice(0, 8)}</text>
              <text x="${x + barW / 2}" y="${y - 3}" text-anchor="middle" font-size="9" fill="currentColor">${nums[i]}</text>`;
    }).join('');
    return `<div class="ao-card" style="padding:10px;">
      <div style="font-weight:600;font-size:12.5px;margin-bottom:6px;">${chart.title || 'Chart'}</div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}">${bars}</svg>
    </div>`;
  }

  function renderSidePane() {
    const sheet = getSheet();
    const hasCharts = chartsOpen && (sheet.charts?.length || 0) > 0;
    if (!pivotOpen && !hasCharts) {
      sidePane.style.display = 'none';
      return;
    }
    sidePane.style.display = 'flex';
    const parts = [];

    if (pivotOpen) {
      // Detect headers from Row 1
      const headers = [];
      for (let c = 0; c < COLS; c++) {
        const v = computedAll[activeSheetIdx]?.[formatCellRef(c, 0)];
        if (v !== '' && v !== undefined) headers.push(String(v));
      }
      parts.push(`
        <div class="ao-card" style="padding:12px;display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:13px;">PivotTable Builder (Drag & Drop)</strong>
            <button class="ao-btn-icon" data-act="closePivot">✕</button>
          </div>
          <div style="font-size:11.5px;color:var(--ao-text-muted);">Drag a field chip into Rows or Values, choose date grouping, and place on a new or existing sheet:</div>
          <div data-pv-fields>${headers.map(h => `<span class="gc-chip" draggable="true" data-field="${h}">${h}</span>`).join('') || '<em>Add headers in Row 1 first</em>'}</div>
          <div class="ao-field"><label>Source Range</label><input class="ao-input" id="pv-range" value="A1:${colIndexToLetters(Math.max(1, headers.length - 1))}6"></div>
          <div class="ao-field"><label>Rows Field (Drop Here)</label><div class="gc-dropzone" data-pv-drop="row"><input class="ao-input" id="pv-row" value="${headers[0] || ''}" style="width:100%;"></div></div>
          <div class="ao-field"><label>Values Field (Drop Here)</label><div class="gc-dropzone" data-pv-drop="val"><input class="ao-input" id="pv-val" value="${headers[1] || ''}" style="width:100%;"></div></div>
          <div class="ao-row">
            <div class="ao-field" style="flex:1;"><label>Aggregate</label><select class="ao-select" id="pv-agg"><option>SUM</option><option>AVERAGE</option><option>COUNT</option><option>MIN</option><option>MAX</option></select></div>
            <div class="ao-field" style="flex:1;"><label>Date Group</label><select class="ao-select" id="pv-dg"><option value="none">None</option><option value="years">Years</option><option value="quarters">Quarters</option><option value="months">Months</option></select></div>
          </div>
          <div class="ao-field">
            <label>Placement Destination</label>
            <select class="ao-select" id="pv-dest-mode">
              <option value="new">New Worksheet</option>
              <option value="existing">Existing Sheet (Cell below)</option>
            </select>
          </div>
          <div class="ao-field"><label>Existing Sheet Target Cell (e.g. G2)</label><input class="ao-input" id="pv-dest-cell" value="G2"></div>
          <button class="ao-btn ao-btn-primary" data-act="runPivot">Generate PivotTable</button>
        </div>
      `);
    }

    if (hasCharts) {
      parts.push(...sheet.charts.map(renderChartSvg));
    }

    sidePane.innerHTML = parts.join('');

    // Wire genuine drag-and-drop for PivotTable chips
    sidePane.querySelectorAll('[data-field]').forEach(chip => {
      chip.addEventListener('dragstart', e => e.dataTransfer.setData('text/plain', chip.dataset.field));
    });
    sidePane.querySelectorAll('[data-pv-drop]').forEach(zone => {
      zone.addEventListener('dragover', e => { e.preventDefault(); zone.style.borderColor = 'var(--ao-accent-grid)'; });
      zone.addEventListener('dragleave', () => { zone.style.borderColor = ''; });
      zone.addEventListener('drop', e => {
        e.preventDefault();
        zone.style.borderColor = '';
        const field = e.dataTransfer.getData('text/plain');
        const input = zone.querySelector('input');
        if (input && field) input.value = field;
      });
    });
  }

  // Grid interactions
  gridWrap.addEventListener('click', (e) => {
    const td = e.target.closest('td[data-ref]');
    if (!td) return;
    selectedRef = td.dataset.ref;
    renderGrid();
  });

  gridWrap.addEventListener('dblclick', (e) => {
    const td = e.target.closest('td[data-ref]');
    if (!td) return;
    selectedRef = td.dataset.ref;
    formulaInput.focus();
    formulaInput.select();
  });

  formulaInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (commitCell(selectedRef, formulaInput.value)) {
        const p = parseCellRef(selectedRef);
        if (p && p.row + 1 < ROWS) selectedRef = formatCellRef(p.col, p.row + 1);
        renderGrid();
      }
    }
  });

  nameBox.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const p = parseCellRef(nameBox.value);
      if (p) { selectedRef = formatCellRef(p.col, p.row); renderGrid(); }
    }
  });

  container.querySelector('[data-gc-filter]').addEventListener('input', (e) => {
    filterQuery = e.target.value;
    renderGrid();
  });

  sheetsBar.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.act === 'addSheet') {
      wb.sheets.push({ name: `Sheet${wb.sheets.length + 1}`, cells: {}, merges: [], freezeRows: 0, freezeCols: 0, conditionalFormats: [], validations: [], charts: [] });
      activeSheetIdx = wb.sheets.length - 1;
      selectedRef = 'A1';
      pushUndo(); onDirty(); renderGrid();
    } else if (btn.dataset.sheetIdx !== undefined) {
      activeSheetIdx = Number(btn.dataset.sheetIdx);
      wb.activeSheet = activeSheetIdx;
      selectedRef = 'A1';
      renderGrid();
    }
  });

  // Ribbon & side-pane actions
  container.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const sheet = getSheet();

    if (act === 'undo' && undoStack.length > 1) {
      redoStack.push(undoStack.pop());
      Object.assign(wb, JSON.parse(undoStack[undoStack.length - 1]));
      onDirty(); renderGrid();
    } else if (act === 'redo' && redoStack.length > 0) {
      const next = redoStack.pop();
      undoStack.push(next);
      Object.assign(wb, JSON.parse(next));
      onDirty(); renderGrid();
    } else if (act === 'bold') {
      sheet.cells[selectedRef] = { ...(sheet.cells[selectedRef] || { v: '' }), bold: !(sheet.cells[selectedRef]?.bold) };
      pushUndo(); onDirty(); renderGrid();
    } else if (act === 'merge') {
      const p = parseCellRef(selectedRef);
      if (p) {
        const range = `${selectedRef}:${formatCellRef(p.col + 1, p.row)}`;
        sheet.merges = sheet.merges || [];
        if (!sheet.merges.includes(range)) sheet.merges.push(range);
        notify(`Merged range ${range} recorded in sheet metadata.`, 'success');
        pushUndo(); onDirty();
      }
    } else if (act === 'freeze') {
      sheet.freezeRows = sheet.freezeRows ? 0 : 1;
      notify(sheet.freezeRows ? 'Top row frozen.' : 'Unfroze panes.', 'info');
      pushUndo(); onDirty(); renderGrid();
    } else if (act === 'insertRow' || act === 'deleteRow') {
      const p = parseCellRef(selectedRef);
      if (!p) return;
      const newCells = {};
      for (const [ref, cell] of Object.entries(sheet.cells)) {
        const cp = parseCellRef(ref);
        if (!cp) continue;
        if (act === 'insertRow') {
          const nr = cp.row >= p.row ? cp.row + 1 : cp.row;
          newCells[formatCellRef(cp.col, nr)] = cell;
        } else {
          if (cp.row === p.row) continue;
          const nr = cp.row > p.row ? cp.row - 1 : cp.row;
          newCells[formatCellRef(cp.col, nr)] = cell;
        }
      }
      sheet.cells = newCells;
      pushUndo(); onDirty(); renderGrid();
    } else if (act === 'sortAsc' || act === 'sortDesc') {
      const p = parseCellRef(selectedRef);
      if (!p) return;
      const vals = computedAll[activeSheetIdx] || {};
      const dataRows = [];
      for (let r = 1; r < ROWS; r++) {
        let hasData = false;
        const rowCells = {};
        for (let c = 0; c < COLS; c++) {
          const ref = formatCellRef(c, r);
          if (sheet.cells[ref]) { hasData = true; rowCells[c] = sheet.cells[ref]; }
        }
        if (hasData) dataRows.push({ key: vals[formatCellRef(p.col, r)] ?? '', rowCells });
      }
      dataRows.sort((a, b) => {
        const cmp = (typeof a.key === 'number' && typeof b.key === 'number')
          ? a.key - b.key
          : String(a.key).localeCompare(String(b.key));
        return act === 'sortAsc' ? cmp : -cmp;
      });
      const updated = {};
      // Preserve row 0 headers
      for (let c = 0; c < COLS; c++) {
        const ref = formatCellRef(c, 0);
        if (sheet.cells[ref]) updated[ref] = sheet.cells[ref];
      }
      dataRows.forEach((dr, idx) => {
        for (const [c, cell] of Object.entries(dr.rowCells)) {
          updated[formatCellRef(Number(c), idx + 1)] = cell;
        }
      });
      sheet.cells = updated;
      pushUndo(); onDirty(); renderGrid();
      notify(`Sorted column ${colIndexToLetters(p.col)} (${act === 'sortAsc' ? 'A–Z' : 'Z–A'}).`, 'success');
    } else if (act === 'togglePivot') {
      pivotOpen = !pivotOpen;
      renderSidePane();
    } else if (act === 'closePivot') {
      pivotOpen = false;
      renderSidePane();
    } else if (act === 'runPivot') {
      try {
        const sourceRange = sidePane.querySelector('#pv-range').value.trim();
        const rowField = sidePane.querySelector('#pv-row').value.trim();
        const valueField = sidePane.querySelector('#pv-val').value.trim();
        const aggregation = sidePane.querySelector('#pv-agg').value;
        const dateGroup = sidePane.querySelector('#pv-dg').value;
        const destMode = sidePane.querySelector('#pv-dest-mode').value;
        const destCell = sidePane.querySelector('#pv-dest-cell').value.trim() || 'G2';

        const rows = buildPivotTable(sheet, computedAll[activeSheetIdx] || {}, { sourceRange, rowField, valueField, aggregation, dateGroup });
        let targetSheet = sheet;
        let anchor = parseCellRef(destCell) || { col: 6, row: 1 };
        if (destMode === 'new') {
          targetSheet = { name: `Pivot_${wb.sheets.length + 1}`, cells: {}, merges: [], freezeRows: 1, freezeCols: 0, conditionalFormats: [], validations: [], charts: [] };
          wb.sheets.push(targetSheet);
          activeSheetIdx = wb.sheets.length - 1;
          anchor = { col: 0, row: 0 };
        }
        rows.forEach((rArr, rOff) => {
          rArr.forEach((val, cOff) => {
            const ref = formatCellRef(anchor.col + cOff, anchor.row + rOff);
            targetSheet.cells[ref] = {
              v: val,
              bold: rOff === 0 || rOff === rows.length - 1,
              bg: rOff === 0 ? '#eef1f6' : undefined
            };
          });
        });
        pushUndo(); onDirty(); renderGrid();
        notify(`PivotTable generated on ${targetSheet.name}.`, 'success');
      } catch (err) {
        notify(err.message, 'error');
      }
    } else if (act === 'addChart') {
      openModal({
        title: 'Insert Bar Chart',
        bodyHtml: `
          <div class="ao-field"><label>Chart Title</label><input class="ao-input" id="gc-ch-t" value="Summary Chart"></div>
          <div class="ao-row">
            <div class="ao-field" style="flex:1;"><label>Labels Range</label><input class="ao-input" id="gc-ch-l" value="A2:A6"></div>
            <div class="ao-field" style="flex:1;"><label>Values Range</label><input class="ao-input" id="gc-ch-v" value="B2:B6"></div>
          </div>`,
        confirmLabel: 'Create Chart',
        onConfirm: (m) => {
          sheet.charts = sheet.charts || [];
          sheet.charts.push({
            id: `c_${Date.now()}`,
            type: 'bar',
            title: m.querySelector('#gc-ch-t').value,
            labelRange: m.querySelector('#gc-ch-l').value,
            valueRange: m.querySelector('#gc-ch-v').value
          });
          chartsOpen = true;
          pushUndo(); onDirty(); renderSidePane();
        }
      });
    } else if (act === 'condFormat') {
      openModal({
        title: 'Add Conditional Formatting Rule',
        bodyHtml: `
          <div class="ao-field"><label>Range (e.g. C2:C10)</label><input class="ao-input" id="cf-rng" value="${selectedRef}:${selectedRef}"></div>
          <div class="ao-row">
            <div class="ao-field" style="flex:1;"><label>Condition</label><select class="ao-select" id="cf-t"><option value="gt">Greater Than</option><option value="lt">Less Than</option><option value="contains">Contains Text</option><option value="eq">Equals</option></select></div>
            <div class="ao-field" style="flex:1;"><label>Value</label><input class="ao-input" id="cf-v" value="500"></div>
          </div>`,
        confirmLabel: 'Add Rule',
        onConfirm: (m) => {
          sheet.conditionalFormats = sheet.conditionalFormats || [];
          sheet.conditionalFormats.push({
            range: m.querySelector('#cf-rng').value.trim(),
            type: m.querySelector('#cf-t').value,
            value: m.querySelector('#cf-v').value,
            bg: '#fbe9eb', color: '#b82832'
          });
          pushUndo(); onDirty(); renderGrid();
        }
      });
    } else if (act === 'validation') {
      openModal({
        title: 'Add Data Validation',
        bodyHtml: `
          <div class="ao-field"><label>Range (e.g. E2:E10)</label><input class="ao-input" id="dv-rng" value="${selectedRef}:${selectedRef}"></div>
          <div class="ao-field"><label>Allowed Values (comma-separated list)</label><input class="ao-input" id="dv-opts" value="OK,Over,Pending"></div>`,
        confirmLabel: 'Save Rule',
        onConfirm: (m) => {
          sheet.validations = sheet.validations || [];
          sheet.validations.push({ range: m.querySelector('#dv-rng').value.trim(), type: 'list', options: m.querySelector('#dv-opts').value });
          pushUndo(); onDirty();
          notify('Data validation rule applied.', 'success');
        }
      });
    } else if (act === 'findReplace') {
      openModal({
        title: 'Find & Replace in Sheet',
        bodyHtml: `
          <div class="ao-field"><label>Find</label><input class="ao-input" id="gc-fr-q"></div>
          <div class="ao-field"><label>Replace With</label><input class="ao-input" id="gc-fr-r"></div>`,
        confirmLabel: 'Replace All',
        onConfirm: (m) => {
          const q = m.querySelector('#gc-fr-q').value;
          const r = m.querySelector('#gc-fr-r').value;
          if (!q) return;
          let count = 0;
          for (const cell of Object.values(sheet.cells)) {
            if (typeof cell.v === 'string' && cell.v.includes(q)) {
              cell.v = cell.v.replaceAll(q, r); count++;
            }
          }
          pushUndo(); onDirty(); renderGrid();
          notify(`Replaced text in ${count} cell(s).`, 'success');
        }
      });
    } else if (act === 'exportCsv') {
      api.downloadExport('/api/grid/export-csv', { workbook: wb, sheetIdx: activeSheetIdx }, `${wb.title.replace(/\.[^.]+$/, '')}.csv`);
    } else if (act === 'print') {
      window.print();
    }
  });

  container.querySelector('[data-gc-ribbon]').addEventListener('change', (e) => {
    const act = e.target.dataset.act;
    const sheet = getSheet();
    if (act === 'cellBg') {
      sheet.cells[selectedRef] = { ...(sheet.cells[selectedRef] || { v: '' }), bg: e.target.value };
      pushUndo(); onDirty(); renderGrid();
    } else if (act === 'cellColor') {
      sheet.cells[selectedRef] = { ...(sheet.cells[selectedRef] || { v: '' }), color: e.target.value };
      pushUndo(); onDirty(); renderGrid();
    }
  });

  renderGrid();

  return {
    getDocument() { return wb; },
    handleShortcut() { return false; },
    destroy() {}
  };
}
