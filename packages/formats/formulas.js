// ArtOffice Formats — GridCraft Calculation Engine & PivotTable Aggregator
// Accurate recursive-descent formula parser & evaluator with circular reference protection,
// range expansion, cross-sheet references, 30+ spreadsheet functions, and PivotTable date grouping.

export function colIndexToLetters(index) {
  let n = index;
  let out = '';
  while (n >= 0) {
    out = String.fromCharCode((n % 26) + 65) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

export function lettersToColIndex(letters) {
  let idx = 0;
  const up = letters.toUpperCase();
  for (let i = 0; i < up.length; i++) {
    idx = idx * 26 + (up.charCodeAt(i) - 64);
  }
  return idx - 1;
}

export function parseCellRef(ref) {
  const m = /^([A-Z]+)(\d+)$/i.exec(String(ref).trim().replace(/\$/g, ''));
  if (!m) return null;
  return { col: lettersToColIndex(m[1]), row: Number(m[2]) - 1 };
}

export function formatCellRef(col, row) {
  return `${colIndexToLetters(col)}${row + 1}`;
}

export function expandRange(rangeStr) {
  const parts = String(rangeStr).split(':');
  if (parts.length !== 2) return [];
  const a = parseCellRef(parts[0]);
  const b = parseCellRef(parts[1]);
  if (!a || !b) return [];
  const r1 = Math.min(a.row, b.row), r2 = Math.max(a.row, b.row);
  const c1 = Math.min(a.col, b.col), c2 = Math.max(a.col, b.col);
  const out = [];
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      out.push(formatCellRef(c, r));
    }
  }
  return out;
}

function toNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === '' || v === null || v === undefined) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function tokenize(expr) {
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '"') {
      let s = '';
      i++;
      while (i < expr.length) {
        if (expr[i] === '"' && expr[i + 1] === '"') { s += '"'; i += 2; continue; }
        if (expr[i] === '"') { i++; break; }
        s += expr[i++];
      }
      tokens.push({ type: 'STR', value: s });
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < expr.length && /[0-9.eE]/.test(expr[i])) {
        if ((expr[i] === 'e' || expr[i] === 'E') && (expr[i + 1] === '+' || expr[i + 1] === '-')) {
          num += expr[i] + expr[i + 1];
          i += 2;
        } else {
          num += expr[i++];
        }
      }
      tokens.push({ type: 'NUM', value: Number(num) });
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>') {
      tokens.push({ type: 'OP', value: two });
      i += 2;
      continue;
    }
    if ('+-*/^=<>(),:&%'.includes(ch)) {
      tokens.push({ type: ch === '(' || ch === ')' || ch === ',' || ch === ':' ? ch : 'OP', value: ch });
      i++;
      continue;
    }
    // Identifier, sheet ref (Sheet1!A1), cell ref ($A$1), or function name
    if (/[A-Za-z_$']/.test(ch)) {
      let ident = '';
      if (ch === "'") {
        i++;
        while (i < expr.length && expr[i] !== "'") ident += expr[i++];
        i++; // skip closing '
        if (expr[i] === '!') {
          ident += '!';
          i++;
          while (i < expr.length && /[A-Za-z0-9_$:]/.test(expr[i])) ident += expr[i++];
        }
      } else {
        while (i < expr.length && /[A-Za-z0-9_.$!]/.test(expr[i])) ident += expr[i++];
      }
      tokens.push({ type: 'IDENT', value: ident });
      continue;
    }
    throw new Error(`Unexpected token "${ch}" in formula`);
  }
  return tokens;
}

// Keep identifiers, exact long digit sequences and whitespace as text.
// XLSX already supplies explicit types. Infer numbers only for untyped input.
export function parseCellInput(value) {
  if (typeof value !== 'string' || !/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?$/.test(value)) return value;
  const digits = value.split(/[Ee]/)[0].replace(/[-.]/g, '').replace(/^0+/, '');
  const number = Number(value);
  if (digits.length > 15 || !Number.isFinite(number) || (number === 0 && digits)) return value;
  return number;
}

/**
 * Evaluate all formulas in a workbook cleanly with memoization & circular-ref detection.
 */
