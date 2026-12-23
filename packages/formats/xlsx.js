// ArtOffice Formats — GridCraft XLSX (OOXML) & CSV Reader/Writer
import { createZip, readZip } from './zip.js';
import { relationships } from './ooxml.js';
import { parseCellInput, colIndexToLetters, evaluateWorkbook, formatCellRef, parseCellRef } from './formulas.js';

function escXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescXml(str) {
  return String(str ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function createStyles() {
  const fonts = [], fills = ['<patternFill patternType="none"/>','<patternFill patternType="gray125"/>'], xfs = [];
  const indices = new Map();
  function intern(list, xml) {
    const key = list === fonts ? 'font:' : list === fills ? 'fill:' : 'xf:';
    if (!indices.has(key + xml)) {
      indices.set(key + xml, list.length);
      list.push(xml);
    }
    return indices.get(key + xml);
  }
  const argb = color => /^#[0-9a-f]{6}$/i.test(color) ? 'FF' + color.slice(1).toUpperCase() : '';
  function index(cell) {
    const fg = argb(cell.color), bg = argb(cell.bg);
    const font = intern(fonts, `<font>${cell.bold ? '<b/>' : ''}${fg ? `<color rgb="${fg}"/>` : ''}<sz val="11"/><name val="Calibri"/></font>`);
    const fill = bg ? intern(fills, `<patternFill patternType="solid"><fgColor rgb="${bg}"/></patternFill>`) : 0;
    return intern(xfs, `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyFont="1" applyFill="1"/>`);
  }
  index({});
  function xml() {
    return `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="${fonts.length}">${fonts.join('')}</fonts>
  <fills count="${fills.length}">${fills.map(f => '<fill>' + f + '</fill>').join('')}</fills>
  <borders count="1"><border/></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
  }
  return { index, xml };
}

function parseStyles(xml) {
  const fonts = [...xml.matchAll(/<font\b[^>]*?(?:\/>|>[\s\S]*?<\/font>)/g)].map(([font]) => {
    const style = {};
    if (/<b\b(?![^>]*val="(?:0|false)")/.test(font)) style.bold = true;
    const color = font.match(/<color\b[^>]*rgb="(?:[\da-f]{2})?([\da-f]{6})"/i);
    if (color) style.color = '#' + color[1];
    return style;
  });
  const fills = [...xml.matchAll(/<fill\b[^>]*?(?:\/>|>[\s\S]*?<\/fill>)/g)].map(([fill]) =>
    fill.match(/<fgColor\b[^>]*rgb="(?:[\da-f]{2})?([\da-f]{6})"/i)?.[1]);
  const cellXfs = xml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] || '';
  return [...cellXfs.matchAll(/<xf\b[^>]*>/g)].map(([xf]) => {
    const style = { ...fonts[xf.match(/fontId="(\d+)"/)?.[1] || 0] };
    const bg = fills[xf.match(/fillId="(\d+)"/)?.[1]];
    if (bg) style.bg = '#' + bg;
    return style;
  });
}

/**
 * Build a standards-compliant OOXML .xlsx Buffer preserving multiple sheets,
 * formulas, cached values, bold styles, merged cells, and frozen panes.
 */
export function buildXlsxBuffer(workbook) {
  const { computed } = evaluateWorkbook(workbook);
  const styles = createStyles();
  let stringCount = 0;
  const sharedStrings = [];
  const ssIndex = new Map();
  const internString = (str) => {
    stringCount++;
    const s = String(str);
    if (ssIndex.has(s)) return ssIndex.get(s);
    const idx = sharedStrings.length;
    sharedStrings.push(s);
    ssIndex.set(s, idx);
    return idx;
  };

  const sheetFiles = {};
  const sheetEntries = [];
  const sheetRels = [];
  const overrides = [];

  workbook.sheets.forEach((sheet, sIdx) => {
    const sheetNum = sIdx + 1;
    const rId = `rId${sheetNum}`;
    sheetEntries.push(`<sheet name="${escXml(sheet.name || `Sheet${sheetNum}`)}" sheetId="${sheetNum}" r:id="${rId}"/>`);
    sheetRels.push(`<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sheetNum}.xml"/>`);
    overrides.push(`<Override PartName="/xl/worksheets/sheet${sheetNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);

    // Group cells by row number
    const rowsMap = new Map();
    for (const [ref, cell] of Object.entries(sheet.cells || {})) {
      const pos = parseCellRef(ref);
      if (!pos) continue;
      if (!rowsMap.has(pos.row)) rowsMap.set(pos.row, []);
      rowsMap.get(pos.row).push({ ref: ref.toUpperCase(), col: pos.col, cell });
    }

    const sortedRows = [...rowsMap.keys()].sort((a, b) => a - b);
    const rowsXml = sortedRows.map(rIdx => {
      const rowCells = rowsMap.get(rIdx).sort((a, b) => a.col - b.col);
      const cellsXml = rowCells.map(({ ref, cell }) => {
        const style = styles.index(cell);
        const styleAttr = style ? ` s="${style}"` : '';
        const computedVal = computed[sIdx]?.[ref];
        if (typeof cell.f === 'string' && cell.f.trim().startsWith('=')) {
          const expr = escXml(cell.f.trim().slice(1));
          const isBool = typeof computedVal === 'boolean';
          const type = isBool ? 'b' : typeof computedVal === 'string' ? 'str' : 'n';
          const cached = isBool ? Number(computedVal) : computedVal;
          const vXml = cached != null && cached !== '' ? `<v>${escXml(cached)}</v>` : '';
          return `<c r="${ref}"${styleAttr} t="${type}"><f>${expr}</f>${vXml}</c>`;
        }
        const val = cell.v;
        if (val === '' || val == null) return style ? `<c r="${ref}"${styleAttr}/>` : '';
        if (typeof val === 'boolean') return `<c r="${ref}"${styleAttr} t="b"><v>${Number(val)}</v></c>`;
        if (Number.isFinite(val)) return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
        const idx = internString(val);
        return `<c r="${ref}"${styleAttr} t="s"><v>${idx}</v></c>`;
      }).join('');
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    }).join('');

    let sheetViews = '<sheetViews><sheetView workbookViewId="0"';
    if (sheet.freezeRows > 0 || sheet.freezeCols > 0) {
      const topLeft = formatCellRef(sheet.freezeCols || 0, sheet.freezeRows || 0);
      sheetViews += `><pane${sheet.freezeCols > 0 ? ` xSplit="${sheet.freezeCols}"` : ''}${sheet.freezeRows > 0 ? ` ySplit="${sheet.freezeRows}"` : ''} topLeftCell="${topLeft}" activePane="${sheet.freezeCols ? (sheet.freezeRows ? 'bottomRight' : 'topRight') : 'bottomLeft'}" state="frozen"/></sheetView></sheetViews>`;
    } else {
      sheetViews += '/></sheetViews>';
    }

    const mergesXml = (sheet.merges && sheet.merges.length > 0)
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map(m => `<mergeCell ref="${escXml(m)}"/>`).join('')}</mergeCells>`
      : '';

    sheetFiles[`xl/worksheets/sheet${sheetNum}.xml`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${sheetViews}
  <sheetData>${rowsXml}</sheetData>
  ${mergesXml}
</worksheet>`;
  });

  const ssRelId = `rId${workbook.sheets.length + 1}`;
  const stylesRelId = `rId${workbook.sheets.length + 2}`;

  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${stringCount}" uniqueCount="${sharedStrings.length}">
${sharedStrings.map(s => `  <si><t xml:space="preserve">${escXml(s)}</t></si>`).join('\n')}
</sst>`;

  const stylesXml = styles.xml();
  const active = workbook.sheets[workbook.activeSheet] ? workbook.activeSheet : 0;
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews><workbookView activeTab="${active}"/></bookViews>
  <sheets>${sheetEntries.join('')}</sheets>
</workbook>`;

  const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetRels.join('\n  ')}
  <Relationship Id="${ssRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
  <Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${overrides.join('\n  ')}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  return createZip({
    '[Content_Types].xml': contentTypes,
    '_rels/.rels': rootRels,
    'xl/workbook.xml': workbookXml,
    'xl/_rels/workbook.xml.rels': wbRelsXml,
    'xl/sharedStrings.xml': sharedStringsXml,
    'xl/styles.xml': stylesXml,
    ...sheetFiles
  });
}

/**
 * Parse a standard OOXML .xlsx Buffer into GridCraft workbook state.
 */
export function parseXlsxBuffer(buffer, title = 'Imported Workbook') {
  const entries = readZip(buffer);
  const wbBuf = entries.get('xl/workbook.xml');
  if (!wbBuf) throw new Error('Invalid XLSX: missing xl/workbook.xml');

  // Shared strings
  const sharedStrings = [];
  const ssBuf = entries.get('xl/sharedStrings.xml');
  if (ssBuf) {
    const ssXml = ssBuf.toString('utf8');
    for (const si of ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      const text = [...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => unescXml(t[1])).join('');
      sharedStrings.push(text);
    }
  }

  const styles = parseStyles(entries.get('xl/styles.xml')?.toString('utf8') || '');
  const relMap = relationships(entries.get('xl/_rels/workbook.xml.rels')?.toString('utf8') || '');

  const sheets = [];
  const wbXml = wbBuf.toString('utf8');
  let sheetIndex = 0;

  for (const sm of wbXml.matchAll(/<sheet\s+([^>]+)\/>/g)) {
    sheetIndex++;
    const attrs = sm[1];
    const name = unescXml((attrs.match(/name="([^"]+)"/) || [])[1] || `Sheet${sheetIndex}`);
    const rId = (attrs.match(/r:id="([^"]+)"/) || [])[1];
    const target = relMap.get(rId)?.replace(/^\/?xl\//, '') || `worksheets/sheet${sheetIndex}.xml`;
    const sheetBuf = entries.get(`xl/${target}`) || entries.get(target);
    if (!sheetBuf) throw new Error(`Invalid XLSX: worksheet missing for ${name}`);
    const cells = {};
    const merges = [];
    let freezeRows = 0;
    let freezeCols = 0;

    if (sheetBuf) {
      const sXml = sheetBuf.toString('utf8');
      const paneM = sXml.match(/<pane([^>]+)\/>/);
      if (paneM && /state="frozen"/.test(paneM[1])) {
        freezeRows = Number((paneM[1].match(/ySplit="(\d+)"/) || [])[1] || 0);
        freezeCols = Number((paneM[1].match(/xSplit="(\d+)"/) || [])[1] || 0);
      }
      for (const mm of sXml.matchAll(/<mergeCell[^>]*ref="([^"]+)"/g)) {
        merges.push(mm[1]);
      }
      for (const cm of sXml.matchAll(/<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const cAttrs = cm[1];
        const inner = cm[2] || '';
        const ref = (cAttrs.match(/r="([A-Z]+\d+)"/i) || [])[1]?.toUpperCase();
        if (!ref) continue;
        const type = (cAttrs.match(/t="([^"]+)"/) || [])[1] || '';
        const styleIdx = Number((cAttrs.match(/s="(\d+)"/) || [])[1] || 0);
        const fM = inner.match(/<f[^>]*>([\s\S]*?)<\/f>/);
        const vM = inner.match(/<v>([\s\S]*?)<\/v>/);
        const cellObj = { ...styles[styleIdx] };

        if (fM) {
          cellObj.f = '=' + unescXml(fM[1]);
        } else if (type === 's' && vM) {
          cellObj.v = sharedStrings[Number(vM[1])] ?? '';
        } else if (type === 'inlineStr') {
          cellObj.v = [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(t => unescXml(t[1])).join('');
        } else if (type === 'b' && vM) {
          cellObj.v = vM[1] === '1' || vM[1] === 'true';
        } else if (type === 'str' && vM) {
          cellObj.v = unescXml(vM[1]);
        } else if (vM) {
          const n = Number(vM[1]);
          cellObj.v = Number.isNaN(n) ? unescXml(vM[1]) : n;
        }
        if (Object.keys(cellObj).length) {
          cells[ref] = cellObj;
        }
      }
    }

    sheets.push({
      name,
      cells,
      merges,
      freezeRows,
      freezeCols,
      conditionalFormats: [],
      validations: [],
      charts: []
    });
  }

  if (sheets.length === 0) {
    sheets.push({ name: 'Sheet1', cells: {}, merges: [], freezeRows: 0, freezeCols: 0, conditionalFormats: [], validations: [], charts: [] });
  }
  const active = Number(wbXml.match(/<workbookView\b[^>]*activeTab="(\d+)"/)?.[1]);
  return { title, activeSheet: sheets[active] ? active : 0, sheets };
}

/**
 * RFC-4180 CSV parser & serializer.
 */
export function parseCsvToWorkbook(csvText, title = 'Imported CSV') {
  const delimiter = /\.tsv$/i.test(title) ? '\t' : ',';
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const text = String(csvText || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field); field = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(field); rows.push(row); row = []; field = ''; i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field); rows.push(row); row = []; field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const cells = {};
  rows.forEach((r, rIdx) => {
    r.forEach((val, cIdx) => {
      if (val === '') return;
      const ref = `${colIndexToLetters(cIdx)}${rIdx + 1}`;
      cells[ref] = { v: parseCellInput(val) };
    });
  });

  return {
    title,
    activeSheet: 0,
    sheets: [{ name: 'Sheet1', cells, merges: [], freezeRows: 0, freezeCols: 0, conditionalFormats: [], validations: [], charts: [] }]
  };
}

export function exportSheetToCsv(workbook, sheetIdx = 0, delimiter = ',') {
  const sheet = workbook.sheets[sheetIdx];
  if (!sheet) return '';
  const { computed } = evaluateWorkbook(workbook);
  const vals = computed[sheetIdx] || {};

  let maxR = -1, maxC = -1;
  for (const ref of Object.keys(sheet.cells || {})) {
    const p = parseCellRef(ref);
    if (p) {
      if (p.row > maxR) maxR = p.row;
      if (p.col > maxC) maxC = p.col;
    }
  }
  if (maxR < 0) return '';

  const lines = [];
  for (let r = 0; r <= maxR; r++) {
    const row = [];
    for (let c = 0; c <= maxC; c++) {
      const ref = formatCellRef(c, r);
      const raw = vals[ref] ?? '';
      let str = String(raw);
      // Guard against CSV/Excel formula injection (=CMD|..., +..., -..., @...)
      if (typeof raw === 'string' && /^[=+\-@\t\r\n]/.test(str)) {
        str = `'${str}`;
      }
      if (str.includes(delimiter) || /["\r\n]/.test(str)) {
        row.push(`"${str.replace(/"/g, '""')}"`);
      } else {
        row.push(str);
      }
    }
    lines.push(row.join(delimiter));
  }
  return lines.join('\r\n');
}
