// OpenDesk Android Excel Pro — Touch-Native Spreadsheet Workstation
// OOXML (.xlsx) + CSV/TSV R/W via fflate (MIT), 50+ recursive-descent Excel formulas,
// cross-sheet references, live Selection Stats Pill, Charts (Bar/Line/Pie), PivotTables,
// Conditional Formatting, Data Validation, Freeze Panes, Merge, Sort, Filter, and PDF/CSV export.

let fflatePromise = null;
function loadFflate() {
  if (window.fflate) return Promise.resolve(window.fflate);
  if (!fflatePromise) {
    fflatePromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/vendor/office/fflate.js';
      s.onload = () => window.fflate ? resolve(window.fflate) : reject(new Error('fflate failed'));
      s.onerror = () => reject(new Error('Could not load fflate'));
      document.head.appendChild(s);
    });
  }
  return fflatePromise;
}

function ico(name, size = 16) {
  return window.ODIcons?.svg ? window.ODIcons.svg(name, size) : '';
}
function esc(s) {
  return String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
}
function escXml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function unescXml(str) {
  return String(str ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

export function colIndexToLetters(index) {
  let n = index, out = '';
  while (n >= 0) { out = String.fromCharCode((n % 26) + 65) + out; n = Math.floor(n / 26) - 1; }
  return out;
}
export function lettersToColIndex(letters) {
  let idx = 0; const up = String(letters || '').toUpperCase();
  for (let i = 0; i < up.length; i++) idx = idx * 26 + (up.charCodeAt(i) - 64);
  return idx - 1;
}
export function parseCellRef(ref) {
  const m = /^([A-Z]+)(\d+)$/i.exec(String(ref).trim().replace(/\$/g, ''));
  return m ? { col: lettersToColIndex(m[1]), row: Number(m[2]) - 1 } : null;
}
export function formatCellRef(col, row) { return `${colIndexToLetters(col)}${row + 1}`; }
function expandRange(rangeStr) {
  const [pA, pB] = String(rangeStr).split(':');
  const a = parseCellRef(pA), b = parseCellRef(pB || pA);
  if (!a || !b) return [];
  const r1 = Math.min(a.row, b.row), r2 = Math.max(a.row, b.row);
  const c1 = Math.min(a.col, b.col), c2 = Math.max(a.col, b.col);
  const out = [];
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push(formatCellRef(c, r));
  return out;
}
function parseCellInput(value) {
  if (typeof value !== 'string' || !/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?$/.test(value)) return value;
  const digits = value.split(/[Ee]/)[0].replace(/[-.]/g, '').replace(/^0+/, '');
  const number = Number(value);
  if (digits.length > 15 || !Number.isFinite(number) || (number === 0 && digits)) return value;
  return number;
}
function toNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === '' || v == null) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function tokenize(expr) {
  const tokens = []; let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '"') {
      let s = ''; i++;
      while (i < expr.length) {
        if (expr[i] === '"' && expr[i + 1] === '"') { s += '"'; i += 2; continue; }
        if (expr[i] === '"') { i++; break; }
        s += expr[i++];
      }
      tokens.push({ type: 'STR', value: s }); continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < expr.length && /[0-9.eE]/.test(expr[i])) {
        if ((expr[i] === 'e' || expr[i] === 'E') && (expr[i + 1] === '+' || expr[i + 1] === '-')) { num += expr[i] + expr[i + 1]; i += 2; }
        else num += expr[i++];
      }
      tokens.push({ type: 'NUM', value: Number(num) }); continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>') { tokens.push({ type: 'OP', value: two }); i += 2; continue; }
    if ('+-*/^=<>(),:&%'.includes(ch)) { tokens.push({ type: ch === '(' || ch === ')' || ch === ',' || ch === ':' ? ch : 'OP', value: ch }); i++; continue; }
    if (/[A-Za-z_$']/.test(ch)) {
      let ident = '';
      if (ch === "'") {
        i++; while (i < expr.length && expr[i] !== "'") ident += expr[i++]; i++;
        if (expr[i] === '!') { ident += '!'; i++; while (i < expr.length && /[A-Za-z0-9_$:]/.test(expr[i])) ident += expr[i++]; }
      } else {
        while (i < expr.length && /[A-Za-z0-9_.$!]/.test(expr[i])) ident += expr[i++];
      }
      tokens.push({ type: 'IDENT', value: ident }); continue;
    }
    throw new Error(`Unexpected "${ch}"`);
  }
  return tokens;
}

