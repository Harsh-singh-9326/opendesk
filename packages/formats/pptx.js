// ArtOffice Formats — DeckCraft Engine: PPTX (OOXML) R/W, Vector SVG Export (#3056), and PDF Export
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { posix } from 'node:path';
import { relationships } from './ooxml.js';
import { createZip, readZip } from './zip.js';

const SLIDE_W = 960;
const SLIDE_H = 540;
const EMU_PER_PX = 9525; // 960px * 9525 = 9,144,000 EMU (10 in x 5.625 in, 16:9 widescreen)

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

function hexToPdfRgb(hex, fallback = rgb(0.08, 0.1, 0.14)) {
  const clean = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return rgb(
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255
  );
}

function toWinAnsiSafe(text) {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

/**
 * Generate a standards-compliant OOXML .pptx Buffer from a DeckCraft presentation.
 */
export function buildPptxBuffer(deck) {
  const slides = deck.slides || [];
  const files = {};
  const sldIdLst = [];
  const presRels = [];
  const overrides = [];

  slides.forEach((slide, idx) => {
    const num = idx + 1;
    const rId = `rId${num + 1}`;
    sldIdLst.push(`<p:sldId id="${256 + idx}" r:id="${rId}"/>`);
    presRels.push(`<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${num}.xml"/>`);
    overrides.push(`<Override PartName="/ppt/slides/slide${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);

    const bgHex = String(slide.background || '#FFFFFF').replace('#', '').toUpperCase();
    const bgXml = /^[0-9A-F]{6}$/.test(bgHex)
      ? `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${bgHex}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>`
      : '';

    const spXmlParts = (slide.elements || []).map((el, eIdx) => {
      const id = eIdx + 2;
      const x = Math.round((el.x ?? 40) * EMU_PER_PX);
      const y = Math.round((el.y ?? 40) * EMU_PER_PX);
      const cx = Math.round((el.w || 300) * EMU_PER_PX);
      const cy = Math.round((el.h || 80) * EMU_PER_PX);

      if (el.type === 'table' && Array.isArray(el.rows)) {
        const cols = Math.max(1, ...(el.rows.map(r => r.length)));
        const colW = Math.round(cx / cols);
        const gridCols = Array.from({ length: cols }, () => `<a:gridCol w="${colW}"/>`).join('');
        const trs = el.rows.map(r => {
          const tcs = r.map(cell => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1200"/><a:t>${escXml(cell)}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`).join('');
          return `<a:tr h="370840">${tcs}</a:tr>`;
        }).join('');
        return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>${gridCols}</a:tblGrid>${trs}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
      }

      const prst = el.shape === 'ellipse' ? 'ellipse' : (el.shape === 'triangle' ? 'triangle' : 'rect');
      const fillHex = String(el.fill || '').replace('#', '').toUpperCase();
      const fillXml = el.type === 'shape' && /^[0-9A-F]{6}$/.test(fillHex)
        ? `<a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill>`
        : '<a:noFill/>';
      const strokeHex = String(el.stroke || '').replace('#', '').toUpperCase();
      const lnXml = el.type === 'shape' && /^[0-9A-F]{6}$/.test(strokeHex)
        ? `<a:ln w="12700"><a:solidFill><a:srgbClr val="${strokeHex}"/></a:solidFill></a:ln>`
        : '';

      const textVal = el.type === 'chart'
        ? `${el.title || 'Chart'}: ${(el.labels || []).map((l, i) => `${l}=${el.values?.[i] ?? 0}`).join(', ')}`
        : (el.text || '');
      const colorHex = String(el.color || '#141923').replace('#', '').toUpperCase();
      const sz = Math.round((el.fontSize || 18) * 100);
      const algn = el.align === 'center' ? 'ctr' : (el.align === 'right' ? 'r' : 'l');
      const paras = String(textVal).split('\n').map(line =>
        `<a:p><a:pPr algn="${algn}"/><a:r><a:rPr lang="en-US" sz="${sz}"${el.bold ? ' b="1"' : ''}${el.italic ? ' i="1"' : ''}><a:solidFill><a:srgbClr val="${/^[0-9A-F]{6}$/.test(colorHex) ? colorHex : '141923'}"/></a:solidFill></a:rPr><a:t>${escXml(line)}</a:t></a:r></a:p>`
      ).join('');

      return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${escXml(el.type || 'shape')} ${id}"/><p:cNvSpPr${el.type === 'text' ? ' txBox="1"' : ''}/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${fillXml}${lnXml}</p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${paras}</p:txBody></p:sp>`;
    }).join('');

    const effect = slide.transition === 'fade' ? '<p:fade/>' :
      slide.transition === 'slide' ? '<p:push dir="l"/>' : '';
    files[`ppt/slides/slide${num}.xml`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>${bgXml}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${spXmlParts}</p:spTree></p:cSld>
  ${effect ? `<p:transition>${effect}</p:transition>` : ''}
</p:sld>`;

    const slideRels = [];
    if (slide.notes) {
      slideRels.push(`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${num}.xml"/>`);
      overrides.push(`<Override PartName="/ppt/notesSlides/notesSlide${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`);
      files[`ppt/notesSlides/notesSlide${num}.xml`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${escXml(slide.notes)}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
</p:notes>`;
    }
    files[`ppt/slides/_rels/slide${num}.xml.rels`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slideRels.join('')}</Relationships>`;
  });

  files['ppt/presentation.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldIdLst>${sldIdLst.join('')}</p:sldIdLst>
  <p:sldSz cx="${SLIDE_W * EMU_PER_PX}" cy="${SLIDE_H * EMU_PER_PX}" type="screen16x9"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`;

  files['ppt/_rels/presentation.xml.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${presRels.join('')}</Relationships>`;

  files['[Content_Types].xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  ${overrides.join('\n  ')}
</Types>`;

  files['_rels/.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;

  files['docProps/core.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>${escXml(deck.title || 'Untitled Presentation')}</dc:title>
  <dc:creator>ArtOffice DeckCraft</dc:creator>
</cp:coreProperties>`;

  return createZip(files);
}

/**
 * Parse a standard OOXML .pptx Buffer into editable DeckCraft presentation state.
 */
export function parsePptxBuffer(buffer, fallbackTitle = 'Imported Presentation') {
  const entries = readZip(buffer);
  const presBuf = entries.get('ppt/presentation.xml');
  if (!presBuf) throw new Error('Invalid PPTX: missing ppt/presentation.xml');

  let title = fallbackTitle;
  const coreBuf = entries.get('docProps/core.xml');
  if (coreBuf) {
    const tM = coreBuf.toString('utf8').match(/<dc:title>([\s\S]*?)<\/dc:title>/i);
    if (tM && tM[1].trim()) title = unescXml(tM[1].trim());
  }

  function textOf(xml) {
    return [...xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)].map(([, paragraph]) =>
      [...paragraph.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/>/g)]
        .map(([, text]) => text === undefined ? '\n' : unescXml(text)).join('')
    ).join('\n');
  }

  const relMap = relationships(entries.get('ppt/_rels/presentation.xml.rels')?.toString('utf8') || '');
  const slideTargets = [];
  for (const sm of presBuf.toString('utf8').matchAll(/<p:sldId[^>]*r:id="([^"]+)"/g)) {
    const t = relMap.get(sm[1]);
    if (!t) throw new Error('Invalid PPTX: slide relationship missing');
    slideTargets.push(t.startsWith('/') ? t.slice(1) : 'ppt/' + t);
  }
  if (slideTargets.length === 0) {
    for (const k of [...entries.keys()].sort((a,b) => a.localeCompare(b, 'en', {numeric:true}))) {
      if (/^ppt\/slides\/slide\d+\.xml$/.test(k)) slideTargets.push(k);
    }
  }

  const slides = slideTargets.map((slidePath, idx) => {
    const sXml = entries.get(slidePath)?.toString('utf8');
    if (!sXml) throw new Error('Invalid PPTX: slide missing');
    const bgM = sXml.match(/<p:bg>[\s\S]*?<a:srgbClr[^>]*val="([0-9A-Fa-f]{6})"/);
    const background = bgM ? `#${bgM[1]}` : '#ffffff';

    const elements = [];
    let elCounter = 1;
    for (const [, kind, inner] of sXml.matchAll(/<p:(sp|graphicFrame)\b[^>]*>([\s\S]*?)<\/p:\1>/g)) {
      const offM = inner.match(/<a:off\s+x="(-?\d+)"\s+y="(-?\d+)"/);
      const extM = inner.match(/<a:ext\s+cx="(\d+)"\s+cy="(\d+)"/);
      const x = offM ? Math.round(Number(offM[1]) / EMU_PER_PX) : 60;
      const y = offM ? Math.round(Number(offM[2]) / EMU_PER_PX) : 60 + elCounter * 60;
      const w = extM ? Math.max(1, Math.round(Number(extM[1]) / EMU_PER_PX)) : 600;
      const h = extM ? Math.max(1, Math.round(Number(extM[2]) / EMU_PER_PX)) : 70;
      if (kind === 'graphicFrame') {
        const rows = [...inner.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)].map(([,row]) =>
          [...row.matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)].map(([,cell]) => textOf(cell)));
        if (rows.length) elements.push({ id: `e${idx + 1}_${elCounter++}`, type:'table', x, y, w, h, rows });
        continue;
      }

      const text = textOf(inner);
      const alignKey = inner.match(/<a:pPr\b[^>]*\balgn="([^"]+)"/)?.[1];
      const align = alignKey === 'ctr' ? 'center' : alignKey === 'r' ? 'right' : 'left';
      const prstM = inner.match(/<a:prstGeom[^>]*prst="([^"]+)"/);
      const props = inner.match(/<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr>/)?.[1] || '';
      const [body, line = ''] = props.split(/<a:ln\b/);
      const fillM = body.match(/<a:solidFill>\s*<a:srgbClr[^>]*val="([0-9A-Fa-f]{6})"/);
      const stroke = line.match(/<a:srgbClr[^>]*val="([0-9A-Fa-f]{6})"/)?.[1];
      const szM = inner.match(/<a:rPr[^>]*sz="(\d+)"/);
      const bold = /<a:rPr[^>]*b="1"/.test(inner);
      const italic = /<a:rPr[^>]*i="1"/.test(inner);
      const colorM = inner.match(/<a:rPr[\s\S]*?<a:srgbClr[^>]*val="([0-9A-Fa-f]{6})"/);

      if (fillM || stroke || (prstM && !/txBox="1"/.test(inner) && !text)) {
        elements.push({
          id: `e${idx + 1}_${elCounter++}`,
          type: 'shape',
          shape: prstM?.[1] === 'ellipse' ? 'ellipse' : (prstM?.[1] === 'triangle' ? 'triangle' : 'rect'),
          x, y, w, h,
          fill: fillM ? `#${fillM[1]}` : '',
          stroke: stroke ? `#${stroke}` : '',
          align,
          text,
          fontSize: szM ? Math.round(Number(szM[1]) / 100) : 16,
          bold, italic,
          color: colorM ? `#${colorM[1]}` : '#141923'
        });
      } else if (text) {
        elements.push({
          id: `e${idx + 1}_${elCounter++}`,
          type: 'text',
          x, y, w, h,
          text,
          fontSize: szM ? Math.round(Number(szM[1]) / 100) : 20,
          bold, italic,
          color: colorM ? `#${colorM[1]}` : '#141923',
          align
        });
      }
    }

    // Slide order need not match either the slide or notes part numbers.
    const dir = posix.dirname(slidePath);
    const relsPath = posix.join(dir, '_rels', posix.basename(slidePath) + '.rels');
    const targets = relationships(entries.get(relsPath)?.toString('utf8') || '');
    const target = [...targets.values()].find(t => t.includes('notesSlides/'));
    const notesPath = target && (target.startsWith('/') ? target.slice(1) : posix.join(dir, target));
    const notesXml = entries.get(notesPath)?.toString('utf8') || '';
    const noteBodies = [...notesXml.matchAll(/<p:sp\b[^>]*>([\s\S]*?)<\/p:sp>/g)]
      .filter(([, item]) => !/<p:ph\b/.test(item) || /<p:ph\b[^>]*type="body"/.test(item));
    const notes = noteBodies.map(([, item]) => textOf(item)).join('\n');
    const transition = sXml.match(/<p:transition\b[^>]*>\s*<p:(fade|push)\b/)?.[1];

    return {
      id: `s${idx + 1}`,
      layout: 'content',
      background,
      transition: transition === 'push' ? 'slide' : transition || 'none',
      notes,
      elements
    };
  });

  if (slides.length === 0) {
    slides.push({ id: 's1', layout: 'title', background: '#ffffff', transition: 'none', notes: '', elements: [] });
  }
  return { title, theme: 'corporate-light', slides };
}

