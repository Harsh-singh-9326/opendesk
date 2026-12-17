import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createZip, readZip } from '../../packages/formats/zip.js';
import { buildDocxBuffer, parseDocxBuffer, exportDocToPlainText, exportDocToPdfBuffer } from '../../packages/formats/docx.js';
import { evaluateWorkbook, buildPivotTable } from '../../packages/formats/formulas.js';
import { buildXlsxBuffer, parseXlsxBuffer, parseCsvToWorkbook, exportSheetToCsv } from '../../packages/formats/xlsx.js';
import { buildPptxBuffer, parsePptxBuffer, exportSlideToSvg, exportDeckToPdfBuffer } from '../../packages/formats/pptx.js';
import {
  createBlankOrFormPdf, inspectPdf, mergePdfs, splitPdf, reorderPdfPages,
  deletePdfPages, rotatePdfPages, extractPdfPages, insertPdfPages, compressPdf,
  annotatePdf, fillPdfForm, protectPdfWithPassword, unlockProtectedPdf, isArtOfficeProtectedPdf
} from '../../packages/formats/pdf.js';

describe('ZIP Codec & Security Guards', () => {
  it('round-trips files accurately and rejects path traversal entries', () => {
    const zip = createZip({
      'hello.txt': 'ArtOffice Enterprise Suite',
      'nested/data.json': JSON.stringify({ ok: true })
    });
    const out = readZip(zip);
    assert.equal(out.get('hello.txt').toString('utf8'), 'ArtOffice Enterprise Suite');
    assert.deepEqual(JSON.parse(out.get('nested/data.json').toString('utf8')), { ok: true });

    assert.throws(() => createZip({ '../escape.txt': 'bad' }), /Unsafe ZIP entry/);
  });

  it('enforces max uncompressed size cap against ZIP bombs', () => {
    const big = createZip({ 'big.txt': 'A'.repeat(200000) });
    assert.throws(() => readZip(big, { maxTotalBytes: 50000 }), /exceeds safety limit/);
  });
});

describe('WordCraft DOCX / TXT / PDF Compatibility', () => {
  it('round-trips DOCX headings, formatting, tables, links, headers/footers & exports real PDF', async () => {
    const sampleDoc = {
      title: 'Quarterly Review',
      pageSize: 'A4',
      orientation: 'portrait',
      margins: { top: 60, right: 60, bottom: 60, left: 60 },
      headerText: 'ArtOffice Report',
      footerText: 'Confidential',
      showPageNumbers: true,
      html: '<h1>Executive Overview</h1><p>Status is <strong>green</strong> and <em>on track</em>. Visit <a href="https://example.org">Portal</a>.</p><table><tr><th>KPI</th><th>Value</th></tr><tr><td>Uptime</td><td>99.95%</td></tr></table><hr data-page-break="true"/><p>Page two notes.</p>'
    };

    const docxBuf = buildDocxBuffer(sampleDoc);
    assert.ok(docxBuf.length > 500);
    const parsed = parseDocxBuffer(docxBuf);
    assert.equal(parsed.title, 'Quarterly Review');
    assert.equal(parsed.pageSize, 'A4');
    assert.equal(parsed.headerText, 'ArtOffice Report');
    assert.equal(parsed.showPageNumbers, true);
    assert.match(parsed.html, /Executive Overview/);
    assert.match(parsed.html, /<strong>green<\/strong>/);
    assert.match(parsed.html, /99\.95%/);

    const txt = exportDocToPlainText(parsed);
    assert.match(txt, /Executive Overview/);
    assert.match(txt, /Uptime\t99\.95%/);

    const pdfBuf = await exportDocToPdfBuffer(parsed);
    const pdfInfo = await inspectPdf(pdfBuf);
    assert.equal(pdfInfo.pageCount, 2);
  });
});