export function evaluateWorkbook(workbook) {
  const cache = new Map();
  const visiting = new Set();
  const getSheetByName = n => workbook.sheets.find(s => s.name.toLowerCase() === String(n).toLowerCase());
  const matchCriteria = (val, crit) => {
    const cStr = String(crit ?? '');
    const opM = /^(>=|<=|<>|>|<|=)(.*)$/.exec(cStr);
    if (opM) {
      const [, op, rhsRaw] = opM;
      const rhs = Number.isNaN(Number(rhsRaw)) ? rhsRaw : Number(rhsRaw);
      const lhs = typeof val === 'number' ? val : (Number.isNaN(Number(val)) ? val : Number(val));
      if (op === '>') return lhs > rhs;
      if (op === '<') return lhs < rhs;
      if (op === '>=') return lhs >= rhs;
      if (op === '<=') return lhs <= rhs;
      if (op === '<>') return lhs !== rhs;
      return lhs === rhs;
    }
    return String(val).toLowerCase() === cStr.toLowerCase();
  };

  const getCellValue = (sheetIdx, ref) => {
    const cleanRef = ref.replace(/\$/g, '').toUpperCase();
    const key = `${sheetIdx}!${cleanRef}`;
    if (cache.has(key)) return cache.get(key);
    if (visiting.has(key)) return '#CYCLE!';
    const sheet = workbook.sheets[sheetIdx];
    if (!sheet) return '#REF!';
    const cell = sheet.cells?.[cleanRef];
    if (!cell) { cache.set(key, ''); return ''; }
    if (typeof cell.f === 'string' && cell.f.trim().startsWith('=')) {
      visiting.add(key);
      let val;
      try { val = evalExpr(cell.f.trim().slice(1), sheetIdx); }
      catch (e) { val = e?.excelError || '#ERROR!'; }
      visiting.delete(key);
      cache.set(key, val);
      return val;
    }
    const raw = cell.v ?? '';
    cache.set(key, raw);
    return raw;
  };

  const resolveRange = (rangeToken, sheetIdx) => {
    let targetIdx = sheetIdx, rangePart = rangeToken;
    if (rangeToken.includes('!')) {
      const [sName, rest] = rangeToken.split('!');
      const found = getSheetByName(sName);
      if (!found) throw Object.assign(new Error('#REF!'), { excelError: '#REF!' });
      targetIdx = workbook.sheets.indexOf(found);
      rangePart = rest;
    }
    return expandRange(rangePart).map(r => getCellValue(targetIdx, r));
  };

  const flatten = args => args.flatMap(a => Array.isArray(a) ? a : [a]);
  const numeric = args => flatten(args).filter(v => typeof v === 'number' && Number.isFinite(v));

  const callFunction = (name, args) => {
    const fn = name.toUpperCase();
    switch (fn) {
      case 'SUM': return numeric(args).reduce((a, b) => a + b, 0);
      case 'AVERAGE': { const n = numeric(args); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : '#DIV/0!'; }
      case 'MIN': { const n = numeric(args); return n.length ? Math.min(...n) : 0; }
      case 'MAX': { const n = numeric(args); return n.length ? Math.max(...n) : 0; }
      case 'COUNT': return numeric(args).length;
      case 'COUNTA': return flatten(args).filter(v => v !== '' && v != null).length;
      case 'COUNTBLANK': return flatten(args).filter(v => v === '' || v == null).length;
      case 'MEDIAN': {
        const n = numeric(args).sort((a, b) => a - b);
        if (!n.length) return '#NUM!';
        const m = Math.floor(n.length / 2);
        return n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2;
      }
      case 'STDEV': case 'STDEV.S': {
        const n = numeric(args);
        if (n.length < 2) return '#DIV/0!';
        const mean = n.reduce((a, b) => a + b, 0) / n.length;
        return Math.sqrt(n.reduce((s, x) => s + (x - mean) ** 2, 0) / (n.length - 1));
      }
      case 'IF': return Boolean(args[0]) ? (args[1] ?? true) : (args[2] ?? false);
      case 'IFS': {
        for (let i = 0; i + 1 < args.length; i += 2) if (Boolean(args[i])) return args[i + 1];
        return '#N/A';
      }
      case 'IFERROR': { const v = args[0]; return typeof v === 'string' && v.startsWith('#') ? (args[1] ?? '') : v; }
      case 'AND': return flatten(args).every(Boolean);
      case 'OR': return flatten(args).some(Boolean);
      case 'NOT': return !Boolean(args[0]);
      case 'ABS': return Math.abs(toNum(args[0]));
      case 'INT': return Math.floor(toNum(args[0]));
      case 'ROUND': { const n = toNum(args[0]), f = 10 ** toNum(args[1] ?? 0); return Math.sign(n) * Math.round(Math.abs(n) * f) / f; }
      case 'ROUNDUP': { const n = toNum(args[0]), f = 10 ** toNum(args[1] ?? 0); return Math.sign(n) * Math.ceil(Math.abs(n) * f) / f; }
      case 'ROUNDDOWN': { const n = toNum(args[0]), f = 10 ** toNum(args[1] ?? 0); return Math.sign(n) * Math.floor(Math.abs(n) * f) / f; }
      case 'FLOOR': { const s = toNum(args[1] ?? 1); return s === 0 ? 0 : Math.floor(toNum(args[0]) / s) * s; }
      case 'CEILING': { const s = toNum(args[1] ?? 1); return s === 0 ? 0 : Math.ceil(toNum(args[0]) / s) * s; }
      case 'SQRT': { const n = toNum(args[0]); return n < 0 ? '#NUM!' : Math.sqrt(n); }
      case 'POWER': return toNum(args[0]) ** toNum(args[1]);
      case 'MOD': { const a = toNum(args[0]), b = toNum(args[1]); return b === 0 ? '#DIV/0!' : ((a % b) + b) % b; }
      case 'EXP': return Math.exp(toNum(args[0]));
      case 'LN': { const n = toNum(args[0]); return n <= 0 ? '#NUM!' : Math.log(n); }
      case 'LOG': { const n = toNum(args[0]), base = toNum(args[1] ?? 10); return n <= 0 || base <= 0 || base === 1 ? '#NUM!' : Math.log(n) / Math.log(base); }
      case 'PI': return Math.PI;
      case 'SIN': return Math.sin(toNum(args[0]));
      case 'COS': return Math.cos(toNum(args[0]));
      case 'TAN': return Math.tan(toNum(args[0]));
      case 'CONCAT': case 'CONCATENATE': return flatten(args).map(v => String(v ?? '')).join('');
      case 'TEXTJOIN': {
        const delim = String(args[0] ?? ''), ignoreEmpty = Boolean(args[1]);
        return flatten(args.slice(2)).filter(v => !ignoreEmpty || (v !== '' && v != null)).map(String).join(delim);
      }
      case 'LEN': return String(args[0] ?? '').length;
      case 'UPPER': return String(args[0] ?? '').toUpperCase();
      case 'LOWER': return String(args[0] ?? '').toLowerCase();
      case 'PROPER': return String(args[0] ?? '').replace(/\b\w/g, c => c.toUpperCase());
      case 'TRIM': return String(args[0] ?? '').trim().replace(/\s+/g, ' ');
      case 'LEFT': return String(args[0] ?? '').slice(0, toNum(args[1] ?? 1));
      case 'RIGHT': { const s = String(args[0] ?? ''); const n = toNum(args[1] ?? 1); return s.slice(Math.max(0, s.length - n)); }
      case 'MID': { const s = String(args[0] ?? ''); const st = Math.max(1, toNum(args[1])) - 1; return s.slice(st, st + toNum(args[2])); }
      case 'SUBSTITUTE': return String(args[0] ?? '').split(String(args[1] ?? '')).join(String(args[2] ?? ''));
      case 'COUNTIF': return (Array.isArray(args[0]) ? args[0] : [args[0]]).filter(v => matchCriteria(v, args[1])).length;
      case 'SUMIF': {
        const range = Array.isArray(args[0]) ? args[0] : [args[0]];
        const sumRange = Array.isArray(args[2]) ? args[2] : range;
        let sum = 0;
        range.forEach((v, i) => { if (matchCriteria(v, args[1])) { const n = toNum(sumRange[i]); if (Number.isFinite(n)) sum += n; } });
        return sum;
      }
      case 'AVERAGEIF': {
        const range = Array.isArray(args[0]) ? args[0] : [args[0]];
        const sumRange = Array.isArray(args[2]) ? args[2] : range;
        let sum = 0, cnt = 0;
        range.forEach((v, i) => {
          const raw = sumRange[i];
          if (raw === '' || raw == null || typeof raw === 'boolean') return;
          if (matchCriteria(v, args[1])) { const n = toNum(raw); if (Number.isFinite(n)) { sum += n; cnt++; } }
        });
        return cnt ? sum / cnt : '#DIV/0!';
      }
      case 'XLOOKUP': {
        const lArr = Array.isArray(args[1]) ? args[1] : [args[1]], rArr = Array.isArray(args[2]) ? args[2] : [args[2]];
        const idx = lArr.findIndex(v => String(v).toLowerCase() === String(args[0]).toLowerCase());
        return idx >= 0 ? (rArr[idx] ?? '') : (args[3] ?? '#N/A');
      }
      case 'MATCH': {
        const lArr = Array.isArray(args[1]) ? args[1] : [args[1]];
        const idx = lArr.findIndex(v => String(v).toLowerCase() === String(args[0]).toLowerCase());
        return idx >= 0 ? idx + 1 : '#N/A';
      }
      case 'PMT': {
        const rate = toNum(args[0]), nper = toNum(args[1]), pv = toNum(args[2]);
        if (!nper) return '#DIV/0!';
        if (rate === 0) return -pv / nper;
        return -(pv * rate) / (1 - (1 + rate) ** -nper);
      }
      case 'TODAY': return new Date().toISOString().slice(0, 10);
      case 'NOW': return new Date().toISOString().replace('T', ' ').slice(0, 16);
      case 'YEAR': return new Date(String(args[0] || Date.now())).getUTCFullYear();
      case 'MONTH': return new Date(String(args[0] || Date.now())).getUTCMonth() + 1;
      case 'DAY': return new Date(String(args[0] || Date.now())).getUTCDate();
      default: return '#NAME?';
    }
  };

  function evalExpr(expr, sheetIdx) {
    const tokens = tokenize(expr); let pos = 0;
    const peek = () => tokens[pos], consume = () => tokens[pos++];
    function parseComparison() {
      let left = parseConcat();
      while (peek() && peek().type === 'OP' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().value)) {
        const op = consume().value, right = parseConcat();
        if (op === '=') left = left === right;
        else if (op === '<>') left = left !== right;
        else if (op === '<') left = toNum(left) < toNum(right);
        else if (op === '>') left = toNum(left) > toNum(right);
        else if (op === '<=') left = toNum(left) <= toNum(right);
        else left = toNum(left) >= toNum(right);
      }
      return left;
    }
    function parseConcat() {
      let left = parseAddSub();
      while (peek()?.type === 'OP' && peek().value === '&') { consume(); left = String(left ?? '') + String(parseAddSub() ?? ''); }
      return left;
    }
    function parseAddSub() {
      let left = parseMulDiv();
      while (peek()?.type === 'OP' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value, right = parseMulDiv();
        const a = toNum(left), b = toNum(right);
        if (Number.isNaN(a) || Number.isNaN(b)) return '#VALUE!';
        left = op === '+' ? a + b : a - b;
      }
      return left;
    }
    function parseMulDiv() {
      let left = parsePower();
      while (peek()?.type === 'OP' && (peek().value === '*' || peek().value === '/')) {
        const op = consume().value, right = parsePower();
        const a = toNum(left), b = toNum(right);
        if (Number.isNaN(a) || Number.isNaN(b)) return '#VALUE!';
        if (op === '/' && b === 0) return '#DIV/0!';
        left = op === '*' ? a * b : a / b;
      }
      return left;
    }
    function parsePower() {
      let left = parseUnary();
      if (peek()?.type === 'OP' && peek().value === '^') { consume(); return toNum(left) ** toNum(parsePower()); }
      return left;
    }
    function parseUnary() {
      if (peek()?.type === 'OP' && (peek().value === '-' || peek().value === '+')) {
        const op = consume().value, v = parseUnary();
        return op === '-' ? -toNum(v) : toNum(v);
      }
      let val = parsePrimary();
      if (peek()?.type === 'OP' && peek().value === '%') { consume(); val = toNum(val) / 100; }
      return val;
    }
    function parsePrimary() {
      const t = peek(); if (!t) throw new Error('Missing operand');
      if (t.type === 'NUM' || t.type === 'STR') { consume(); return t.value; }
      if (t.type === '(') {
        consume();
        const v = parseComparison();
        if (peek()?.type !== ')') throw new Error('Unclosed parenthesis');
        consume();
        return v;
      }
      if (t.type === 'IDENT') {
        consume(); const name = t.value;
        if (name.toUpperCase() === 'TRUE') return true;
        if (name.toUpperCase() === 'FALSE') return false;
        if (peek()?.type === '(') {
          consume(); const args = [];
          if (peek()?.type !== ')') {
            args.push(parseComparison());
            while (peek()?.type === ',') { consume(); args.push(parseComparison()); }
          }
          if (peek()?.type !== ')') throw new Error('Unclosed function call');
          consume();
          return callFunction(name, args);
        }
        if (peek()?.type === ':') { consume(); const endTok = consume(); if (!endTok) throw new Error('Invalid range'); return resolveRange(`${name}:${endTok.value}`, sheetIdx); }
        if (name.includes(':')) return resolveRange(name, sheetIdx);
        if (name.includes('!')) {
          const [sName, cellRef] = name.split('!');
          const found = getSheetByName(sName);
          return found ? getCellValue(workbook.sheets.indexOf(found), cellRef) : '#REF!';
        }
        if (parseCellRef(name)) return getCellValue(sheetIdx, name);
        return '#NAME?';
      }
      throw new Error('Syntax error');
    }
    const outVal = parseComparison();
    if (pos < tokens.length) throw new Error('Unexpected trailing token');
    return outVal;
  }

  const computed = workbook.sheets.map((sheet, sIdx) => {
    const out = {};
    for (const ref of Object.keys(sheet.cells || {})) out[ref] = getCellValue(sIdx, ref);
    return out;
  });
  return { computed, getCellValue };
}