/**
 * Vector SVG Slide Exporter (Directly resolves DeckCraft Issue #3056!).
 * Produces crisp, resolution-independent vector SVG for any slide.
 */
export function exportSlideToSvg(slide) {
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SLIDE_W} ${SLIDE_H}" width="${SLIDE_W}" height="${SLIDE_H}">`,
    `  <rect x="0" y="0" width="${SLIDE_W}" height="${SLIDE_H}" fill="${escXml(slide.background || '#ffffff')}"/>`
  ];

  for (const el of slide.elements || []) {
    const x = Number(el.x) || 0, y = Number(el.y) || 0, w = Number(el.w) || 200, h = Number(el.h) || 60;
    if (el.type === 'shape') {
      const fill = escXml(el.fill || '#e8f0fe');
      const stroke = escXml(el.stroke || '#1d5fd6');
      if (el.shape === 'ellipse') {
        parts.push(`  <ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`);
      } else if (el.shape === 'triangle') {
        parts.push(`  <polygon points="${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`);
      } else {
        parts.push(`  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`);
      }
      if (el.text) {
        const lines = String(el.text).split('\n');
        const fs = Number(el.fontSize) || 16;
        lines.forEach((line, i) => {
          parts.push(`  <text x="${x + 16}" y="${y + 32 + i * (fs * 1.4)}" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="${fs}" font-weight="${el.bold ? '700' : '400'}" fill="${escXml(el.color || '#141923')}">${escXml(line)}</text>`);
        });
      }
    } else if (el.type === 'chart') {
      const labels = el.labels || [];
      const values = el.values || [];
      const maxV = Math.max(1, ...values.map(Number));
      parts.push(`  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#ffffff" stroke="#cfd6e2" stroke-width="1"/>`);
      if (el.title) {
        parts.push(`  <text x="${x + 16}" y="${y + 28}" font-family="Inter, Arial, sans-serif" font-size="16" font-weight="600" fill="#141923">${escXml(el.title)}</text>`);
      }
      const plotW = w - 60, plotH = h - 85;
      const barW = Math.max(20, Math.floor((plotW / Math.max(1, labels.length)) * 0.55));
      const step = plotW / Math.max(1, labels.length);
      labels.forEach((lbl, idx) => {
        const val = Number(values[idx]) || 0;
        const bh = Math.round((val / maxV) * plotH);
        const bx = Math.round(x + 40 + idx * step + (step - barW) / 2);
        const by = Math.round(y + 45 + (plotH - bh));
        parts.push(`  <rect x="${bx}" y="${by}" width="${barW}" height="${bh}" rx="3" fill="${escXml(el.color || '#1d5fd6')}"/>`);
        parts.push(`  <text x="${bx + barW / 2}" y="${y + h - 16}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="12" fill="#4a5568">${escXml(lbl)}</text>`);
        parts.push(`  <text x="${bx + barW / 2}" y="${by - 6}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="11" fill="#141923">${val}</text>`);
      });
    } else if (el.type === 'table' && Array.isArray(el.rows)) {
      const cols = Math.max(1, ...el.rows.map(r => r.length));
      const cw = w / cols, rh = Math.max(26, h / Math.max(1, el.rows.length));
      el.rows.forEach((row, rIdx) => {
        row.forEach((cell, cIdx) => {
          const cx = x + cIdx * cw, cy = y + rIdx * rh;
          parts.push(`  <rect x="${cx}" y="${cy}" width="${cw}" height="${rh}" fill="${rIdx === 0 ? '#eef1f6' : '#ffffff'}" stroke="#cfd6e2"/>`);
          parts.push(`  <text x="${cx + 8}" y="${cy + rh / 2 + 4}" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="${rIdx === 0 ? '600' : '400'}" fill="#141923">${escXml(cell)}</text>`);
        });
      });
    } else {
      const fs = Number(el.fontSize) || 20;
      const lines = String(el.text || '').split('\n');
      const anchor = el.align === 'center' ? 'middle' : (el.align === 'right' ? 'end' : 'start');
      const tx = el.align === 'center' ? x + w / 2 : (el.align === 'right' ? x + w : x);
      lines.forEach((line, i) => {
        parts.push(`  <text x="${tx}" y="${y + fs + i * (fs * 1.35)}" text-anchor="${anchor}" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="${fs}" font-weight="${el.bold ? '700' : '400'}" font-style="${el.italic ? 'italic' : 'normal'}" fill="${escXml(el.color || '#141923')}">${escXml(line)}</text>`);
      });
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}

/**
 * Export entire DeckCraft presentation to a real multi-page vector PDF Buffer.
 */
export async function exportDeckToPdfBuffer(deck) {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(deck.title || 'Presentation');
  pdfDoc.setCreator('ArtOffice DeckCraft');
  const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  for (const slide of deck.slides || []) {
    const page = pdfDoc.addPage([SLIDE_W, SLIDE_H]);
    page.drawRectangle({ x: 0, y: 0, width: SLIDE_W, height: SLIDE_H, color: hexToPdfRgb(slide.background, rgb(1, 1, 1)) });

    for (const el of slide.elements || []) {
      const x = Number(el.x) || 0;
      const w = Number(el.w) || 200;
      const h = Number(el.h) || 60;
      const pdfY = SLIDE_H - (Number(el.y) || 0) - h;

      if (el.type === 'shape') {
        page.drawRectangle({
          x, y: pdfY, width: w, height: h,
          color: hexToPdfRgb(el.fill, rgb(0.91, 0.94, 1)),
          borderColor: hexToPdfRgb(el.stroke, rgb(0.11, 0.37, 0.84)),
          borderWidth: 1.5
        });
        if (el.text) {
          const fs = Math.min(28, Number(el.fontSize) || 15);
          String(el.text).split('\n').forEach((line, i) => {
            page.drawText(toWinAnsiSafe(line), {
              x: x + 14, y: pdfY + h - 28 - i * (fs * 1.35),
              size: fs, font: el.bold ? fontBold : fontReg, color: hexToPdfRgb(el.color)
            });
          });
        }
      } else if (el.type === 'chart') {
        page.drawRectangle({ x, y: pdfY, width: w, height: h, color: rgb(1, 1, 1), borderColor: rgb(0.81, 0.84, 0.89), borderWidth: 1 });
        if (el.title) {
          page.drawText(toWinAnsiSafe(el.title), { x: x + 14, y: pdfY + h - 24, size: 15, font: fontBold, color: rgb(0.08, 0.1, 0.14) });
        }
        const labels = el.labels || [], values = el.values || [];
        const maxV = Math.max(1, ...values.map(Number));
        const plotW = w - 60, plotH = h - 75;
        const step = plotW / Math.max(1, labels.length);
        const barW = Math.max(18, step * 0.5);
        labels.forEach((lbl, idx) => {
          const val = Number(values[idx]) || 0;
          const bh = (val / maxV) * plotH;
          const bx = x + 36 + idx * step + (step - barW) / 2;
          page.drawRectangle({ x: bx, y: pdfY + 30, width: barW, height: bh, color: hexToPdfRgb(el.color, rgb(0.11, 0.37, 0.84)) });
          page.drawText(toWinAnsiSafe(lbl), { x: bx, y: pdfY + 12, size: 11, font: fontReg, color: rgb(0.29, 0.33, 0.41) });
        });
      } else if (el.type === 'table' && Array.isArray(el.rows)) {
        const cols = Math.max(1, ...el.rows.map(r => r.length));
        const cw = w / cols, rh = h / Math.max(1, el.rows.length);
        el.rows.forEach((row, rIdx) => {
          row.forEach((cell, cIdx) => {
            const cy = pdfY + h - (rIdx + 1) * rh;
            page.drawRectangle({
              x: x + cIdx * cw, y: cy, width: cw, height: rh,
              color: rIdx === 0 ? rgb(0.93, 0.95, 0.97) : rgb(1, 1, 1),
              borderColor: rgb(0.81, 0.84, 0.89), borderWidth: 0.7
            });
            page.drawText(toWinAnsiSafe(cell), { x: x + cIdx * cw + 6, y: cy + rh / 2 - 4, size: 12, font: rIdx === 0 ? fontBold : fontReg, color: rgb(0.08, 0.1, 0.14) });
          });
        });
      } else {
        const fs = Math.min(54, Number(el.fontSize) || 20);
        String(el.text || '').split('\n').forEach((line, i) => {
          page.drawText(toWinAnsiSafe(line), {
            x, y: pdfY + h - fs - i * (fs * 1.35),
            size: fs, font: el.bold ? fontBold : fontReg, color: hexToPdfRgb(el.color)
          });
        });
      }
    }
  }

  return Buffer.from(await pdfDoc.save());
}
