import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDesktopServer } from '../../apps/desktop/server/index.js';

describe('Unified Desktop Server Integration & Round-Trip Workflows', () => {
  it('enforces session auth, discovers Craft sources, and saves/reopens DOCX, XLSX, PPTX & PDF end-to-end', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ao-int-'));
    const srv = await createDesktopServer({ port: 0, dataDir: path.join(tmp, 'data') });

    const api = async (route, body = null) => {
      const res = await fetch(`${srv.url}${route}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-artoffice-token': srv.sessionToken, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined
      });
      return { status: res.status, data: await res.json() };
    };

    try {
      // 1. Unauthorized call rejected
      const unauth = await fetch(`${srv.url}/api/bootstrap`);
      assert.equal(unauth.status, 401);

      // 2. Bootstrap returns product config, templates, privacy defaults & Craft source discovery
      const boot = await api('/api/bootstrap');
      assert.equal(boot.status, 200);
      assert.equal(boot.data.product.productName, 'ArtOffice');
      assert.equal(boot.data.settings.telemetryEnabled, false);
      assert.equal(boot.data.settings.cloudBackup.enabled, false);
      assert.equal(typeof boot.data.engines.word.upstreamSourcePresent, 'boolean');
      assert.equal(typeof boot.data.engines.grid.upstreamSourcePresent, 'boolean');
      assert.equal(typeof boot.data.engines.deck.upstreamSourcePresent, 'boolean');
      assert.equal(typeof boot.data.engines.pdf.upstreamSourcePresent, 'boolean');

      // 3. WordCraft save & reopen round-trip + version history
      const docxPath = path.join(tmp, 'memo.docx');
      const saveWord = await api('/api/file/save', {
        filePath: docxPath,
        moduleType: 'word',
        doc: { title: 'Memo', html: '<h1>Hello ArtOffice</h1><p>Saved via desktop API.</p>' }
      });
      assert.equal(saveWord.data.saved, true);
      const openWord = await api('/api/file/open-path', { filePath: docxPath });
      assert.equal(openWord.data.moduleType, 'word');
      assert.match(openWord.data.doc.html, /Hello ArtOffice/);

      const hist = await api('/api/file/versions', { filePath: docxPath });
      assert.equal(hist.data.versions.length, 1);

      // 4. GridCraft save & reopen round-trip
      const xlsxPath = path.join(tmp, 'sheet.xlsx');
      await api('/api/file/save', {
        filePath: xlsxPath,
        moduleType: 'grid',
        doc: { title: 'Sheet', activeSheet: 0, sheets: [{ name: 'Q1', cells: { A1: { v: 10 }, A2: { v: 20 }, A3: { f: '=SUM(A1:A2)' } } }] }
      });
      const openGrid = await api('/api/file/open-path', { filePath: xlsxPath });
      assert.equal(openGrid.data.doc.sheets[0].cells.A3.f, '=SUM(A1:A2)');

      // 5. DeckCraft save, reopen & SVG export
      const pptxPath = path.join(tmp, 'deck.pptx');
      const deckDoc = { title: 'Briefing', slides: [{ id: 's1', background: '#ffffff', notes: 'Say hello', elements: [{ id: 'e1', type: 'text', x: 50, y: 50, w: 400, h: 60, text: 'Slide One' }] }] };
      await api('/api/file/save', { filePath: pptxPath, moduleType: 'deck', doc: deckDoc });
      const openDeck = await api('/api/file/open-path', { filePath: pptxPath });
      assert.equal(openDeck.data.doc.slides[0].notes, 'Say hello');
      const svgExp = await api('/api/deck/export-svg', { slide: deckDoc.slides[0] });
      assert.match(Buffer.from(svgExp.data.base64, 'base64').toString('utf8'), /<svg/);

      // 6. PDFCraft create, rotate, protect & unlock
      const newPdf = await api('/api/pdf/new', { title: 'Spec', text: 'PDF body' });
      const rot = await api('/api/pdf/rotate', { base64: newPdf.data.base64, pageIndices: [0], deltaDegrees: 90 });
      const prot = await api('/api/pdf/protect', { base64: rot.data.base64, password: 'PassWord1!' });
      const badUnlock = await api('/api/pdf/unlock', { base64: prot.data.base64, password: 'Wrong' });
      assert.equal(badUnlock.status, 400);
      const goodUnlock = await api('/api/pdf/unlock', { base64: prot.data.base64, password: 'PassWord1!' });
      assert.equal(goodUnlock.status, 200);

      // 7. Recent files & pinning
      await api('/api/recent/pin', { filePath: docxPath });
      const bootAfter = await api('/api/bootstrap');
      assert.equal(bootAfter.data.recent.find(r => r.filePath === docxPath).pinned, true);
    } finally {
      await srv.close();
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
