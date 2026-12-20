// Pure-browser OOXML (DOCX / XLSX / PPTX) + CSV + PDF Export codecs for OpenDesk Mobile
(function (global) {
  const { readZip, writeZip, decodeText, escXml } = global.ODMobile;
  const parser = new DOMParser();

  function parseXml(u8) {
    return parser.parseFromString(decodeText(u8), 'application/xml');
  }
  function byLocal(root, localName) {
    return Array.from(root.getElementsByTagName('*')).filter((el) => el.localName === localName);
  }
  function firstLocal(root, localName) {
    return byLocal(root, localName)[0] || null;
  }
  function escHtml(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ===================== DOCX =====================
  function parseDocxBytes(bytes, fileName = 'Document.docx') {
    const ext = fileName.toLowerCase().split('.').pop();
    if (ext === 'txt' || ext === 'md' || ext === 'html' || ext === 'htm') {
      const txt = decodeText(bytes);
      if (ext === 'html' || ext === 'htm') return txt;
      return txt.split(/\r?\n/).map((line) => {
        if (line.startsWith('# ')) return `<h1>${escHtml(line.slice(2))}</h1>`;
        if (line.startsWith('## ')) return `<h2>${escHtml(line.slice(3))}</h2>`;
        if (line.startsWith('- ') || line.startsWith('* ')) return `<p>• ${escHtml(line.slice(2))}</p>`;
        return `<p>${line ? escHtml(line) : '<br>'}</p>`;
      }).join('');
    }
    const zip = readZip(bytes);
    const docEntry = zip.get('word/document.xml');
    if (!docEntry) throw new Error('Missing word/document.xml');
    const xml = parseXml(docEntry);
    const body = firstLocal(xml, 'body');
    if (!body) return '<p></p>';
    const parts = [];
    for (const child of Array.from(body.children)) {
      if (child.localName === 'p') {
        const pPr = firstLocal(child, 'pPr');
        const pStyle = pPr ? firstLocal(pPr, 'pStyle') : null;
        const styleVal = (pStyle && (pStyle.getAttribute('w:val') || pStyle.getAttribute('val'))) || '';
        const isH1 = /Heading1|Title/i.test(styleVal);
        const isH2 = /Heading2|Subtitle/i.test(styleVal);
        const isList = pPr && !!firstLocal(pPr, 'numPr');
        let inner = '';
        for (const r of byLocal(child, 'r')) {
          const rPr = firstLocal(r, 'rPr');
          const txt = byLocal(r, 't').map((t) => t.textContent || '').join('');
          const hasBr = byLocal(r, 'br').length > 0;
          let chunk = escHtml(txt);
          if (rPr) {
            if (firstLocal(rPr, 'b')) chunk = `<strong>${chunk}</strong>`;
            if (firstLocal(rPr, 'i')) chunk = `<em>${chunk}</em>`;
            if (firstLocal(rPr, 'u')) chunk = `<u>${chunk}</u>`;
          }
          inner += chunk + (hasBr ? '<br>' : '');
        }
        const tag = isH1 ? 'h1' : isH2 ? 'h2' : 'p';
        parts.push(`<${tag}>${isList ? '• ' : ''}${inner || '<br>'}</${tag}>`);
      } else if (child.localName === 'tbl') {
        const rowsHtml = byLocal(child, 'tr').map((tr) => {
          const cells = byLocal(tr, 'tc').map((tc) => {
            const t = byLocal(tc, 't').map((x) => x.textContent || '').join(' ');
            return `<td>${escHtml(t)}</td>`;
          }).join('');
          return `<tr>${cells}</tr>`;
        }).join('');
        parts.push(`<table><tbody>${rowsHtml}</tbody></table>`);
      }
    }
    return parts.join('') || '<p></p>';
  }

  function buildDocxBytes(rootEl) {
    const bodyXml = [];
    const serializeInline = (node, fmt) => {
      if (node.nodeType === 3) {
        const t = node.nodeValue || '';
        if (!t) return '';
        const rPr = [];
        if (fmt.b) rPr.push('<w:b/>');
        if (fmt.i) rPr.push('<w:i/>');
        if (fmt.u) rPr.push('<w:u w:val="single"/>');
        if (fmt.color) rPr.push(`<w:color w:val="${fmt.color}"/>`);
        const pr = rPr.length ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';
        return `<w:r>${pr}<w:t xml:space="preserve">${escXml(t)}</w:t></w:r>`;
      }
      if (node.nodeType !== 1) return '';
      const tag = node.tagName.toLowerCase();
      if (tag === 'br') return '<w:r><w:br/></w:r>';
      const next = { ...fmt };
      if (tag === 'b' || tag === 'strong') next.b = true;
      if (tag === 'i' || tag === 'em') next.i = true;
      if (tag === 'u') next.u = true;
      return Array.from(node.childNodes).map((c) => serializeInline(c, next)).join('');
    };

    const emitBlock = (el) => {
      if (el.nodeType === 3) {
        const t = (el.nodeValue || '').trim();
        if (t) bodyXml.push(`<w:p><w:r><w:t xml:space="preserve">${escXml(t)}</w:t></w:r></w:p>`);
        return;
      }
      if (el.nodeType !== 1) return;
      const tag = el.tagName.toLowerCase();
      if (tag === 'ul' || tag === 'ol') {
        Array.from(el.children).forEach((li, idx) => {
          const pref = tag === 'ol' ? `${idx + 1}. ` : '• ';
          bodyXml.push(`<w:p><w:r><w:t xml:space="preserve">${escXml(pref)}</w:t></w:r>${serializeInline(li, {})}</w:p>`);
        });
        return;
      }
      if (tag === 'table') {
        const trs = Array.from(el.querySelectorAll('tr')).map((tr) => {
          const tcs = Array.from(tr.children).map((td) =>
            `<w:tc><w:p><w:r><w:t xml:space="preserve">${escXml(td.textContent || '')}</w:t></w:r></w:p></w:tc>`
          ).join('');
          return `<w:tr>${tcs}</w:tr>`;
        }).join('');
        bodyXml.push(`<w:tbl>${trs}</w:tbl>`);
        return;
      }
      const pStyle = tag === 'h1' ? '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>'
        : tag === 'h2' ? '<w:pPr><w:pStyle w:val="Heading2"/></w:pPr>' : '';
      const runs = serializeInline(el, { b: tag === 'h1' || tag === 'h2' });
      bodyXml.push(`<w:p>${pStyle}${runs}</w:p>`);
    };

    Array.from(rootEl.childNodes).forEach(emitBlock);
    if (!bodyXml.length) bodyXml.push('<w:p/>');

    const nsW = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const nsRel = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${nsW}"><w:body>${bodyXml.join('')}<w:sectPr/></w:body></w:document>`;
    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${nsW}"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style></w:styles>`;
    const ctXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
    const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${nsRel}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
    const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${nsRel}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

    return writeZip({
      '[Content_Types].xml': ctXml,
      '_rels/.rels': relsXml,
      'word/document.xml': docXml,
      'word/styles.xml': stylesXml,
      'word/_rels/document.xml.rels': docRelsXml
    });
  }

  async function exportWordToPdfBytes(rootEl, title = 'Document') {
    const { PDFDocument, StandardFonts, rgb } = global.PDFLib;
    const pdf = await PDFDocument.create();
    pdf.setTitle(title);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    let page = pdf.addPage([595, 842]);
    let y = 792;
    const lines = (rootEl.innerText || '').split(/\r?\n/);

    for (const rawLine of lines) {
      const words = rawLine.split(/\s+/);
      let cur = '';
      const f = font;
      const sz = 11.5;
      for (const w of words) {
        const test = cur ? `${cur} ${w}` : w;
        if (f.widthOfTextAtSize(test, sz) > 495 && cur) {
          if (y < 54) { page = pdf.addPage([595, 842]); y = 792; }
          page.drawText(cur.replace(/[^\x20-\x7E]/g, ' '), { x: 50, y, size: sz, font: f, color: rgb(0.1, 0.1, 0.12) });
          y -= 17;
          cur = w;
        } else cur = test;
      }
      if (y < 54) { page = pdf.addPage([595, 842]); y = 792; }
      if (cur) page.drawText(cur.replace(/[^\x20-\x7E]/g, ' '), { x: 50, y, size: sz, font: bold && rawLine.length < 48 && y === 792 ? bold : f, color: rgb(0.1, 0.1, 0.12) });
      y -= 17;
    }
    return new Uint8Array(await pdf.save());
  }

  // ===================== XLSX & CSV =====================
  function colToLetters(col) {
    let n = col + 1, s = '';
    while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }

  function parseCsv(text, name = 'Sheet1') {
    const cells = {};
    const rows = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    let maxCol = 0;
    rows.forEach((line, rIdx) => {
      if (!line && rIdx === rows.length - 1) return;
      const vals = [];
      let cur = '', inQ = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (inQ) {
          if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
          else if (ch === '"') inQ = false;
          else cur += ch;
        } else if (ch === '"') inQ = true;
        else if (ch === ',') { vals.push(cur); cur = ''; }
        else cur += ch;
      }
      vals.push(cur);
      maxCol = Math.max(maxCol, vals.length);
      vals.forEach((v, cIdx) => {
        if (v !== '') cells[`${colToLetters(cIdx)}${rIdx + 1}`] = { raw: v };
      });
    });
    return { sheets: [{ name, rowCount: Math.max(30, rows.length + 10), colCount: Math.max(12, maxCol + 4), cells }] };
  }

  function exportCsv(sheet) {
    let maxR = 1, maxC = 1;
    for (const ref of Object.keys(sheet.cells || {})) {
      const m = ref.match(/^([A-Z]+)(\d+)$/);
      if (!m) continue;
      let c = 0;
      for (let i = 0; i < m[1].length; i++) c = c * 26 + (m[1].charCodeAt(i) - 64);
      maxC = Math.max(maxC, c);
      maxR = Math.max(maxR, Number(m[2]));
    }
    const out = [];
    for (let r = 1; r <= maxR; r++) {
      const row = [];
      for (let c = 0; c < maxC; c++) {
        const cell = sheet.cells[`${colToLetters(c)}${r}`];
        const v = cell ? String(cell.computed !== undefined ? cell.computed : (cell.raw ?? '')) : '';
        row.push(/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
      }
      out.push(row.join(','));
    }
    return out.join('\r\n');
  }

  function parseXlsxBytes(bytes, fileName = 'Workbook.xlsx') {
    if (fileName.toLowerCase().endsWith('.csv') || fileName.toLowerCase().endsWith('.tsv')) {
      return parseCsv(decodeText(bytes), fileName.replace(/\.[^.]+$/, ''));
    }
    const zip = readZip(bytes);
    const shared = [];
    if (zip.has('xl/sharedStrings.xml')) {
      const ssXml = parseXml(zip.get('xl/sharedStrings.xml'));
      for (const si of byLocal(ssXml, 'si')) {
        shared.push(byLocal(si, 't').map((t) => t.textContent || '').join(''));
      }
    }
    const wbXml = zip.has('xl/workbook.xml') ? parseXml(zip.get('xl/workbook.xml')) : null;
    const sheetEls = wbXml ? byLocal(wbXml, 'sheet') : [];
    const relMap = {};
    if (zip.has('xl/_rels/workbook.xml.rels')) {
      const rXml = parseXml(zip.get('xl/_rels/workbook.xml.rels'));
      for (const rel of byLocal(rXml, 'Relationship')) {
        relMap[rel.getAttribute('Id')] = rel.getAttribute('Target');
      }
    }

    const sheets = [];
    const sheetSpecs = sheetEls.length
      ? sheetEls.map((el, i) => {
          const rid = el.getAttribute('r:id') || el.getAttribute('id') || '';
          let target = relMap[rid] || `worksheets/sheet${i + 1}.xml`;
          target = target.replace(/^\/?xl\//, '');
          return { name: el.getAttribute('name') || `Sheet${i + 1}`, path: `xl/${target}` };
        })
      : [{ name: 'Sheet1', path: 'xl/worksheets/sheet1.xml' }];

    for (const sp of sheetSpecs) {
      const entry = zip.get(sp.path);
      const cells = {};
      let maxR = 30, maxC = 12;
      if (entry) {
        const sXml = parseXml(entry);
        for (const c of byLocal(sXml, 'c')) {
          const ref = c.getAttribute('r');
          if (!ref) continue;
          const m = ref.match(/^([A-Z]+)(\d+)$/);
          if (m) {
            let ci = 0;
            for (let i = 0; i < m[1].length; i++) ci = ci * 26 + (m[1].charCodeAt(i) - 64);
            maxC = Math.max(maxC, ci + 3);
            maxR = Math.max(maxR, Number(m[2]) + 8);
          }
          const t = c.getAttribute('t') || '';
          const fEl = firstLocal(c, 'f');
          const vEl = firstLocal(c, 'v');
          let raw = '';
          if (fEl && fEl.textContent) {
            raw = '=' + fEl.textContent.replace(/^=/, '');
          } else if (t === 's' && vEl) {
            raw = shared[Number(vEl.textContent)] ?? '';
          } else if (t === 'inlineStr') {
            raw = byLocal(c, 't').map((x) => x.textContent || '').join('');
          } else if (vEl) {
            raw = vEl.textContent || '';
          }
          if (raw !== '') cells[ref] = { raw };
        }
      }
      sheets.push({ name: sp.name, rowCount: maxR, colCount: maxC, cells });
    }
    return { sheets: sheets.length ? sheets : [{ name: 'Sheet1', rowCount: 30, colCount: 12, cells: {} }] };
  }

  function buildXlsxBytes(workbook) {
    const nsS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const nsR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const nsPkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const files = {};
    const overrides = [
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    ];
    const sheetTags = [];
    const wbRels = [];

    workbook.sheets.forEach((sh, idx) => {
      const n = idx + 1;
      sheetTags.push(`<sheet name="${escXml(sh.name || `Sheet${n}`)}" sheetId="${n}" r:id="rId${n}"/>`);
      wbRels.push(`<Relationship Id="rId${n}" Type="${nsR}/worksheet" Target="worksheets/sheet${n}.xml"/>`);
      overrides.push(`<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);

      const byRow = new Map();
      for (const [ref, cell] of Object.entries(sh.cells || {})) {
        if (!cell || cell.raw === '' || cell.raw === undefined) continue;
        const m = ref.match(/^([A-Z]+)(\d+)$/);
        if (!m) continue;
        const rNum = Number(m[2]);
        if (!byRow.has(rNum)) byRow.set(rNum, []);
        byRow.get(rNum).push({ ref, cell });
      }
      const rowsXml = Array.from(byRow.keys()).sort((a, b) => a - b).map((rNum) => {
        const cols = byRow.get(rNum).map(({ ref, cell }) => {
          const raw = String(cell.raw);
          if (raw.startsWith('=')) {
            const valTag = (cell.computed !== undefined && !isNaN(Number(cell.computed))) ? `<v>${Number(cell.computed)}</v>` : '';
            return `<c r="${ref}"><f>${escXml(raw.slice(1))}</f>${valTag}</c>`;
          }
          if (/^-?\d+(\.\d+)?$/.test(raw.trim())) {
            return `<c r="${ref}"><v>${raw.trim()}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${escXml(raw)}</t></is></c>`;
        }).join('');
        return `<row r="${rNum}">${cols}</row>`;
      }).join('');
      files[`xl/worksheets/sheet${n}.xml`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${nsS}"><sheetData>${rowsXml}</sheetData></worksheet>`;
    });

    files['[Content_Types].xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.join('')}</Types>`;
    files['_rels/.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${nsPkg}"><Relationship Id="rId1" Type="${nsR}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
    files['xl/workbook.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${nsS}" xmlns:r="${nsR}"><sheets>${sheetTags.join('')}</sheets></workbook>`;
    files['xl/_rels/workbook.xml.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${nsPkg}">${wbRels.join('')}</Relationships>`;
    return writeZip(files);
  }

  // ===================== PPTX =====================
  function parsePptxBytes(bytes) {
    const zip = readZip(bytes);
    const slideNames = Array.from(zip.keys())
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    const slides = slideNames.map((name, i) => {
      const xml = parseXml(zip.get(name));
      const paras = byLocal(xml, 'p').map((p) => byLocal(p, 't').map((t) => t.textContent || '').join('')).filter((x) => x.trim());
      const notePath = `ppt/notesSlides/notesSlide${i + 1}.xml`;
      let notes = '';
      if (zip.has(notePath)) {
        const nXml = parseXml(zip.get(notePath));
        notes = byLocal(nXml, 't').map((t) => t.textContent || '').join(' ').trim();
      }
      return {
        title: paras[0] || `Slide ${i + 1}`,
        body: paras.slice(1).join('\n'),
        notes,
        theme: 'navy'
      };
    });
    return { slides: slides.length ? slides : [{ title: 'Presentation Title', body: 'Tap here to add bullet points or details', notes: '', theme: 'navy' }] };
  }

  function buildPptxBytes(deck) {
    const nsP = 'http://schemas.openxmlformats.org/presentationml/2006/main';
    const nsA = 'http://schemas.openxmlformats.org/drawingml/2006/main';
    const nsR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const nsPkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const files = {};
    const overrides = [
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
    ];
    const sldIds = [];
    const presRels = [];

    deck.slides.forEach((sl, idx) => {
      const n = idx + 1;
      sldIds.push(`<p:sldId id="${255 + n}" r:id="rId${n}"/>`);
      presRels.push(`<Relationship Id="rId${n}" Type="${nsR}/slide" Target="slides/slide${n}.xml"/>`);
      overrides.push(`<Override PartName="/ppt/slides/slide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);

      const bodyParas = String(sl.body || '').split(/\r?\n/).map((line) =>
        `<a:p><a:r><a:rPr lang="en-US" sz="2000"/><a:t>${escXml(line)}</a:t></a:r></a:p>`
      ).join('');
      files[`ppt/slides/slide${n}.xml`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="${nsA}" xmlns:p="${nsP}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="365760"/><a:ext cx="8229600" cy="1143000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="3600" b="1"/><a:t>${escXml(sl.title || '')}</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="1645920"/><a:ext cx="8229600" cy="4572000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${bodyParas}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
    });

    files['[Content_Types].xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.join('')}</Types>`;
    files['_rels/.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${nsPkg}"><Relationship Id="rId1" Type="${nsR}/officeDocument" Target="ppt/presentation.xml"/></Relationships>`;
    files['ppt/presentation.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="${nsA}" xmlns:r="${nsR}" xmlns:p="${nsP}"><p:sldIdLst>${sldIds.join('')}</p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/></p:presentation>`;
    files['ppt/_rels/presentation.xml.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${nsPkg}">${presRels.join('')}</Relationships>`;
    return writeZip(files);
  }

  async function exportDeckToPdfBytes(deck) {
    const { PDFDocument, StandardFonts, rgb } = global.PDFLib;
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    for (const sl of deck.slides) {
      const page = pdf.addPage([792, 446]);
      page.drawRectangle({ x: 0, y: 0, width: 792, height: 446, color: rgb(0.98, 0.98, 0.99) });
      page.drawRectangle({ x: 0, y: 432, width: 792, height: 14, color: rgb(0.09, 0.35, 0.74) });
      page.drawText(String(sl.title || '').replace(/[^\x20-\x7E]/g, ' '), { x: 46, y: 370, size: 26, font: bold, color: rgb(0.1, 0.14, 0.22) });
      let y = 320;
      for (const line of String(sl.body || '').split(/\r?\n/)) {
        if (y < 40) break;
        page.drawText(line.replace(/[^\x20-\x7E]/g, ' '), { x: 46, y, size: 15, font, color: rgb(0.24, 0.27, 0.33) });
        y -= 24;
      }
    }
    return new Uint8Array(await pdf.save());
  }

  global.ODCodecs = {
    parseDocxBytes, buildDocxBytes, exportWordToPdfBytes,
    parseXlsxBytes, buildXlsxBytes, parseCsv, exportCsv, colToLetters,
    parsePptxBytes, buildPptxBytes, exportDeckToPdfBytes
  };
})(window);
