// ArtOffice Formats — WordCraft Engine: DOCX (OOXML), TXT, Markdown, HTML, and Vector PDF Export
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { createZip, readZip } from './zip.js';
import { relationships } from './ooxml.js';
import { sanitizeHtml } from '../core/file-safety.js';

export const PAGE_SIZES_PT = {
  Letter: { width: 612, height: 792 },
  A4: { width: 595.28, height: 841.89 },
  Legal: { width: 612, height: 1008 },
  Executive: { width: 522, height: 756 },
  A5: { width: 419.53, height: 595.28 },
  'Envelope #10': { width: 297, height: 684 },
  'Envelope DL': { width: 311.81, height: 623.62 }
};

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

function stripTags(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&(amp|lt|gt|apos|quot);/g, entity => unescXml(entity))
    .trim();
}

/**
 * Parse editor HTML into structured document blocks for faithful DOCX & PDF generation.
 */
export function htmlToBlocks(rawHtml) {
  const html = sanitizeHtml(rawHtml || '');
  const blocks = [];

  // Match top-level block elements cleanly
  const blockRegex = /<(h[1-6]|p|ul|ol|table|blockquote|div)(?:\s+[^>]*)?>([\s\S]*?)<\/\1>|<hr(?:\s+[^>]*)?\/?>/gi;
  let match;
  let lastIndex = 0;

  while ((match = blockRegex.exec(html)) !== null) {
    const tag = (match[1] || 'hr').toLowerCase();
    const fullTag = match[0];
    const inner = match[2] || '';
    lastIndex = blockRegex.lastIndex;

    if (tag === 'hr' || /data-page-break/i.test(fullTag)) {
      blocks.push({ type: 'pageBreak' });
      continue;
    }

    const alignMatch = fullTag.match(/text-align:\s*(left|center|right|justify)/i);
    const align = alignMatch ? alignMatch[1].toLowerCase() : 'left';

    if (/^h[1-6]$/.test(tag)) {
      blocks.push({ type: 'heading', level: Number(tag[1]), align, runs: parseInlineRuns(inner) });
    } else if (tag === 'ul' || tag === 'ol') {
      const items = [];
      const liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
      let li;
      while ((li = liRe.exec(inner)) !== null) {
        items.push({ runs: parseInlineRuns(li[1]) });
      }
      if (items.length > 0) {
        blocks.push({ type: 'list', ordered: tag === 'ol', items });
      }
    } else if (tag === 'table') {
      const rows = [];
      const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
      let tr;
      while ((tr = trRe.exec(inner)) !== null) {
        const cells = [];
        const cellRe = /<(th|td)[^>]*>([\s\S]*?)<\/\1>/gi;
        let cell;
        while ((cell = cellRe.exec(tr[1])) !== null) {
          cells.push({ header: cell[1].toLowerCase() === 'th', text: stripTags(cell[2]) });
        }
        if (cells.length > 0) rows.push(cells);
      }
      if (rows.length > 0) blocks.push({ type: 'table', rows });
    } else {
      const runs = parseInlineRuns(inner);
      if (runs.length > 0 || tag === 'p') {
        blocks.push({ type: 'paragraph', align, runs });
      }
    }
  }

  if (blocks.length === 0 && html.trim().length > 0) {
    const plain = stripTags(html);
    for (const line of plain.split(/\r?\n/)) {
      blocks.push({ type: 'paragraph', align: 'left', runs: [{ text: line }] });
    }
  }
  return blocks;
}