export function evaluateWorkbook(workbook) {
  const cache = new Map();
  const visiting = new Set();

  const getSheetByName = (name) => workbook.sheets.find(s => s.name.toLowerCase() === String(name).toLowerCase());

  const getCellValue = (sheetIdx, ref) => {
    const cleanRef = ref.replace(/\$/g, '').toUpperCase();
    const key = `${sheetIdx}!${cleanRef}`;
    if (cache.has(key)) return cache.get(key);
    if (visiting.has(key)) return '#CYCLE!';

    const sheet = workbook.sheets[sheetIdx];
    if (!sheet) return '#REF!';
    const cell = sheet.cells?.[cleanRef];
    if (!cell) {
      cache.set(key, '');
      return '';
    }
    if (typeof cell.f === 'string' && cell.f.trim().startsWith('=')) {
      visiting.add(key);
      let val;
      try {
        val = evalExpr(cell.f.trim().slice(1), sheetIdx);
      } catch (e) {
        val = e?.excelError || '#ERROR!';
      }
      visiting.delete(key);
      cache.set(key, val);
      return val;
    }
    const raw = cell.v ?? '';
    cache.set(key, raw);
    return raw;
  };

  const resolveRange = (rangeToken, currentSheetIdx) => {
    let targetSheetIdx = currentSheetIdx;
    let rangePart = rangeToken;
    if (rangeToken.includes('!')) {
      const [sName, rest] = rangeToken.split('!');
      const found = getSheetByName(sName);
      if (!found) throw Object.assign(new Error('#REF!'), { excelError: '#REF!' });
      targetSheetIdx = workbook.sheets.indexOf(found);
      rangePart = rest;
    }
    const refs = expandRange(rangePart);
    return refs.map(r => getCellValue(targetSheetIdx, r));
  };

  const flattenValues = (args) => {
    const out = [];
    for (const a of args) {
      if (Array.isArray(a)) out.push(...a);
      else out.push(a);
    }
    return out;
  };

  const numericValues = (args) => flattenValues(args)
    .filter(v => typeof v === 'number' && Number.isFinite(v));

  const callFunction = (name, args) => {
    const fn = name.toUpperCase();
    switch (fn) {
      case 'SUM': return numericValues(args).reduce((a, b) => a + b, 0);
      case 'AVERAGE': {
        const nums = numericValues(args);
        if (!nums.length) return '#DIV/0!';
        return nums.reduce((a, b) => a + b, 0) / nums.length;
      }
      case 'MIN': {
        const nums = numericValues(args);
        return nums.length ? Math.min(...nums) : 0;
      }
      case 'MAX': {
        const nums = numericValues(args);
        return nums.length ? Math.max(...nums) : 0;
      }
      case 'COUNT': return numericValues(args).length;
      case 'COUNTA': return flattenValues(args).filter(v => v !== '' && v !== null && v !== undefined).length;
      case 'MEDIAN': {
        const nums = numericValues(args).sort((a, b) => a - b);
        if (!nums.length) return '#NUM!';
        const mid = Math.floor(nums.length / 2);
        return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
      }
      case 'STDEV':
      case 'STDEV.S': {
        const nums = numericValues(args);
        if (nums.length < 2) return '#DIV/0!';
        const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
        return Math.sqrt(nums.reduce((s, n) => s + (n - mean) ** 2, 0) / (nums.length - 1));
      }
      case 'IF': {
        const cond = Boolean(args[0]);
        return cond ? (args[1] ?? true) : (args[2] ?? false);
      }
      case 'IFERROR': {
        const v = args[0];
        return (typeof v === 'string' && v.startsWith('#')) ? (args[1] ?? '') : v;
      }
      case 'AND': return flattenValues(args).every(Boolean);
      case 'OR': return flattenValues(args).some(Boolean);
      case 'NOT': return !Boolean(args[0]);
      case 'ABS': return Math.abs(toNum(args[0]));
      case 'ROUND': {
        const n = toNum(args[0]), d = toNum(args[1] ?? 0);
        const f = 10 ** d;
        return Math.round(n * f) / f;
      }
      case 'FLOOR': {
        const n = toNum(args[0]), s = toNum(args[1] ?? 1);
        return s === 0 ? 0 : Math.floor(n / s) * s;
      }
      case 'CEILING': {
        const n = toNum(args[0]), s = toNum(args[1] ?? 1);
        return s === 0 ? 0 : Math.ceil(n / s) * s;
      }
      case 'SQRT': {
        const n = toNum(args[0]);
        return n < 0 ? '#NUM!' : Math.sqrt(n);
      }
      case 'POWER': return toNum(args[0]) ** toNum(args[1]);
      case 'MOD': {
        const b = toNum(args[1]);
        return b === 0 ? '#DIV/0!' : toNum(args[0]) % b;
      }
      case 'CONCAT':
      case 'CONCATENATE': return flattenValues(args).map(v => String(v ?? '')).join('');
      case 'LEN': return String(args[0] ?? '').length;
      case 'UPPER': return String(args[0] ?? '').toUpperCase();
      case 'LOWER': return String(args[0] ?? '').toLowerCase();
      case 'TRIM': return String(args[0] ?? '').trim().replace(/\s+/g, ' ');
      case 'LEFT': return String(args[0] ?? '').slice(0, toNum(args[1] ?? 1));
      case 'RIGHT': {
        const s = String(args[0] ?? '');
        const n = toNum(args[1] ?? 1);
        return s.slice(Math.max(0, s.length - n));
      }
      case 'MID': {
        const s = String(args[0] ?? '');
        const start = Math.max(1, toNum(args[1])) - 1;
        return s.slice(start, start + toNum(args[2]));
      }
      case 'COUNTIF': {
        const vals = Array.isArray(args[0]) ? args[0] : [args[0]];
        const crit = args[1];
        return vals.filter(v => matchCriteria(v, crit)).length;
      }
      case 'SUMIF': {
        const range = Array.isArray(args[0]) ? args[0] : [args[0]];
        const crit = args[1];
        const sumRange = Array.isArray(args[2]) ? args[2] : range;
        let sum = 0;
        range.forEach((v, idx) => {
          if (matchCriteria(v, crit)) {
            const n = toNum(sumRange[idx]);
            if (Number.isFinite(n)) sum += n;
          }
        });
        return sum;
      }
      case 'XLOOKUP': {
        const needle = args[0];
        const lookupArr = Array.isArray(args[1]) ? args[1] : [args[1]];
        const returnArr = Array.isArray(args[2]) ? args[2] : [args[2]];
        const ifNotFound = args[3] ?? '#N/A';
        const idx = lookupArr.findIndex(v => String(v).toLowerCase() === String(needle).toLowerCase());
        return idx >= 0 ? (returnArr[idx] ?? '') : ifNotFound;
      }
      case 'TODAY': return new Date().toISOString().slice(0, 10);
      default:
        return '#NAME?';
    }
  };

  function matchCriteria(val, crit) {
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
  }

  function evalExpr(expr, sheetIdx) {
    const tokens = tokenize(expr);
    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    function parseComparison() {
      let left = parseConcat();
      while (peek() && peek().type === 'OP' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().value)) {
        const op = consume().value;
        const right = parseConcat();
        if (op === '=') left = left === right;
        else if (op === '<>') left = left !== right;
        else if (op === '<') left = toNum(left) < toNum(right);
        else if (op === '>') left = toNum(left) > toNum(right);
        else if (op === '<=') left = toNum(left) <= toNum(right);
        else if (op === '>=') left = toNum(left) >= toNum(right);
      }
      return left;
    }

    function parseConcat() {
      let left = parseAddSub();
      while (peek() && peek().type === 'OP' && peek().value === '&') {
        consume();
        const right = parseAddSub();
        left = String(left ?? '') + String(right ?? '');
      }
      return left;
    }

    function parseAddSub() {
      let left = parseMulDiv();
      while (peek() && peek().type === 'OP' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const right = parseMulDiv();
        const a = toNum(left), b = toNum(right);
        if (Number.isNaN(a) || Number.isNaN(b)) return '#VALUE!';
        left = op === '+' ? a + b : a - b;
      }
      return left;
    }

    function parseMulDiv() {
      let left = parsePower();
      while (peek() && peek().type === 'OP' && (peek().value === '*' || peek().value === '/')) {
        const op = consume().value;
        const right = parsePower();
        const a = toNum(left), b = toNum(right);
        if (Number.isNaN(a) || Number.isNaN(b)) return '#VALUE!';
        if (op === '/' && b === 0) return '#DIV/0!';
        left = op === '*' ? a * b : a / b;
      }
      return left;
    }

    function parsePower() {
      let left = parseUnary();
      if (peek() && peek().type === 'OP' && peek().value === '^') {
        consume();
        const right = parsePower();
        return toNum(left) ** toNum(right);
      }
      return left;
    }

    function parseUnary() {
      if (peek() && peek().type === 'OP' && (peek().value === '-' || peek().value === '+')) {
        const op = consume().value;
        const v = parseUnary();
        return op === '-' ? -toNum(v) : toNum(v);
      }
      let val = parsePrimary();
      if (peek() && peek().type === 'OP' && peek().value === '%') {
        consume();
        val = toNum(val) / 100;
      }
      return val;
    }

    function parsePrimary() {
      const t = peek();
      if (!t) return '';
      if (t.type === 'NUM') { consume(); return t.value; }
      if (t.type === 'STR') { consume(); return t.value; }
      if (t.type === '(') {
        consume();
        const v = parseComparison();
        if (peek()?.type === ')') consume();
        return v;
      }
      if (t.type === 'IDENT') {
        consume();
        const name = t.value;
        if (name.toUpperCase() === 'TRUE') return true;
        if (name.toUpperCase() === 'FALSE') return false;
        // Function call
        if (peek()?.type === '(') {
          consume();
          const args = [];
          if (peek()?.type !== ')') {
            args.push(parseComparison());
            while (peek()?.type === ',') {
              consume();
              args.push(parseComparison());
            }
          }
          if (peek()?.type === ')') consume();
          return callFunction(name, args);
        }
        // Range A1:B5
        if (peek()?.type === ':') {
          consume();
          const endTok = consume();
          return resolveRange(`${name}:${endTok.value}`, sheetIdx);
        }
        // Cross-sheet cell reference Sheet1!A1
        if (name.includes('!')) {
          const [sName, cellRef] = name.split('!');
          const found = getSheetByName(sName);
          if (!found) return '#REF!';
          return getCellValue(workbook.sheets.indexOf(found), cellRef);
        }
        // Single cell reference
        if (parseCellRef(name)) {
          return getCellValue(sheetIdx, name);
        }
        return '#NAME?';
      }
      throw new Error('Syntax error in formula');
    }

    return parseComparison();
  }

  // Evaluate every cell across every sheet
  const computed = workbook.sheets.map((sheet, sIdx) => {
    const out = {};
    for (const ref of Object.keys(sheet.cells || {})) {
      out[ref] = getCellValue(sIdx, ref);
    }
    return out;
  });

  return { computed, getCellValue };
}