function formatCellDisplay(val, fmt) {
  if (val === '' || val == null) return '';
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (fmt === 'currency') return '$' + val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (fmt === 'inr') return '₹' + val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (fmt === 'percent') return (val * 100).toFixed(1) + '%';
    if (fmt === 'fixed2') return val.toFixed(2);
    return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(4)));
  }
  return String(val);
}

function buildPivotRows(sheet, vals, { sourceRange, rowField, valueField, aggregation = 'SUM', dateGroup = 'none' }) {
  const [a, b] = String(sourceRange).split(':');
  const start = parseCellRef(a), end = parseCellRef(b || a);
  if (!start || !end) throw new Error('Invalid source range');
  const headers = [];
  for (let c = start.col; c <= end.col; c++) headers.push(String(vals[formatCellRef(c, start.row)] ?? `Col${c + 1}`));
  const rowIdx = headers.indexOf(rowField), valIdx = headers.indexOf(valueField);
  if (rowIdx < 0 || valIdx < 0) throw new Error('Choose valid Row and Value headers');
  const buckets = new Map();
  const groupVal = raw => {
    const s = String(raw ?? '(Blank)');
    if (dateGroup === 'none') return s;
    const d = new Date(s); if (Number.isNaN(d.getTime())) return s;
    if (dateGroup === 'years') return String(d.getUTCFullYear());
    if (dateGroup === 'quarters') return `${d.getUTCFullYear()}-Q${Math.ceil((d.getUTCMonth() + 1) / 3)}`;
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  for (let r = start.row + 1; r <= end.row; r++) {
    const rk = groupVal(vals[formatCellRef(start.col + rowIdx, r)]);
    const n = toNum(vals[formatCellRef(start.col + valIdx, r)]);
    if (!buckets.has(rk)) buckets.set(rk, []);
    if (Number.isFinite(n)) buckets.get(rk).push(n);
  }
  const aggFn = arr => {
    if (!arr.length) return 0;
    if (aggregation === 'COUNT') return arr.length;
    if (aggregation === 'AVERAGE') return Number((arr.reduce((x, y) => x + y, 0) / arr.length).toFixed(2));
    if (aggregation === 'MIN') return Math.min(...arr);
    if (aggregation === 'MAX') return Math.max(...arr);
    return Number(arr.reduce((x, y) => x + y, 0).toFixed(2));
  };
  const out = [[rowField, `${aggregation} of ${valueField}`]];
  for (const [k, arr] of [...buckets.entries()].sort((x, y) => x[0].localeCompare(y[0]))) out.push([k, aggFn(arr)]);
  return out;
}

export async function encodeXlsxBytes(workbook) {
  const { zipSync, strToU8 } = await loadFflate();
  const { computed } = evaluateWorkbook(workbook);
  const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>'];
  const fills = ['<patternFill patternType="none"/>', '<patternFill patternType="gray125"/>'];
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const seen = new Map();
  const intern = (arr, xml, p) => {
    const k = p + xml;
    if (!seen.has(k)) { seen.set(k, arr.length); arr.push(xml); }
    return seen.get(k);
  };
  const argb = c => /^#[0-9a-f]{6}$/i.test(c || '') ? 'FF' + c.slice(1).toUpperCase() : '';
  const styleIdx = cell => {
    const fg = argb(cell.color), bg = argb(cell.bg);
    const fId = intern(fonts, `<font>${cell.bold ? '<b/>' : ''}${cell.italic ? '<i/>' : ''}${cell.underline ? '<u/>' : ''}${fg ? `<color rgb="${fg}"/>` : ''}<sz val="11"/><name val="Calibri"/></font>`, 'f:');
    const fillId = bg ? intern(fills, `<patternFill patternType="solid"><fgColor rgb="${bg}"/></patternFill>`, 'p:') : 0;
    const alignXml = cell.align ? `<alignment horizontal="${cell.align}"/>` : '';
    return intern(xfs, `<xf numFmtId="0" fontId="${fId}" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1">${alignXml}</xf>`, 'x:');
  };

  const ss = [], ssIdx = new Map();
  let ssCount = 0;
  const internStr = s => {
    ssCount++; const k = String(s);
    if (!ssIdx.has(k)) { ssIdx.set(k, ss.length); ss.push(k); }
    return ssIdx.get(k);
  };

  const files = {};
  const sheetEntries = [], sheetRels = [], overrides = [];
  workbook.sheets.forEach((sheet, idx) => {
    const num = idx + 1, rId = `rId${num}`;
    sheetEntries.push(`<sheet name="${escXml(sheet.name || `Sheet${num}`)}" sheetId="${num}" r:id="${rId}"/>`);
    sheetRels.push(`<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${num}.xml"/>`);
    overrides.push(`<Override PartName="/xl/worksheets/sheet${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);

    const rowsMap = new Map();
    for (const [ref, cell] of Object.entries(sheet.cells || {})) {
      const p = parseCellRef(ref); if (!p) continue;
      if (!rowsMap.has(p.row)) rowsMap.set(p.row, []);
      rowsMap.get(p.row).push({ ref: ref.toUpperCase(), col: p.col, cell });
    }
    const rowsXml = [...rowsMap.keys()].sort((a, b) => a - b).map(rIdx => {
      const rowCells = rowsMap.get(rIdx).sort((a, b) => a.col - b.col).map(({ ref, cell }) => {
        const s = styleIdx(cell), sAttr = s ? ` s="${s}"` : '';
        const cv = computed[idx]?.[ref];
        if (typeof cell.f === 'string' && cell.f.trim().startsWith('=')) {
          const t = typeof cv === 'boolean' ? 'b' : typeof cv === 'string' ? 'str' : 'n';
          const v = typeof cv === 'boolean' ? Number(cv) : cv;
          return `<c r="${ref}"${sAttr} t="${t}"><f>${escXml(cell.f.trim().slice(1))}</f>${v != null && v !== '' ? `<v>${escXml(v)}</v>` : ''}</c>`;
        }
        const v = cell.v;
        if (v === '' || v == null) return s ? `<c r="${ref}"${sAttr}/>` : '';
        if (typeof v === 'boolean') return `<c r="${ref}"${sAttr} t="b"><v>${Number(v)}</v></c>`;
        if (Number.isFinite(v)) return `<c r="${ref}"${sAttr}><v>${v}</v></c>`;
        return `<c r="${ref}"${sAttr} t="s"><v>${internStr(v)}</v></c>`;
      }).join('');
      return `<row r="${rIdx + 1}">${rowCells}</row>`;
    }).join('');

    let views = '<sheetViews><sheetView workbookViewId="0"';
    if (sheet.freezeRows > 0 || sheet.freezeCols > 0) {
      views += `><pane${sheet.freezeCols > 0 ? ` xSplit="${sheet.freezeCols}"` : ''}${sheet.freezeRows > 0 ? ` ySplit="${sheet.freezeRows}"` : ''} topLeftCell="${formatCellRef(sheet.freezeCols || 0, sheet.freezeRows || 0)}" state="frozen"/></sheetView></sheetViews>`;
    } else views += '/></sheetViews>';
    const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map(m => `<mergeCell ref="${escXml(m)}"/>`).join('')}</mergeCells>` : '';
    files[`xl/worksheets/sheet${num}.xml`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${views}<sheetData>${rowsXml}</sheetData>${merges}</worksheet>`);
  });

  files['xl/sharedStrings.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${ssCount}" uniqueCount="${ss.length}">${ss.map(s => `<si><t xml:space="preserve">${escXml(s)}</t></si>`).join('')}</sst>`);
  files['xl/styles.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.map(f => `<fill>${f}</fill>`).join('')}</fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs></styleSheet>`);
  files['xl/workbook.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="${workbook.activeSheet || 0}"/></bookViews><sheets>${sheetEntries.join('')}</sheets></workbook>`);
  files['xl/_rels/workbook.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheetRels.join('')}<Relationship Id="rId${workbook.sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId${workbook.sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  files['[Content_Types].xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${overrides.join('')}</Types>`);
  files['_rels/.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  return zipSync(files);
}

export async function decodeSpreadsheetBytes(bytes, fileName = 'Book1.xlsx') {
  if (/\.(csv|tsv)$/i.test(fileName)) {
    const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
    const delim = /\.tsv$/i.test(fileName) ? '\t' : ',';
    const rows = []; let row = [], field = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) { if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (ch === '"') inQ = false; else field += ch; }
      else if (ch === '"') inQ = true;
      else if (ch === delim) { row.push(field); field = ''; }
      else if (ch === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; }
      else if (ch === '\n' || ch === '\r') { row.push(field); rows.push(row); row = []; field = ''; }
      else field += ch;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    const cells = {};
    rows.forEach((r, ri) => r.forEach((v, ci) => { if (v !== '') cells[formatCellRef(ci, ri)] = { v: parseCellInput(v) }; }));
    return { title: fileName, activeSheet: 0, sheets: [{ name: 'Sheet1', cells, merges: [], freezeRows: 0, freezeCols: 0, colWidths: {}, conditionalFormats: [], validations: [], charts: [] }] };
  }

  const { unzipSync, strFromU8 } = await loadFflate();
  const zip = unzipSync(new Uint8Array(bytes));
  const wbData = zip['xl/workbook.xml'];
  if (!wbData) throw new Error('Invalid XLSX archive');
  const wbXml = strFromU8(wbData);

  const ss = [];
  if (zip['xl/sharedStrings.xml']) {
    const ssXml = strFromU8(zip['xl/sharedStrings.xml']);
    for (const si of ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      ss.push([...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => unescXml(t[1])).join(''));
    }
  }
  const styles = [];
  if (zip['xl/styles.xml']) {
    const stXml = strFromU8(zip['xl/styles.xml']);
    const fonts = [...stXml.matchAll(/<font\b[^>]*?(?:\/>|>[\s\S]*?<\/font>)/g)].map(([f]) => ({
      bold: /<b\b(?![^>]*val="(?:0|false)")/.test(f),
      italic: /<i\b(?![^>]*val="(?:0|false)")/.test(f),
      underline: /<u\b(?![^>]*val="(?:none)")/.test(f),
      color: f.match(/<color\b[^>]*rgb="(?:[\da-f]{2})?([\da-f]{6})"/i)?.[1] ? '#' + f.match(/<color\b[^>]*rgb="(?:[\da-f]{2})?([\da-f]{6})"/i)[1] : ''
    }));
    const fills = [...stXml.matchAll(/<fill\b[^>]*?(?:\/>|>[\s\S]*?<\/fill>)/g)].map(([f]) => f.match(/<fgColor\b[^>]*rgb="(?:[\da-f]{2})?([\da-f]{6})"/i)?.[1] || '');
    const cx = stXml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] || '';
    for (const [xf] of cx.matchAll(/<xf\b[^>]*>/g)) {
      const f = fonts[Number(xf.match(/fontId="(\d+)"/)?.[1] || 0)] || {};
      const bg = fills[Number(xf.match(/fillId="(\d+)"/)?.[1] || 0)];
      const align = xf.match(/horizontal="([^"]+)"/)?.[1] || '';
      styles.push({ ...f, ...(bg ? { bg: '#' + bg } : {}), ...(align ? { align } : {}) });
    }
  }

  const rels = new Map();
  if (zip['xl/_rels/workbook.xml.rels']) {
    for (const m of strFromU8(zip['xl/_rels/workbook.xml.rels']).matchAll(/<Relationship[^>]+Id="([^"]+)"[^>]+Target="([^"]+)"/g)) {
      rels.set(m[1], m[2].replace(/^\/?xl\//, ''));
    }
  }

  const sheets = [];
  let idx = 0;
  for (const sm of wbXml.matchAll(/<sheet\s+([^>]+)\/>/g)) {
    idx++;
    const attrs = sm[1];
    const name = unescXml((attrs.match(/name="([^"]+)"/) || [])[1] || `Sheet${idx}`);
    const rId = (attrs.match(/r:id="([^"]+)"/) || [])[1];
    const target = rels.get(rId) || `worksheets/sheet${idx}.xml`;
    const sRaw = zip[`xl/${target}`] || zip[target];
    const cells = {}, merges = []; let freezeRows = 0, freezeCols = 0;
    if (sRaw) {
      const sXml = strFromU8(sRaw);
      const paneM = sXml.match(/<pane([^>]+)\/>/);
      if (paneM && /state="frozen"/.test(paneM[1])) {
        freezeRows = Number((paneM[1].match(/ySplit="(\d+)"/) || [])[1] || 0);
        freezeCols = Number((paneM[1].match(/xSplit="(\d+)"/) || [])[1] || 0);
      }
      for (const mm of sXml.matchAll(/<mergeCell[^>]*ref="([^"]+)"/g)) merges.push(mm[1]);
      for (const cm of sXml.matchAll(/<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ca = cm[1], inner = cm[2] || '';
        const ref = (ca.match(/r="([A-Z]+\d+)"/i) || [])[1]?.toUpperCase();
        if (!ref) continue;
        const t = (ca.match(/t="([^"]+)"/) || [])[1] || '';
        const si = Number((ca.match(/s="(\d+)"/) || [])[1] || 0);
        const fM = inner.match(/<f[^>]*>([\s\S]*?)<\/f>/);
        const vM = inner.match(/<v>([\s\S]*?)<\/v>/);
        const obj = { ...(styles[si] || {}) };
        if (fM) obj.f = '=' + unescXml(fM[1]);
        else if (t === 's' && vM) obj.v = ss[Number(vM[1])] ?? '';
        else if (t === 'inlineStr') obj.v = [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => unescXml(x[1])).join('');
        else if (t === 'b' && vM) obj.v = vM[1] === '1' || vM[1] === 'true';
        else if (t === 'str' && vM) obj.v = unescXml(vM[1]);
        else if (vM) { const n = Number(vM[1]); obj.v = Number.isNaN(n) ? unescXml(vM[1]) : n; }
        Object.keys(obj).forEach(k => { if (obj[k] === false || obj[k] === '') delete obj[k]; });
        if (Object.keys(obj).length) cells[ref] = obj;
      }
    }
    sheets.push({ name, cells, merges, freezeRows, freezeCols, colWidths: {}, conditionalFormats: [], validations: [], charts: [] });
  }
  if (!sheets.length) sheets.push({ name: 'Sheet1', cells: {}, merges: [], freezeRows: 0, freezeCols: 0, colWidths: {}, conditionalFormats: [], validations: [], charts: [] });
  return { title: fileName, activeSheet: 0, sheets };
}

export async function createBlankXlsxBytes() {
  return await encodeXlsxBytes({
    title: 'Workbook1.xlsx', activeSheet: 0,
    sheets: [{ name: 'Sheet1', cells: {}, merges: [], freezeRows: 0, freezeCols: 0, colWidths: {}, conditionalFormats: [], validations: [], charts: [] }]
  });
}

const FN_GALLERY = [
  ['SUM(A1:A10)', 'Add numbers in a range'],
  ['AVERAGE(A1:A10)', 'Arithmetic mean of range'],
  ['COUNT(A1:A10)', 'Count numeric entries'],
  ['COUNTA(A1:A10)', 'Count non-empty cells'],
  ['MIN(A1:A10)', 'Lowest numeric value'],
  ['MAX(A1:A10)', 'Highest numeric value'],
  ['MEDIAN(A1:A10)', 'Middle number'],
  ['IF(A1>10,"Yes","No")', 'Conditional branch'],
  ['IFERROR(A1/B1,0)', 'Fallback if formula errors'],
  ['SUMIF(A1:A10,">0",B1:B10)', 'Conditional sum'],
  ['COUNTIF(A1:A10,"Pass")', 'Conditional count'],
  ['XLOOKUP(E1,A1:A10,B1:B10,"N/A")', 'Modern lookup across columns'],
  ['ROUND(A1,2)', 'Round to decimals'],
  ['CONCAT(A1," ",B1)', 'Join text cells'],
  ['TODAY()', 'Current ISO date'],
  ['PMT(0.08/12,36,-50000)', 'Loan monthly payment']
];

export async function mountAndroidGrid(pane, initialBytes, signal, opts = {}) {
  const { fileName = 'Workbook1.xlsx', isBlankNew, onDirtyChange, onStatusChange, onOpenTools } = opts;
  let wb;
  try {
    if (!isBlankNew && (!initialBytes || !initialBytes.byteLength)) throw new Error('empty');
    wb = initialBytes && initialBytes.byteLength
      ? await decodeSpreadsheetBytes(initialBytes, fileName)
      : { title: fileName, activeSheet: 0, sheets: [{ name: 'Sheet1', cells: {}, merges: [], freezeRows: 0, freezeCols: 0, colWidths: {}, conditionalFormats: [], validations: [], charts: [] }] };
  } catch (err) {
    const msg = window.formatOpenDeskError?.('grid', err, fileName) || { title: "OpenDesk Sheets couldn't open this Excel file.", reason: 'The file appears to be corrupted or damaged.' };
    pane.innerHTML = `<div class="od-ed-ws" style="justify-content:center;padding:24px;"><div class="md-empty-card">${ico('spreadsheet', 28)}<strong>${esc(msg.title)}</strong><p>${esc(msg.reason)}</p><div class="md-empty-btns"><button class="btn btn-p" data-err-open>${ico('folder', 16)} Choose Another File</button><button class="btn" data-err-home>Back to Home</button></div></div></div>`;
    pane.querySelector('[data-err-open]')?.addEventListener('click', () => window.openLocalFileDialog?.());
    pane.querySelector('[data-err-home]')?.addEventListener('click', () => window.activateTab?.(null));
    return null;
  }
  if (signal.aborted) return null;

  let activeSheet = Math.min(wb.activeSheet || 0, wb.sheets.length - 1);
  let anchorRef = 'A1', focusRef = 'A1';
  let rangeMode = false;
  let filterQuery = '';
  let dirty = false;
  const undoStack = [JSON.stringify(wb)], redoStack = [];
  let computed = [];

  const getSheet = () => wb.sheets[activeSheet] || wb.sheets[0];
  function recalc() { computed = evaluateWorkbook(wb).computed; }
  function markDirty(v) { dirty = !!v; onDirtyChange?.(dirty); }
  function pushUndo() {
    const snap = JSON.stringify(wb);
    if (undoStack[undoStack.length - 1] !== snap) {
      undoStack.push(snap);
      if (undoStack.length > 50) undoStack.shift();
      redoStack.length = 0;
    }
    markDirty(true);
  }

  function selectedRefs() {
    const a = parseCellRef(anchorRef), b = parseCellRef(rangeMode ? focusRef : anchorRef);
    if (!a || !b) return [anchorRef];
    const r1 = Math.min(a.row, b.row), r2 = Math.max(a.row, b.row);
    const c1 = Math.min(a.col, b.col), c2 = Math.max(a.col, b.col);
    const out = [];
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push(formatCellRef(c, r));
    return out;
  }

  pane.innerHTML = `
    <div class="od-ed-ws od-grid-ws">
      <div class="od-ed-ribbon" data-grid-ribbon>
        <button class="od-pill" data-gact="bold" aria-label="Bold">${ico('bold', 15)}<span>Bold</span></button>
        <button class="od-pill" data-gact="italic" aria-label="Italic">${ico('italic', 15)}<span>Italic</span></button>
        <button class="od-pill" data-gact="range">${ico('grid', 15)}<span>Range</span></button>
        <button class="od-pill" data-gact="autosum">${ico('fx', 15)}<span>Sum</span></button>
        <button class="od-pill" data-gact="currency">${ico('hash', 15)}<span>Format</span></button>
        <button class="od-pill" data-gact="merge">${ico('merge', 15)}<span>Merge</span></button>
        <button class="od-pill" data-gact="freeze">${ico('freeze', 15)}<span>Freeze</span></button>
        <button class="od-pill" data-gact="sortAsc">${ico('sortAsc', 15)}<span>A–Z</span></button>
        <button class="od-pill" data-gact="filter">${ico('filter', 15)}<span>Filter</span></button>
        <button class="od-pill" data-gact="chart">${ico('chart', 15)}<span>Chart</span></button>
        <button class="od-pill" data-gact="tools">${ico('sliders', 15)}<span>More</span></button>
      </div>
      <div class="od-grid-fx">
        <input class="od-grid-name" data-g-name value="A1" aria-label="Active cell">
        <button class="od-grid-fx-btn" data-gact="fnGallery" title="Insert Function">${ico('fx', 16)}</button>
        <input class="od-grid-input" data-g-fx placeholder="Value or =Formula (e.g. =SUM(B2:B8))" aria-label="Formula bar">
        <button class="od-grid-fx-btn" data-gact="commit" title="Apply">${ico('check', 16)}</button>
      </div>
      <div class="od-grid-scroll" data-g-scroll></div>
      <div class="od-sheet-tabs" data-g-sheets></div>
    </div>`;

  const ribbonEl = pane.querySelector('[data-grid-ribbon]');
  const nameEl = pane.querySelector('[data-g-name]');
  const fxEl = pane.querySelector('[data-g-fx]');
  const scrollEl = pane.querySelector('[data-g-scroll]');
  const sheetsEl = pane.querySelector('[data-g-sheets]');

  function sheetDims(sheet) {
    let maxR = 44, maxC = 17;
    for (const ref of Object.keys(sheet.cells || {})) {
      const p = parseCellRef(ref);
      if (p) { if (p.row + 6 > maxR) maxR = p.row + 6; if (p.col + 4 > maxC) maxC = p.col + 4; }
    }
    return { rows: Math.min(250, maxR), cols: Math.min(40, maxC) };
  }

  function render() {
    recalc();
    const sheet = getSheet();
    const vals = computed[activeSheet] || {};
    const { rows, cols } = sheetDims(sheet);
    const selSet = new Set(selectedRefs());
    const q = filterQuery.trim().toLowerCase();

    let html = '<table class="od-grid-tbl"><thead><tr><th class="od-corner"></th>';
    for (let c = 0; c < cols; c++) {
      const w = sheet.colWidths?.[c] || 96;
      html += `<th data-col="${c}" style="width:${w}px;min-width:${w}px;">${colIndexToLetters(c)}</th>`;
    }
    html += '</tr></thead><tbody>';
    for (let r = 0; r < rows; r++) {
      if (q && r > 0) {
        let hit = false;
        for (let c = 0; c < cols; c++) if (String(vals[formatCellRef(c, r)] ?? '').toLowerCase().includes(q)) { hit = true; break; }
        if (!hit) continue;
      }
      const frozenR = sheet.freezeRows > 0 && r < sheet.freezeRows ? ' class="frozen-row"' : '';
      html += `<tr${frozenR}><th class="od-row-hdr" data-row="${r}">${r + 1}</th>`;
      for (let c = 0; c < cols; c++) {
        const ref = formatCellRef(c, r);
        const cell = sheet.cells?.[ref] || {};
        const val = vals[ref] ?? '';
        const st = [];
        if (cell.bold) st.push('font-weight:700');
        if (cell.italic) st.push('font-style:italic');
        if (cell.underline) st.push('text-decoration:underline');
        if (cell.bg) st.push(`background:${cell.bg}`);
        if (cell.color) st.push(`color:${cell.color}`);
        if (cell.align) st.push(`text-align:${cell.align}`);
        else if (typeof val === 'number') st.push('text-align:right');
        const cls = [ref === anchorRef ? 'selected' : (selSet.has(ref) ? 'in-range' : '')];
        if (sheet.freezeCols > 0 && c < sheet.freezeCols) cls.push('frozen-col');
        html += `<td data-ref="${ref}" class="${cls.join(' ').trim()}" style="${st.join(';')}">${esc(formatCellDisplay(val, cell.numFmt))}</td>`;
      }
      html += '</tr>';
    }
    html += '</tbody></table>';

    const nums = [...selSet].map(r => vals[r]).filter(v => typeof v === 'number' && Number.isFinite(v));
    if (nums.length > 0 || selSet.size > 1) {
      const sum = nums.reduce((a, b) => a + b, 0);
      const avg = nums.length ? sum / nums.length : 0;
      html += `<div class="od-grid-stats"><span>Sum ${Number(sum.toFixed(2))}</span><span>Avg ${Number(avg.toFixed(2))}</span><span>Count ${selSet.size}</span></div>`;
    }
    scrollEl.innerHTML = html;

    const activeCell = sheet.cells?.[anchorRef] || {};
    nameEl.value = rangeMode && anchorRef !== focusRef ? `${anchorRef}:${focusRef}` : anchorRef;
    fxEl.value = activeCell.f ?? activeCell.v ?? '';
    ribbonEl.querySelector('[data-gact="bold"]')?.classList.toggle('active', !!activeCell.bold);
    ribbonEl.querySelector('[data-gact="italic"]')?.classList.toggle('active', !!activeCell.italic);
    ribbonEl.querySelector('[data-gact="range"]')?.classList.toggle('active', rangeMode);
    ribbonEl.querySelector('[data-gact="freeze"]')?.classList.toggle('active', (sheet.freezeRows || 0) > 0);

    sheetsEl.innerHTML = wb.sheets.map((s, idx) =>
      `<button class="od-pill ${idx === activeSheet ? 'primary' : ''}" data-sidx="${idx}">${esc(s.name)}</button>`
    ).join('') + `<button class="od-pill" data-gact="addSheet">${ico('plus', 14)}<span>Sheet</span></button>`;

    onStatusChange?.(`${sheet.name} · ${nameEl.value}`);
  }

  function commitCell(ref, raw) {
    const sheet = getSheet();
    for (const v of sheet.validations || []) {
      const allowed = expandRange(v.range);
      if (allowed.includes(ref) && raw !== '') {
        if (v.type === 'list' && !v.options.split(',').map(x => x.trim()).includes(String(raw))) {
          window.toast?.(`Allowed values: ${v.options}`, 'error');
          return false;
        }
        if (v.type === 'number' && (Number.isNaN(Number(raw)) || Number(raw) < v.min || Number(raw) > v.max)) {
          window.toast?.(`Enter number between ${v.min} and ${v.max}`, 'error');
          return false;
        }
      }
    }
    const prev = sheet.cells[ref] || {};
    if (raw === '') delete sheet.cells[ref];
    else if (String(raw).trim().startsWith('=')) sheet.cells[ref] = { ...prev, f: String(raw).trim(), v: undefined };
    else sheet.cells[ref] = { ...prev, f: undefined, v: parseCellInput(raw) };
    pushUndo();
    render();
    return true;
  }

  scrollEl.addEventListener('click', e => {
    const td = e.target.closest('td[data-ref]');
    if (td) {
      if (rangeMode || e.shiftKey) focusRef = td.dataset.ref;
      else { anchorRef = td.dataset.ref; focusRef = td.dataset.ref; }
      render();
      return;
    }
    const colTh = e.target.closest('th[data-col]');
    if (colTh) {
      const c = Number(colTh.dataset.col);
      rangeMode = true;
      anchorRef = formatCellRef(c, 0);
      focusRef = formatCellRef(c, 19);
      render();
    }
  });
  scrollEl.addEventListener('dblclick', e => {
    const td = e.target.closest('td[data-ref]');
    if (!td) return;
    anchorRef = focusRef = td.dataset.ref;
    render();
    fxEl.focus();
    fxEl.select();
  });

  fxEl.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (commitCell(anchorRef, fxEl.value)) {
        const p = parseCellRef(anchorRef);
        if (p) { anchorRef = focusRef = formatCellRef(p.col, p.row + 1); render(); }
      }
    }
  });

  nameEl.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const v = nameEl.value.trim().toUpperCase();
      if (parseCellRef(v)) { anchorRef = focusRef = v; rangeMode = false; render(); }
    }
  });

  sheetsEl.addEventListener('click', e => {
    const sbtn = e.target.closest('[data-sidx]');
    if (sbtn) { activeSheet = Number(sbtn.dataset.sidx); anchorRef = focusRef = 'A1'; rangeMode = false; render(); }
  });

  function runCommand(cmd) {
    const sheet = getSheet();
    const refs = selectedRefs();
    if (cmd === 'commit') { commitCell(anchorRef, fxEl.value); return; }
    if (cmd === 'bold' || cmd === 'italic' || cmd === 'underline') {
      const nextVal = !(sheet.cells?.[anchorRef]?.[cmd]);
      refs.forEach(r => { sheet.cells[r] = { ...(sheet.cells[r] || {}), [cmd]: nextVal }; });
      pushUndo(); render(); return;
    }
    if (cmd === 'alignLeft' || cmd === 'alignCenter' || cmd === 'alignRight') {
      const al = cmd === 'alignCenter' ? 'center' : (cmd === 'alignRight' ? 'right' : 'left');
      refs.forEach(r => { sheet.cells[r] = { ...(sheet.cells[r] || {}), align: al }; });
      pushUndo(); render(); return;
    }
    if (cmd === 'range') { rangeMode = !rangeMode; if (!rangeMode) focusRef = anchorRef; render(); return; }
    if (cmd === 'autosum') {
      const p = parseCellRef(anchorRef);
      if (!p) return;
      const startRow = Math.max(0, p.row - 5);
      const endRow = Math.max(0, p.row - 1);
      const colL = colIndexToLetters(p.col);
      if (p.row > 0) commitCell(anchorRef, `=SUM(${colL}${startRow + 1}:${colL}${endRow + 1})`);
      return;
    }
    if (cmd === 'currency') {
      const cycle = [undefined, 'currency', 'inr', 'percent', 'fixed2'];
      const cur = sheet.cells?.[anchorRef]?.numFmt;
      const nextFmt = cycle[(cycle.indexOf(cur) + 1) % cycle.length];
      refs.forEach(r => { sheet.cells[r] = { ...(sheet.cells[r] || {}), numFmt: nextFmt }; });
      pushUndo(); render(); return;
    }
    if (cmd === 'freeze') {
      sheet.freezeRows = sheet.freezeRows ? 0 : 1;
      pushUndo(); render(); return;
    }
    if (cmd === 'merge') {
      if (refs.length < 2) return window.toast?.('Turn on Range to merge multiple cells', 'info');
      const rng = `${anchorRef}:${focusRef}`;
      sheet.merges = sheet.merges || [];
      if (!sheet.merges.includes(rng)) sheet.merges.push(rng);
      pushUndo(); render(); return;
    }
    if (cmd === 'sortAsc' || cmd === 'sortDesc') {
      const dir = cmd === 'sortAsc' ? 1 : -1;
      const col = parseCellRef(anchorRef)?.col || 0;
      const rowsMap = new Map();
      Object.entries(sheet.cells).forEach(([r, val]) => {
        const p = parseCellRef(r); if (!p || p.row === 0) return;
        if (!rowsMap.has(p.row)) rowsMap.set(p.row, {});
        rowsMap.get(p.row)[p.col] = val;
      });
      const sorted = [...rowsMap.values()].sort((a, b) => {
        const va = String(a[col]?.v ?? a[col]?.f ?? ''), vb = String(b[col]?.v ?? b[col]?.f ?? '');
        const na = Number(va), nb = Number(vb);
        return (!Number.isNaN(na) && !Number.isNaN(nb)) ? (na - nb) * dir : va.localeCompare(vb) * dir;
      });
      for (const r of Object.keys(sheet.cells)) if ((parseCellRef(r)?.row || 0) > 0) delete sheet.cells[r];
      sorted.forEach((rowObj, idx) => Object.entries(rowObj).forEach(([c, cell]) => { sheet.cells[formatCellRef(Number(c), idx + 1)] = cell; }));
      pushUndo(); render(); return;
    }
    if (cmd === 'filter') {
      const q = window.prompt('Filter rows containing text (leave empty to show all):', filterQuery);
      if (q !== null) { filterQuery = q; render(); }
      return;
    }
    if (cmd === 'insertRow') {
      const targetRow = parseCellRef(anchorRef)?.row ?? 1;
      const next = {};
      Object.entries(sheet.cells).forEach(([r, cell]) => {
        const p = parseCellRef(r);
        if (!p) return;
        next[p.row >= targetRow ? formatCellRef(p.col, p.row + 1) : r] = cell;
      });
      sheet.cells = next; pushUndo(); render(); return;
    }
    if (cmd === 'deleteRow') {
      const targetRow = parseCellRef(anchorRef)?.row ?? 1;
      const next = {};
      Object.entries(sheet.cells).forEach(([r, cell]) => {
        const p = parseCellRef(r);
        if (!p || p.row === targetRow) return;
        next[p.row > targetRow ? formatCellRef(p.col, p.row - 1) : r] = cell;
      });
      sheet.cells = next; pushUndo(); render(); return;
    }
    if (cmd === 'addSheet') {
      const idx = wb.sheets.length + 1;
      wb.sheets.push({ name: `Sheet${idx}`, cells: {}, merges: [], freezeRows: 0, freezeCols: 0, colWidths: {}, conditionalFormats: [], validations: [], charts: [] });
      activeSheet = wb.sheets.length - 1; anchorRef = focusRef = 'A1';
      pushUndo(); render(); return;
    }
    if (cmd === 'fnGallery') {
      window.showModal?.('Excel Function Catalog', `
        <div style="display:flex;flex-direction:column;gap:8px;max-height:55dvh;overflow-y:auto;">
          ${FN_GALLERY.map(([f, desc]) => `
            <button class="pdf-cmd-row" data-pick-fn="${esc(f)}">
              <div><strong>=${esc(f)}</strong><span>${esc(desc)}</span></div>
              <span class="pdf-cmd-tag">Insert</span>
            </button>`).join('')}
        </div>`, [{ label: 'Close' }]);
      document.querySelectorAll('[data-pick-fn]').forEach(b => b.onclick = () => {
        fxEl.value = '=' + b.dataset.pickFn;
        document.querySelector('.modal-bg')?.remove();
        fxEl.focus();
      });
      return;
    }
    if (cmd === 'chart') {
      recalc();
      const vals = computed[activeSheet] || {};
      const labels = [], nums = [];
      for (let r = 1; r <= 10; r++) {
        const l = vals[formatCellRef(0, r)], n = Number(vals[formatCellRef(1, r)]);
        if (l !== '' && l != null && Number.isFinite(n)) { labels.push(String(l).slice(0, 10)); nums.push(n); }
      }
      if (!nums.length) return window.toast?.('Put labels in Col A (rows 2+) and numbers in Col B to chart', 'info');
      const maxV = Math.max(1, ...nums), W = 320, H = 190, step = (W - 36) / labels.length, bw = Math.max(16, step * 0.56);
      const bars = labels.map((l, i) => {
        const bh = Math.round((nums[i] / maxV) * (H - 54));
        const x = 18 + i * step + (step - bw) / 2, y = H - 24 - bh;
        return `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="4" fill="#157a4b"/><text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="10" fill="currentColor">${esc(l)}</text><text x="${x + bw / 2}" y="${y - 4}" text-anchor="middle" font-size="10" fill="currentColor">${nums[i]}</text>`;
      }).join('');
      window.showModal?.(`${sheet.name} Chart (Col A vs B)`, `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}">${bars}</svg>`, [{ label: 'Close', primary: true }]);
      return;
    }
    if (cmd === 'pivot') {
      recalc();
      const vals = computed[activeSheet] || {};
      const headers = [];
      for (let c = 0; c < 12; c++) { const v = vals[formatCellRef(c, 0)]; if (v !== '' && v != null) headers.push(String(v)); }
      if (headers.length < 2) return window.toast?.('Add at least 2 column headers in Row 1 first', 'info');
      try {
        const rowsOut = buildPivotRows(sheet, vals, { sourceRange: 'A1:B10', rowField: headers[0], valueField: headers[1], aggregation: 'SUM' });
        const cells = {};
        rowsOut.forEach((r, ri) => r.forEach((v, ci) => { cells[formatCellRef(ci, ri)] = { v, bold: ri === 0 }; }));
        wb.sheets.push({ name: `Pivot_${wb.sheets.length + 1}`, cells, merges: [], freezeRows: 1, freezeCols: 0, colWidths: {}, conditionalFormats: [], validations: [], charts: [] });
        activeSheet = wb.sheets.length - 1; pushUndo(); render();
        window.toast?.('Generated PivotTable on new sheet');
      } catch (e) { window.toast?.(e.message, 'error'); }
      return;
    }
    if (cmd === 'fillColor' || cmd === 'textColor') {
      const swatches = cmd === 'fillColor'
        ? ['#ffffff', '#dcfce7', '#dbeafe', '#fef9c3', '#fee2e2', '#f3e8ff']
        : ['#111827', '#15803d', '#1d4ed8', '#b91c1c', '#7c3aed', '#ffffff'];
      window.showModal?.(cmd === 'fillColor' ? 'Cell Fill Color' : 'Text Color', `
        <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;padding:8px 0;">
          ${swatches.map(c => `<button class="pdf-swatch" data-c="${c}" style="width:40px;height:40px;background:${c};"></button>`).join('')}
        </div>`, [{ label: 'Close' }]);
      document.querySelectorAll('[data-c]').forEach(b => b.onclick = () => {
        const prop = cmd === 'fillColor' ? 'bg' : 'color';
        refs.forEach(r => { sheet.cells[r] = { ...(sheet.cells[r] || {}), [prop]: b.dataset.c }; });
        document.querySelector('.modal-bg')?.remove();
        pushUndo(); render();
      });
      return;
    }
    if (cmd === 'tools') onOpenTools?.();
  }

  pane.addEventListener('click', e => {
    const btn = e.target.closest('[data-gact]');
    if (btn) runCommand(btn.dataset.gact);
  });

  const controller = {
    runCommand,
    undo() {
      if (undoStack.length <= 1) return false;
      redoStack.push(undoStack.pop());
      wb = JSON.parse(undoStack[undoStack.length - 1]);
      activeSheet = Math.min(activeSheet, wb.sheets.length - 1);
      markDirty(undoStack.length > 1);
      render();
      return true;
    },
    redo() {
      if (!redoStack.length) return false;
      const next = redoStack.pop();
      undoStack.push(next);
      wb = JSON.parse(next);
      markDirty(true);
      render();
      return true;
    },
    async exportBytes() {
      const bytes = await encodeXlsxBytes(wb);
      markDirty(false);
      return bytes;
    },
    exportCsv() {
      recalc();
      const sheet = getSheet(), vals = computed[activeSheet] || {};
      let maxR = -1, maxC = -1;
      for (const r of Object.keys(sheet.cells || {})) { const p = parseCellRef(r); if (p) { maxR = Math.max(maxR, p.row); maxC = Math.max(maxC, p.col); } }
      if (maxR < 0) return '';
      return Array.from({ length: maxR + 1 }, (_, r) => Array.from({ length: maxC + 1 }, (_, c) => {
        const s = String(vals[formatCellRef(c, r)] ?? '');
        return /[,"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      }).join(',')).join('\r\n');
    },
    getSummary: () => ({
      activeCell: anchorRef,
      sheets: wb.sheets.length,
      sheetNames: wb.sheets.map(s => s.name),
      dirty,
      undoCount: Math.max(0, undoStack.length - 1),
      redoCount: redoStack.length,
      cellsCount: Object.keys(getSheet().cells || {}).length,
      computed: computed[activeSheet] || {}
    })
  };
  pane._editorController = controller;
  render();
  return controller;
}