function parseInlineRuns(html) {
  const runs = [];
  const tokenRe = /(<\/?(?:strong|b|em|i|u|s|strike|del|a|span|mark|img|br)(?:\s+[^>]*)?\/?>)|([^<]+)/gi;
  const stack = [];
  let m;

  while ((m = tokenRe.exec(html)) !== null) {
    if (m[2]) {
      const text = unescXml(m[2].replace(/&nbsp;/g, ' '));
      if (!text) continue;
      const style = {};
      for (const s of stack) Object.assign(style, s.style);
      runs.push({ text, ...style });
    } else if (m[1]) {
      const tagStr = m[1];
      if (/^<br/i.test(tagStr)) {
        runs.push({ text: '\n' });
      } else if (/^<img/i.test(tagStr)) {
        const alt = (tagStr.match(/alt=["']([^"']*)["']/i) || [])[1] || 'Image';
        const src = (tagStr.match(/src=["']([^"']*)["']/i) || [])[1] || '';
        runs.push({ text: `[Image: ${alt}]`, imageSrc: src, imageAlt: alt });
      } else if (tagStr.startsWith('</')) {
        stack.pop();
      } else {
        const name = (tagStr.match(/^<([a-z0-9]+)/i) || [])[1]?.toLowerCase();
        const style = {};
        if (name === 'strong' || name === 'b') style.bold = true;
        if (name === 'em' || name === 'i') style.italic = true;
        if (name === 'u') style.underline = true;
        if (name === 's' || name === 'strike' || name === 'del') style.strike = true;
        if (name === 'mark') style.highlight = 'yellow';
        if (name === 'a') {
          const href = (tagStr.match(/href=["']([^"']*)["']/i) || [])[1];
          if (href) style.link = unescXml(href);
        }
        const colorM = tagStr.match(/color:\s*(#[0-9a-f]{3,6})/i);
        if (colorM) style.color = colorM[1];
        const bgM = tagStr.match(/background(?:-color)?:\s*(#[0-9a-f]{3,6})/i);
        if (bgM) style.highlightHex = bgM[1];
        const sizeM = tagStr.match(/font-size:\s*(\d+(?:\.\d+)?)(px|pt)/i);
        if (sizeM) style.fontSize = sizeM[2].toLowerCase() === 'px' ? Math.round(Number(sizeM[1]) * 0.75) : Number(sizeM[1]);
        const fontM = tagStr.match(/font-family:\s*([^;"']+)/i);
        if (fontM) style.fontFamily = fontM[1].split(',')[0].trim();
        stack.push({ name, style });
      }
    }
  }
  return runs;
}

function buildRunXml(run, extraBold = false, defaultSizePt = 11) {
  const rPr = [];
  if (run.fontFamily) {
    const f = escXml(run.fontFamily);
    rPr.push(`<w:rFonts w:ascii="${f}" w:hAnsi="${f}"/>`);
  }
  if (run.bold || extraBold) rPr.push('<w:b/>');
  if (run.italic) rPr.push('<w:i/>');
  if (run.underline || run.link) rPr.push('<w:u w:val="single"/>');
  if (run.strike) rPr.push('<w:strike/>');
  const hexColor = run.color ? run.color.replace('#', '') : (run.link ? '1D5FD6' : null);
  if (hexColor && /^[0-9a-fA-F]{6}$/.test(hexColor)) {
    rPr.push(`<w:color w:val="${hexColor.toUpperCase()}"/>`);
  }
  if (run.highlight || run.highlightHex) {
    rPr.push('<w:highlight w:val="yellow"/>');
  }
  const sz = Math.round((run.fontSize || defaultSizePt) * 2);
  rPr.push(`<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`);

  const content = String(run.text || '').split(/([\n\t])/).map(part => {
    if (part === '\t') return '<w:tab/>';
    if (part === '\n') return '<w:br/>';
    return part ? `<w:t xml:space="preserve">${escXml(part)}</w:t>` : '';
  }).join('');
  return `<w:r>${rPr.length ? `<w:rPr>${rPr.join('')}</w:rPr>` : ''}${content}</w:r>`;
}

/**
 * Generate a standards-compliant OOXML .docx Buffer from WordCraft document state.
 */
export function buildDocxBuffer(doc) {
  const blocks = htmlToBlocks(doc.html || '');
  const pageDims = PAGE_SIZES_PT[doc.pageSize] || {
    width: Number(doc.customWidthPt) || 612,
    height: Number(doc.customHeightPt) || 792
  };
  const isLandscape = doc.orientation === 'landscape';
  const pgW = Math.round((isLandscape ? pageDims.height : pageDims.width) * 20); // twips
  const pgH = Math.round((isLandscape ? pageDims.width : pageDims.height) * 20);
  const m = doc.margins || { top: 72, right: 72, bottom: 72, left: 72 };

  const bodyParts = [];
  const rels = [];
  let relCounter = 1;

  for (const b of blocks) {
    if (b.type === 'pageBreak') {
      bodyParts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    } else if (b.type === 'heading') {
      const sizes = [22, 18, 15, 13, 12, 11];
      const pt = sizes[Math.min(b.level - 1, 5)];
      const jc = b.align && b.align !== 'left' ? `<w:jc w:val="${b.align === 'justify' ? 'both' : b.align}"/>` : '';
      const pPr = `<w:pPr><w:pStyle w:val="Heading${b.level}"/>${jc}<w:spacing w:before="200" w:after="100"/></w:pPr>`;
      const rXml = b.runs.map(r => buildRunXml(r, true, pt)).join('');
      bodyParts.push(`<w:p>${pPr}${rXml}</w:p>`);
    } else if (b.type === 'list') {
      b.items.forEach((item, idx) => {
        const prefix = b.ordered ? `${idx + 1}. ` : '• ';
        const pPr = '<w:pPr><w:ind w:left="720" w:hanging="360"/><w:spacing w:after="80"/></w:pPr>';
        const prefixRun = buildRunXml({ text: prefix }, false, 11);
        const rXml = item.runs.map(r => buildRunXml(r, false, 11)).join('');
        bodyParts.push(`<w:p>${pPr}${prefixRun}${rXml}</w:p>`);
      });
    } else if (b.type === 'table') {
      const columns = b.rows.reduce((n, row) => Math.max(n, row.length), 1);
      const grid = `<w:gridCol w:w="${Math.floor(9360 / columns)}"/>`.repeat(columns);
      const trs = b.rows.map(row => {
        const tcs = row.map(cell => {
          const shd = cell.header ? '<w:shd w:val="clear" w:fill="EEF1F6"/>' : '';
          return `<w:tc><w:tcPr>${shd}<w:tcBorders><w:top w:val="single" w:sz="4" w:color="CFD6E2"/><w:left w:val="single" w:sz="4" w:color="CFD6E2"/><w:bottom w:val="single" w:sz="4" w:color="CFD6E2"/><w:right w:val="single" w:sz="4" w:color="CFD6E2"/></w:tcBorders></w:tcPr><w:p>${buildRunXml({ text: cell.text }, cell.header, 10.5)}</w:p></w:tc>`;
        }).join('');
        return `<w:tr>${tcs}</w:tr>`;
      }).join('');
      bodyParts.push(`<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${trs}</w:tbl>`);
    } else {
      const jc = b.align && b.align !== 'left' ? `<w:jc w:val="${b.align === 'justify' ? 'both' : b.align}"/>` : '';
      const pPr = `<w:pPr>${jc}<w:spacing w:after="120"/></w:pPr>`;
      const rXml = (b.runs || []).map(r => {
        if (r.link) {
          const rId = `rId${relCounter++}`;
          rels.push({ id: rId, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', target: r.link, external: true });
          return `<w:hyperlink r:id="${rId}">${buildRunXml(r, false, 11)}</w:hyperlink>`;
        }
        return buildRunXml(r, false, 11);
      }).join('');
      bodyParts.push(`<w:p>${pPr}${rXml}</w:p>`);
    }
  }

  let headerRef = '';
  let footerRef = '';
  const extraEntries = {};

  if (doc.headerText) {
    const rId = `rId${relCounter++}`;
    rels.push({ id: rId, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header', target: 'header1.xml' });
    headerRef = `<w:headerReference w:type="default" r:id="${rId}"/>`;
    extraEntries['word/header1.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:rPr><w:color w:val="6C778B"/><w:sz w:val="18"/></w:rPr><w:t>${escXml(doc.headerText)}</w:t></w:r></w:p></w:hdr>`;
  }

  if (doc.footerText || doc.showPageNumbers) {
    const rId = `rId${relCounter++}`;
    rels.push({ id: rId, type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer', target: 'footer1.xml' });
    footerRef = `<w:footerReference w:type="default" r:id="${rId}"/>`;
    const pageField = doc.showPageNumbers
      ? '<w:r><w:t xml:space="preserve">  Page </w:t></w:r><w:fldSimple w:instr="PAGE"/>'
      : '';
    extraEntries['word/footer1.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:rPr><w:color w:val="6C778B"/><w:sz w:val="18"/></w:rPr><w:t>${escXml(doc.footerText || '')}</w:t></w:r>${pageField}</w:p></w:ftr>`;
  }

  const sectPr = `<w:sectPr>${headerRef}${footerRef}<w:pgSz w:w="${pgW}" w:h="${pgH}"${isLandscape ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${Math.round(m.top * 20)}" w:right="${Math.round(m.right * 20)}" w:bottom="${Math.round(m.bottom * 20)}" w:left="${Math.round(m.left * 20)}"/></w:sectPr>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>${bodyParts.join('')}${sectPr}</w:body>
</w:document>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${rels.map(r => `  <Relationship Id="${r.id}" Type="${r.type}" Target="${escXml(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`).join('\n')}
</Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  ${doc.headerText ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}
  ${(doc.footerText || doc.showPageNumbers) ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;

  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>${escXml(doc.title || 'Untitled Document')}</dc:title>
  <dc:creator>ArtOffice WordCraft</dc:creator>
</cp:coreProperties>`;

  return createZip({
    '[Content_Types].xml': contentTypes,
    '_rels/.rels': rootRels,
    'docProps/core.xml': coreXml,
    'word/_rels/document.xml.rels': docRelsXml,
    'word/document.xml': documentXml,
    ...extraEntries
  });
}

/**
 * Parse a standard OOXML .docx Buffer into editable WordCraft document state.
 */
export function parseDocxBuffer(buffer, fallbackTitle = 'Imported Document') {
  const entries = readZip(buffer);
  const docBuf = entries.get('word/document.xml');
  if (!docBuf) throw new Error('Invalid DOCX: missing word/document.xml');
  const xml = docBuf.toString('utf8');

  const relMap = relationships(entries.get('word/_rels/document.xml.rels')?.toString('utf8') || '');
  function sectionPart(kind) {
    const refs = [...xml.matchAll(/<w:(header|footer)Reference\b[^>]*>/g)].filter(m => m[1] === kind);
    const ref = refs.find(m => m[0].includes('w:type="default"')) || refs[0];
    const target = relMap.get(ref?.[0].match(/r:id="([^"]+)"/)?.[1]) || `${kind}1.xml`;
    return entries.get('word/' + target.replace(/^\/?word\//, ''));
  }

  let title = fallbackTitle;
  const coreBuf = entries.get('docProps/core.xml');
  if (coreBuf) {
    const tMatch = coreBuf.toString('utf8').match(/<dc:title>([\s\S]*?)<\/dc:title>/i);
    if (tMatch && tMatch[1].trim()) title = unescXml(tMatch[1].trim());
  }

  let headerText = '';
  const hdrBuf = sectionPart('header');
  if (hdrBuf) {
    headerText = [...hdrBuf.toString('utf8').matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(m => unescXml(m[1])).join('');
  }
  let footerText = '';
  let showPageNumbers = false;
  const ftrBuf = sectionPart('footer');
  if (ftrBuf) {
    const fXml = ftrBuf.toString('utf8');
    footerText = [...fXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(m => unescXml(m[1])).join('');
    showPageNumbers = /(?:w:instr="|<w:instrText\b[^>]*>)\s*PAGE\b/i.test(fXml);
    if (showPageNumbers) footerText = footerText.replace(/\s*Page\s*$/, '');
  }

  // Page setup
  let orientation = 'portrait';
  let pageSize = 'Letter';
  const pgSzM = xml.match(/<w:pgSz([^>]*)\/>/);
  if (pgSzM) {
    if (/w:orient="landscape"/i.test(pgSzM[1])) orientation = 'landscape';
    const wTw = Number((pgSzM[1].match(/w:w="(\d+)"/) || [])[1] || 12240);
    const hTw = Number(pgSzM[1].match(/w:h="(\d+)"/)?.[1] || 15840);
    for (const [size, dims] of Object.entries(PAGE_SIZES_PT)) {
      if (Math.abs(Math.min(wTw, hTw) - dims.width * 20) < 60 &&
          Math.abs(Math.max(wTw, hTw) - dims.height * 20) < 60) {
        pageSize = size;
        break;
      }
    }
  }
  const margins = { top: 72, right: 72, bottom: 72, left: 72 };
  const pgMarM = xml.match(/<w:pgMar([^>]*)\/>/);
  if (pgMarM) {
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const val = (pgMarM[1].match(new RegExp(`w:${side}="(\\d+)"`)) || [])[1];
      if (val) margins[side] = Number(val) / 20;
    }
  }

  const bodyM = xml.match(/<w:body>([\s\S]*?)<\/w:body>/);
  const bodyXml = bodyM ? bodyM[1] : xml;

  const htmlParts = [];
  const tokenRe = /<w:tbl[\s>][\s\S]*?<\/w:tbl>|<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g;
  let m;

  while ((m = tokenRe.exec(bodyXml)) !== null) {
    const chunk = m[0];
    if (chunk.startsWith('<w:tbl')) {
      const trs = [...chunk.matchAll(/<w:tr[\s>][\s\S]*?<\/w:tr>/g)].map((tr, rIdx) => {
        const tcs = [...tr[0].matchAll(/<w:tc[\s>][\s\S]*?<\/w:tc>/g)].map(tc => {
          const text = [...tc[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(t => unescXml(t[1])).join('');
          const tag = rIdx === 0 ? 'th' : 'td';
          return `<${tag}>${escXml(text)}</${tag}>`;
        }).join('');
        return `<tr>${tcs}</tr>`;
      }).join('');
      htmlParts.push(`<table>${trs}</table>`);
      continue;
    }

    const styleM = chunk.match(/<w:pStyle[^>]*w:val="Heading(\d)"/i);
    const jcM = chunk.match(/<w:jc[^>]*w:val="(left|center|right|both)"/i);
    const alignAttr = jcM && jcM[1] !== 'left' ? ` style="text-align:${jcM[1] === 'both' ? 'justify' : jcM[1]}"` : '';

    const runHtml = [];
    const runOrLinkRe = /<w:hyperlink[^>]*r:id="([^"]+)"[^>]*>([\s\S]*?)<\/w:hyperlink>|<w:r[\s>][\s\S]*?<\/w:r>/g;
    let rm;
    while ((rm = runOrLinkRe.exec(chunk)) !== null) {
      if (rm[1]) {
        const href = unescXml(relMap.get(rm[1]) || '#');
        const txt = [...rm[2].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(t => unescXml(t[1])).join('');
        runHtml.push(`<a href="${escXml(href)}">${escXml(txt)}</a>`);
      } else {
        const rXml = rm[0];
        // Breaks and tabs can occur between text nodes in a single run.
        const pieces = [''];
        for (const [token, text] of rXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(?:br|cr|tab)\b[^>]*\/>/g)) {
          if (text !== undefined) pieces[pieces.length - 1] += escXml(unescXml(text));
          else if (/w:type="page"/.test(token)) pieces.push('');
          else pieces[pieces.length - 1] += token.startsWith('<w:tab') ? '\t' : '<br/>';
        }
        const rPr = (rXml.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/) || [])[1] || '';
        const styles = [];
        const colorM = rPr.match(/<w:color[^>]*w:val="([0-9a-fA-F]{6})"/);
        if (colorM) styles.push(`color:#${colorM[1]}`);
        const szM = rPr.match(/<w:sz[^>]*w:val="(\d+)"/);
        if (szM && !styleM && Number(szM[1]) !== 22) styles.push(`font-size:${Number(szM[1]) / 2}pt`);
        const fontM = rPr.match(/<w:rFonts[^>]*w:ascii="([^"]+)"/);
        if (fontM) {
          const safeFont = fontM[1].replace(/[;"'<>\\]/g, '').trim();
          if (safeFont) styles.push(`font-family:${safeFont}`);
        }
        if (/<w:highlight/.test(rPr)) styles.push('background-color:#fff59d');
        const enabled = tag => new RegExp(`<w:${tag}\\b(?![^>]*w:val="(?:false|off|0|none)")`).test(rPr);
        pieces.forEach((piece, i) => {
          if (i) runHtml.push('\f');
          if (!piece) return;
          let out = piece;
          if (styles.length) out = `<span style="${styles.join(';')}">${out}</span>`;
          if (enabled('strike')) out = `<s>${out}</s>`;
          if (enabled('u')) out = `<u>${out}</u>`;
          if (enabled('i')) out = `<em>${out}</em>`;
          if (enabled('b')) out = `<strong>${out}</strong>`;
          runHtml.push(out);
        });
      }
    }

    const tag = styleM ? 'h' + Math.min(6, Math.max(1, Number(styleM[1]))) : 'p';
    const pages = runHtml.join('').split('\f');
    pages.forEach((content, i) => {
      if (i) htmlParts.push('<hr data-page-break="true"/>');
      if (content || pages.length === 1) htmlParts.push(`<${tag}${alignAttr}>${content}</${tag}>`);
    });
  }

  return {
    title,
    pageSize,
    orientation,
    margins,
    headerText,
    footerText,
    showPageNumbers,
    html: sanitizeHtml(htmlParts.join('') || '<p></p>')
  };
}

/**
 * Convert plain text or Markdown into WordCraft document state.
 */
export function parseTextOrMarkdown(text, title = 'Document', isMarkdown = false) {
  const lines = String(text || '').split(/\r?\n/);
  const html = [];
  for (const line of lines) {
    if (isMarkdown && /^#{1,6}\s+/.test(line)) {
      const lvl = line.match(/^(#+)/)[1].length;
      html.push(`<h${lvl}>${escXml(line.replace(/^#+\s+/, ''))}</h${lvl}>`);
    } else if (isMarkdown && /^[-*]\s+/.test(line)) {
      html.push(`<p>• ${escXml(line.replace(/^[-*]\s+/, ''))}</p>`);
    } else {
      html.push(`<p>${escXml(line)}</p>`);
    }
  }
  return {
    title,
    pageSize: 'Letter',
    orientation: 'portrait',
    margins: { top: 72, right: 72, bottom: 72, left: 72 },
    headerText: '',
    footerText: '',
    showPageNumbers: false,
    html: html.join('') || '<p></p>'
  };
}

export function exportDocToPlainText(doc) {
  const blocks = htmlToBlocks(doc.html || '');
  const lines = [];
  for (const b of blocks) {
    if (b.type === 'pageBreak') {
      lines.push('\f');
    } else if (b.type === 'table') {
      for (const row of b.rows) lines.push(row.map(c => c.text).join('\t'));
    } else if (b.type === 'list') {
      b.items.forEach((it, idx) => {
        const prefix = b.ordered ? `${idx + 1}. ` : '- ';
        lines.push(prefix + it.runs.map(r => r.text).join(''));
      });
    } else {
      lines.push((b.runs || []).map(r => r.text).join(''));
    }
  }
  return lines.join('\n');
}

function toWinAnsiSafe(text) {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

/**
 * Export WordCraft document to a real vector PDF Buffer using pdf-lib.
 */
export async function exportDocToPdfBuffer(doc) {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(doc.title || 'Untitled Document');
  pdfDoc.setCreator('ArtOffice WordCraft');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  const pageDims = PAGE_SIZES_PT[doc.pageSize] || {
    width: Number(doc.customWidthPt) || 612,
    height: Number(doc.customHeightPt) || 792
  };
  const isLandscape = doc.orientation === 'landscape';
  const pageW = isLandscape ? pageDims.height : pageDims.width;
  const pageH = isLandscape ? pageDims.width : pageDims.height;
  const m = doc.margins || { top: 72, right: 72, bottom: 72, left: 72 };
  const maxWidth = Math.max(120, pageW - m.left - m.right);

  const pages = [];
  let page = pdfDoc.addPage([pageW, pageH]);
  pages.push(page);
  let y = pageH - m.top;

  const newPage = () => {
    page = pdfDoc.addPage([pageW, pageH]);
    pages.push(page);
    y = pageH - m.top;
  };

  const drawWrapped = (text, { font = fontRegular, size = 11, color = rgb(0.08, 0.1, 0.14), indent = 0, align = 'left' } = {}) => {
    const safeText = toWinAnsiSafe(text);
    const words = safeText.split(/\s+/);
    let line = '';
    const lineH = size * 1.45;
    const availW = Math.max(60, maxWidth - indent);

    const flush = (str) => {
      if (y - lineH < m.bottom) newPage();
      const w = font.widthOfTextAtSize(str, size);
      let x = m.left + indent;
      if (align === 'center') x = m.left + indent + (availW - w) / 2;
      else if (align === 'right') x = m.left + indent + (availW - w);
      page.drawText(str, { x, y: y - size, size, font, color });
      y -= lineH;
    };

    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) > availW && line) {
        flush(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) flush(line);
    else y -= lineH * 0.6;
  };

  const blocks = htmlToBlocks(doc.html || '');
  for (const b of blocks) {
    if (b.type === 'pageBreak') {
      newPage();
    } else if (b.type === 'heading') {
      const sizes = [20, 16, 13.5, 12, 11, 10.5];
      y -= 6;
      drawWrapped(b.runs.map(r => r.text).join(''), { font: fontBold, size: sizes[Math.min(b.level - 1, 5)], align: b.align });
      y -= 4;
    } else if (b.type === 'list') {
      b.items.forEach((it, idx) => {
        const prefix = b.ordered ? `${idx + 1}. ` : '* ';
        drawWrapped(prefix + it.runs.map(r => r.text).join(''), { font: fontRegular, size: 11, indent: 18 });
      });
      y -= 4;
    } else if (b.type === 'table') {
      const colCount = Math.max(1, ...b.rows.map(r => r.length));
      const colW = maxWidth / colCount;
      for (const row of b.rows) {
        const rowH = 22;
        if (y - rowH < m.bottom) newPage();
        row.forEach((cell, cIdx) => {
          const x = m.left + cIdx * colW;
          if (cell.header) {
            page.drawRectangle({ x, y: y - rowH, width: colW, height: rowH, color: rgb(0.93, 0.95, 0.97) });
          }
          page.drawRectangle({ x, y: y - rowH, width: colW, height: rowH, borderColor: rgb(0.8, 0.84, 0.89), borderWidth: 0.6 });
          const txt = toWinAnsiSafe(cell.text).slice(0, Math.max(8, Math.floor(colW / 5.5)));
          page.drawText(txt, { x: x + 5, y: y - 15, size: 9.5, font: cell.header ? fontBold : fontRegular, color: rgb(0.08, 0.1, 0.14) });
        });
        y -= rowH;
      }
      y -= 8;
    } else {
      const txt = (b.runs || []).map(r => r.text).join('');
      const hasBold = (b.runs || []).some(r => r.bold);
      const hasItalic = (b.runs || []).some(r => r.italic);
      drawWrapped(txt, { font: hasBold ? fontBold : (hasItalic ? fontItalic : fontRegular), size: 11, align: b.align });
      y -= 3;
    }
  }

  // Draw headers, footers & page numbers
  pages.forEach((pg, i) => {
    if (doc.headerText) {
      pg.drawText(toWinAnsiSafe(doc.headerText), { x: m.left, y: pageH - 36, size: 9, font: fontRegular, color: rgb(0.42, 0.47, 0.55) });
    }
    const footerParts = [];
    if (doc.footerText) footerParts.push(toWinAnsiSafe(doc.footerText));
    if (doc.showPageNumbers) footerParts.push(`Page ${i + 1} of ${pages.length}`);
    if (footerParts.length > 0) {
      pg.drawText(footerParts.join('   |   '), { x: m.left, y: 28, size: 9, font: fontRegular, color: rgb(0.42, 0.47, 0.55) });
    }
  });

  return Buffer.from(await pdfDoc.save());
}