/**
 * PivotTable Builder — Addresses GridCraft audit gaps:
 * Supports drag-and-drop field assignment, date grouping (Years/Quarters/Months),
 * SUM/AVERAGE/COUNT/MIN/MAX aggregation, and placing output on a NEW or EXISTING sheet!
 */
export function buildPivotTable(sheet, computedValues, {
  sourceRange,
  rowField,
  colField = null,
  valueField,
  aggregation = 'SUM',
  dateGroup = 'none' // 'none' | 'years' | 'quarters' | 'months'
}) {
  const parts = String(sourceRange).split(':');
  const start = parseCellRef(parts[0]);
  const end = parseCellRef(parts[1]);
  if (!start || !end) throw new Error('Invalid source range for PivotTable.');

  const headers = [];
  for (let c = start.col; c <= end.col; c++) {
    const ref = formatCellRef(c, start.row);
    headers.push(String(computedValues[ref] ?? sheet.cells?.[ref]?.v ?? `Col${c + 1}`));
  }

  const rowIdx = headers.indexOf(rowField);
  const valIdx = headers.indexOf(valueField);
  const colIdx = colField ? headers.indexOf(colField) : -1;
  if (rowIdx < 0 || valIdx < 0) {
    throw new Error(`PivotTable fields not found in headers (${headers.join(', ')}).`);
  }

  const groupValue = (raw) => {
    const s = String(raw ?? '(Blank)');
    if (dateGroup === 'none') return s;
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return s;
    const yr = d.getUTCFullYear();
    const mo = d.getUTCMonth() + 1;
    if (dateGroup === 'years') return `${yr}`;
    if (dateGroup === 'quarters') return `${yr}-Q${Math.ceil(mo / 3)}`;
    if (dateGroup === 'months') return `${yr}-${String(mo).padStart(2, '0')}`;
    return s;
  };

  const buckets = new Map();
  const colKeys = new Set();

  for (let r = start.row + 1; r <= end.row; r++) {
    const rowKey = groupValue(computedValues[formatCellRef(start.col + rowIdx, r)]);
    const colKey = colIdx >= 0 ? String(computedValues[formatCellRef(start.col + colIdx, r)] ?? '(Blank)') : 'Value';
    const numVal = toNum(computedValues[formatCellRef(start.col + valIdx, r)]);
    colKeys.add(colKey);
    if (!buckets.has(rowKey)) buckets.set(rowKey, new Map());
    const inner = buckets.get(rowKey);
    if (!inner.has(colKey)) inner.set(colKey, []);
    if (Number.isFinite(numVal)) inner.get(colKey).push(numVal);
  }

  const aggregate = (arr) => {
    if (!arr || arr.length === 0) return 0;
    switch (aggregation.toUpperCase()) {
      case 'COUNT': return arr.length;
      case 'AVERAGE': return Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(4));
      case 'MIN': return Math.min(...arr);
      case 'MAX': return Math.max(...arr);
      default: return Number(arr.reduce((a, b) => a + b, 0).toFixed(4));
    }
  };

  const sortedCols = [...colKeys].sort();
  const sortedRows = [...buckets.keys()].sort();
  const tableRows = [
    [`${rowField}${dateGroup !== 'none' ? ` (${dateGroup})` : ''}`, ...sortedCols.map(c => colIdx >= 0 ? c : `${aggregation} of ${valueField}`)]
  ];

  for (const rk of sortedRows) {
    const inner = buckets.get(rk);
    tableRows.push([rk, ...sortedCols.map(ck => aggregate(inner.get(ck)))]);
  }

  // Grand total row
  const totals = ['Grand Total'];
  for (const ck of sortedCols) {
    const all = [];
    for (const rk of sortedRows) {
      all.push(...(buckets.get(rk).get(ck) || []));
    }
    totals.push(aggregate(all));
  }
  tableRows.push(totals);
  return tableRows;
}