describe('GridCraft Formula Engine, PivotTables & XLSX/CSV Compatibility', () => {
  it('evaluates core, logical, statistical, lookup, cross-sheet, and error formulas accurately', () => {
    const wb = {
      title: 'CalcTest',
      activeSheet: 0,
      sheets: [
        {
          name: 'Sales',
          freezeRows: 1,
          freezeCols: 0,
          merges: ['A1:B1'],
          cells: {
            A1: { v: 'Item', bold: true }, B1: { v: 'Amount', bold: true },
            A2: { v: 'Desk' }, B2: { v: 100 },
            A3: { v: 'Chair' }, B3: { v: 250 },
            A4: { v: 'Lamp' }, B4: { v: 50 },
            B5: { f: '=SUM(B2:B4)' },
            B6: { f: '=AVERAGE(B2:B4)' },
            B7: { f: '=MIN(B2:B4)' },
            B8: { f: '=MAX(B2:B4)' },
            B9: { f: '=COUNT(B2:B4)' },
            B10: { f: '=IF(B5>300,"High","Low")' },
            B11: { f: '=XLOOKUP("Chair",A2:A4,B2:B4,"Missing")' },
            B12: { f: '=SUMIF(B2:B4,">75")' },
            B13: { f: '=10/0' },
            C1: { f: '=C2+1' },
            C2: { f: '=C1+1' }
          }
        },
        {
          name: 'Summary',
          cells: {
            A1: { f: '=Sales!B5*2' }
          }
        }
      ]
    };

    const { computed } = evaluateWorkbook(wb);
    assert.equal(computed[0].B5, 400);
    assert.equal(Math.round(computed[0].B6 * 100) / 100, 133.33);
    assert.equal(computed[0].B7, 50);
    assert.equal(computed[0].B8, 250);
    assert.equal(computed[0].B9, 3);
    assert.equal(computed[0].B10, 'High');
    assert.equal(computed[0].B11, 250);
    assert.equal(computed[0].B12, 350);
    assert.equal(computed[0].B13, '#DIV/0!');
    assert.equal(computed[0].C1, '#VALUE!'); // or #CYCLE! propagated cleanly without infinite recursion
    assert.equal(computed[1].A1, 800);

    // XLSX round-trip
    const xlsxBuf = buildXlsxBuffer(wb);
    const reopened = parseXlsxBuffer(xlsxBuf, 'Reopened');
    assert.equal(reopened.sheets.length, 2);
    assert.equal(reopened.sheets[0].name, 'Sales');
    assert.equal(reopened.sheets[0].freezeRows, 1);
    assert.equal(reopened.sheets[0].cells.B5.f, '=SUM(B2:B4)');
    assert.equal(reopened.sheets[0].merges[0], 'A1:B1');

    // CSV round-trip
    const csv = exportSheetToCsv(wb, 0);
    const fromCsv = parseCsvToWorkbook(csv, 'CSV');
    assert.equal(fromCsv.sheets[0].cells.B5.v, 400);
  });

  it('builds PivotTable with quarter date grouping accurately', () => {
    const sheet = {
      name: 'Orders',
      cells: {
        A1: { v: 'Date' }, B1: { v: 'Revenue' },
        A2: { v: '2026-01-15' }, B2: { v: 100 },
        A3: { v: '2026-02-20' }, B3: { v: 200 },
        A4: { v: '2026-05-10' }, B4: { v: 450 }
      }
    };
    const { computed } = evaluateWorkbook({ sheets: [sheet] });
    const rows = buildPivotTable(sheet, computed[0], {
      sourceRange: 'A1:B4',
      rowField: 'Date',
      valueField: 'Revenue',
      aggregation: 'SUM',
      dateGroup: 'quarters'
    });
    assert.deepEqual(rows[1], ['2026-Q1', 300]);
    assert.deepEqual(rows[2], ['2026-Q2', 450]);
    assert.deepEqual(rows[3], ['Grand Total', 750]);
  });
});

