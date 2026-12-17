#!/usr/bin/env node
// ArtOffice Performance & Responsiveness Benchmarks
import { performance } from 'node:perf_hooks';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createDesktopServer } from '../../apps/desktop/server/index.js';
import { buildDocxBuffer, parseDocxBuffer } from '../../packages/formats/docx.js';
import { evaluateWorkbook } from '../../packages/formats/formulas.js';
import { buildXlsxBuffer, parseXlsxBuffer } from '../../packages/formats/xlsx.js';
import { buildPptxBuffer, parsePptxBuffer } from '../../packages/formats/pptx.js';
import { createBlankOrFormPdf, mergePdfs, compressPdf } from '../../packages/formats/pdf.js';

async function measure(name, fn) {
  const t0 = performance.now();
  const res = await fn();
  const ms = Number((performance.now() - t0).toFixed(2));
  return { benchmark: name, ms, detail: res };
}

const results = [];

// 1. Cold Desktop Server Startup
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ao-perf-'));
try {
  results.push(await measure('Desktop Server Cold Startup', async () => {
    const srv = await createDesktopServer({ port: 0, dataDir: tmp });
    await srv.close();
    return 'bound + closed cleanly';
  }));

  // 2. 10,000-cell Spreadsheet Formula Evaluation
  const cells = {};
  for (let r = 1; r <= 5000; r++) {
    cells[`A${r}`] = { v: r };
    cells[`B${r}`] = { f: `=A${r}*2+1` };
  }
  cells.C1 = { f: '=SUM(B1:B5000)' };
  const bigWb = { title: 'Perf10k', activeSheet: 0, sheets: [{ name: 'Data', cells }] };

  results.push(await measure('GridCraft 10,000-Cell Formula Eval', async () => {
    const { computed } = evaluateWorkbook(bigWb);
    return `SUM=${computed[0].C1}`;
  }));

  // 3. Large Document DOCX Build + Parse (200 paragraphs)
  const bigHtml = Array.from({ length: 200 }, (_, i) => `<p>Paragraph ${i + 1}: Enterprise office suite reliability benchmark content.</p>`).join('');
  results.push(await measure('WordCraft 200-Paragraph DOCX Round-Trip', async () => {
    const buf = buildDocxBuffer({ title: 'LargeDoc', html: bigHtml });
    parseDocxBuffer(buf);
    return `${buf.length} bytes`;
  }));

  // 4. 500-Row XLSX Build + Parse
  const smallCells = {};
  for (let r = 1; r <= 500; r++) {
    smallCells[`A${r}`] = { v: `Item ${r}` };
    smallCells[`B${r}`] = { v: r * 10 };
  }
  results.push(await measure('GridCraft 1,000-Cell XLSX Round-Trip', async () => {
    const buf = buildXlsxBuffer({ title: 'S500', activeSheet: 0, sheets: [{ name: 'Sheet1', cells: smallCells }] });
    parseXlsxBuffer(buf);
    return `${buf.length} bytes`;
  }));

  // 5. 20-Slide PPTX Build + Parse
  const slides = Array.from({ length: 20 }, (_, i) => ({
    id: `s${i + 1}`, background: '#ffffff', notes: `Speaker notes ${i + 1}`,
    elements: [{ id: `e${i}`, type: 'text', x: 60, y: 60, w: 700, h: 80, text: `Slide ${i + 1} Overview`, fontSize: 32, bold: true }]
  }));
  results.push(await measure('DeckCraft 20-Slide PPTX Round-Trip', async () => {
    const buf = buildPptxBuffer({ title: 'Deck20', slides });
    parsePptxBuffer(buf);
    return `${buf.length} bytes`;
  }));

  // 6. 20-Page PDF Merge & Compress
  const pageBuf = await createBlankOrFormPdf({ title: 'Bench Page', text: 'PDF benchmark page content' });
  results.push(await measure('PDFCraft 20-Page Merge + Compress', async () => {
    const merged = await mergePdfs(Array.from({ length: 20 }, () => pageBuf));
    const comp = await compressPdf(merged);
    return `${merged.length} -> ${comp.length} bytes`;
  }));

  console.table(results);
} finally {
  await fs.rm(tmp, { recursive: true, force: true });
}