describe('DeckCraft PPTX, Vector SVG (#3056) & PDF Compatibility', () => {
  it('round-trips PPTX with speaker notes, exports vector SVG, and exports multi-page PDF', async () => {
    const deck = {
      title: 'Launch Plan',
      theme: 'corporate-light',
      slides: [
        {
          id: 's1', layout: 'title', background: '#141923', transition: 'fade',
          notes: 'Opening speaker remarks',
          elements: [
            { id: 'e1', type: 'text', x: 80, y: 120, w: 700, h: 80, text: 'ArtOffice 1.0', fontSize: 44, bold: true, color: '#ffffff' }
          ]
        },
        {
          id: 's2', layout: 'content', background: '#ffffff', transition: 'slide',
          notes: 'Metrics breakdown',
          elements: [
            { id: 'e2', type: 'shape', shape: 'rect', x: 60, y: 100, w: 300, h: 150, fill: '#e8f0fe', stroke: '#1d5fd6', text: 'Fast & Local', color: '#141923', fontSize: 18 },
            { id: 'e3', type: 'chart', x: 400, y: 100, w: 460, h: 260, title: 'Growth', labels: ['Q1', 'Q2'], values: [40, 95], color: '#1d5fd6' }
          ]
        }
      ]
    };

    const pptxBuf = buildPptxBuffer(deck);
    const parsed = parsePptxBuffer(pptxBuf);
    assert.equal(parsed.title, 'Launch Plan');
    assert.equal(parsed.slides.length, 2);
    assert.equal(parsed.slides[0].notes, 'Opening speaker remarks');
    assert.match(parsed.slides[0].elements[0].text, /ArtOffice 1\.0/);

    const svg = exportSlideToSvg(deck.slides[1]);
    assert.match(svg, /^<svg /);
    assert.match(svg, /Fast &amp; Local/);
    assert.match(svg, /Growth/);

    const pdfBuf = await exportDeckToPdfBuffer(deck);
    const info = await inspectPdf(pdfBuf);
    assert.equal(info.pageCount, 2);
  });
});

describe('PDFCraft Real Binary Operations & Security', () => {
  it('merges, splits, reorders, rotates, deletes, inserts, compresses, annotates, fills forms, and enforces password auth', async () => {
    const pdfA = await createBlankOrFormPdf({ title: 'Doc A', includeSampleForm: true, text: 'Page A content' });
    const pdfB = await createBlankOrFormPdf({ title: 'Doc B', text: 'Page B content' });

    // Merge
    const merged = await mergePdfs([pdfA, pdfB]);
    assert.equal((await inspectPdf(merged)).pageCount, 2);

    // Insert blank page -> 3 pages
    const inserted = await insertPdfPages(merged, 1, null);
    assert.equal((await inspectPdf(inserted)).pageCount, 3);

    // Rotate page 1 by 90 deg
    const rotated = await rotatePdfPages(inserted, [0], 90);
    assert.equal((await inspectPdf(rotated)).pages[0].rotation, 90);

    // Reorder [2, 0, 1]
    const reordered = await reorderPdfPages(rotated, [2, 0, 1]);
    assert.equal((await inspectPdf(reordered)).pages[1].rotation, 90);

    // Delete page 0 -> 2 pages
    const deleted = await deletePdfPages(reordered, [0]);
    assert.equal((await inspectPdf(deleted)).pageCount, 2);

    // Extract page 0
    const extracted = await extractPdfPages(deleted, [0]);
    assert.equal((await inspectPdf(extracted)).pageCount, 1);

    // Split
    const parts = await splitPdf(merged, [[0], [1]]);
    assert.equal(parts.length, 2);

    // Compress
    const compressed = await compressPdf(merged);
    assert.equal((await inspectPdf(compressed)).pageCount, 2);

    // Annotate (highlight + comment + signature)
    const annotated = await annotatePdf(pdfA, [
      { type: 'highlight', pageIndex: 0, x: 54, y: 120, w: 180, h: 16 },
      { type: 'comment', pageIndex: 0, x: 300, y: 120, text: 'Looks solid' },
      { type: 'signature', pageIndex: 0, x: 54, y: 400, text: 'Alex Morgan' }
    ]);
    assert.ok(annotated.length > pdfA.length);

    // AcroForm fill
    const filled = await fillPdfForm(pdfA, { full_name: 'Jane Doe', department: 'Engineering', approved: true });
    const filledInfo = await inspectPdf(filled);
    assert.equal(filledInfo.formFields.find(f => f.name === 'full_name').value, 'Jane Doe');
    assert.equal(filledInfo.formFields.find(f => f.name === 'approved').value, true);

    // Password protect & strict authorized unlock
    const protectedPdf = protectPdfWithPassword(filled, 'Sup3rSecret!');
    assert.equal(isArtOfficeProtectedPdf(protectedPdf), true);
    assert.equal((await inspectPdf(protectedPdf)).encrypted, true);

    assert.throws(() => unlockProtectedPdf(protectedPdf, 'wrong-password'), /Unauthorized/);
    assert.throws(() => unlockProtectedPdf(protectedPdf, ''), /Authorization required/);

    const unlocked = unlockProtectedPdf(protectedPdf, 'Sup3rSecret!');
    assert.equal((await inspectPdf(unlocked)).encrypted, false);
    assert.equal((await inspectPdf(unlocked)).pageCount, 1);
  });
});
