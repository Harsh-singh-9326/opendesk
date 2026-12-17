// ArtOffice PDFCraft Editor Module — Complete PDF Viewer & Manipulation Workspace
// Real PDF rendering (pdfjs-dist canvas + selectable text layer), Search, Page Organization
// (Merge, Split, Reorder, Delete, Rotate, Extract, Insert, Compress), Annotations
// (Highlight, Comment, Text, Signature), AcroForm Filling, Document-to-PDF Conversion,
// and Authenticated Password Protection / Authorized Unlock.

export function mountPdfEditor(container, { doc, api, onDirty, onStatus, notify, openModal }) {
  const state = {
    title: doc.title || 'Document.pdf',
    base64: doc.base64 || '',
    encrypted: Boolean(doc.encrypted),
    pageCount: doc.pageCount || 1,
    currentPage: 1,
    zoom: 1.25,
    formFields: doc.formFields || [],
    extractedTextByPage: {},
    searchMatches: []
  };

  let pdfjsLib = null;
  let pdfJsDoc = null;

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;height:100%;width:100%;overflow:hidden;">
      <div class="ao-ribbon" data-pdf-ribbon>
        <div class="ao-ribbon-group">
          <button class="ao-btn-icon" data-act="prevPage" title="Previous Page">◀</button>
          <span data-pdf-page-ind style="font-size:12.5px;min-width:74px;text-align:center;">Page 1 / 1</span>
          <button class="ao-btn-icon" data-act="nextPage" title="Next Page">▶</button>
          <button class="ao-btn-icon" data-act="zoomOut" title="Zoom Out">−</button>
          <span data-pdf-zoom-ind style="font-size:12px;min-width:44px;text-align:center;">125%</span>
          <button class="ao-btn-icon" data-act="zoomIn" title="Zoom In">+</button>
        </div>
        <div class="ao-ribbon-group">
          <input class="ao-input" data-pdf-search placeholder="Search PDF text..." style="width:145px;">
          <button class="ao-btn" data-act="doSearch">Find</button>
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn" data-act="merge">Merge PDF</button>
          <button class="ao-btn" data-act="split">Split / Extract</button>
          <button class="ao-btn" data-act="insertBlank">+ Blank Page</button>
          <button class="ao-btn" data-act="rotate">Rotate 90°</button>
          <button class="ao-btn" data-act="moveUp">Move ↑</button>
          <button class="ao-btn" data-act="moveDown">Move ↓</button>
          <button class="ao-btn" data-act="deletePage">Delete Page</button>
          <button class="ao-btn" data-act="compress">Compress</button>
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn" data-act="highlight">Highlight</button>
          <button class="ao-btn" data-act="comment">Comment</button>
          <button class="ao-btn" data-act="signature">Signature</button>
          <button class="ao-btn" data-act="convertToPdf">Convert to PDF</button>
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn" data-act="protect">Protect</button>
          <button class="ao-btn" data-act="unlock">Unlock</button>
          <button class="ao-btn" data-act="print">Print</button>
          <button class="ao-btn ao-btn-primary" data-act="exportPdf">Download PDF</button>
        </div>
      </div>

      <div style="flex:1;display:flex;min-height:0;overflow:hidden;">
        <div data-pdf-pages style="width:170px;background:var(--ao-bg-sidebar);border-right:1px solid var(--ao-border-subtle);overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:6px;flex-shrink:0;"></div>

        <div data-pdf-viewport style="flex:1;background:var(--ao-bg-canvas);overflow:auto;display:flex;flex-direction:column;align-items:center;padding:20px;gap:14px;">
          <div data-pdf-locked style="display:none;" class="ao-card">
            <h3 style="margin:0 0 8px;">Password-Protected PDF</h3>
            <p style="margin:0 0 12px;color:var(--ao-text-secondary);">Enter the authorized password to decrypt and open this document.</p>
            <div class="ao-row">
              <input type="password" class="ao-input ao-input-lg" data-unlock-pass placeholder="Password">
              <button class="ao-btn ao-btn-primary" data-act="submitUnlock">Unlock PDF</button>
            </div>
          </div>
          <div data-pdf-canvas-wrap style="position:relative;background:#fff;box-shadow:var(--ao-shadow-page);">
            <canvas data-pdf-canvas style="display:block;"></canvas>
          </div>
          <div data-pdf-text-box style="max-width:760px;width:100%;background:var(--ao-bg-surface);border:1px solid var(--ao-border-subtle);border-radius:6px;padding:10px 12px;font-size:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <strong style="color:var(--ao-text-secondary);">Extracted Page Text (Selectable &amp; Copyable)</strong>
              <button class="ao-btn" data-act="copyPageText" style="height:24px;font-size:11.5px;">Copy Text</button>
            </div>
            <div data-pdf-text style="white-space:pre-wrap;max-height:110px;overflow-y:auto;user-select:text;color:var(--ao-text-primary);"></div>
          </div>
        </div>

        <div data-pdf-forms style="width:240px;background:var(--ao-bg-sidebar);border-left:1px solid var(--ao-border-subtle);padding:12px;overflow-y:auto;display:none;flex-direction:column;gap:10px;flex-shrink:0;"></div>
      </div>
    </div>
    <input type="file" accept=".pdf" data-pdf-merge-input style="display:none;">
    <input type="file" accept=".txt,.png,.jpg,.jpeg,.docx" data-pdf-conv-input style="display:none;">
  `;

  const canvas = container.querySelector('[data-pdf-canvas]');
  const canvasWrap = container.querySelector('[data-pdf-canvas-wrap]');
  const lockedBox = container.querySelector('[data-pdf-locked]');
  const pagesList = container.querySelector('[data-pdf-pages]');
  const pageInd = container.querySelector('[data-pdf-page-ind]');
  const zoomInd = container.querySelector('[data-pdf-zoom-ind]');
  const textEl = container.querySelector('[data-pdf-text]');
  const textBox = container.querySelector('[data-pdf-text-box]');
  const formsPane = container.querySelector('[data-pdf-forms]');
  const mergeInput = container.querySelector('[data-pdf-merge-input]');
  const convInput = container.querySelector('[data-pdf-conv-input]');

  async function ensurePdfJs() {
    if (pdfjsLib) return pdfjsLib;
    const mod = await import('/vendor/pdfjs/pdf.min.mjs');
    mod.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
    pdfjsLib = mod;
    return mod;
  }

  function base64ToUint8(b64) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function loadPdfFromBase64(b64) {
    state.base64 = b64;
    const info = await api.post('/api/pdf/inspect', { base64: b64 });
    state.encrypted = Boolean(info.encrypted);
    state.pageCount = info.pageCount || 0;
    state.formFields = info.formFields || [];

    if (state.encrypted) {
      lockedBox.style.display = 'block';
      canvasWrap.style.display = 'none';
      textBox.style.display = 'none';
      formsPane.style.display = 'none';
      pagesList.innerHTML = '<div style="font-size:12px;color:var(--ao-text-muted);">Encrypted PDF</div>';
      onStatus('PDF is password-protected (AES-256-GCM)');
      return;
    }

    lockedBox.style.display = 'none';
    canvasWrap.style.display = 'block';
    textBox.style.display = 'block';
    state.currentPage = Math.max(1, Math.min(state.currentPage, state.pageCount));

    const lib = await ensurePdfJs();
    pdfJsDoc = await lib.getDocument({ data: base64ToUint8(b64) }).promise;
    state.pageCount = pdfJsDoc.numPages;
    state.extractedTextByPage = {};

    renderSidebar();
    renderFormsPane();
    await renderPage();
  }

  function renderSidebar() {
    pagesList.innerHTML = Array.from({ length: state.pageCount }, (_, i) => {
      const pNum = i + 1;
      const active = pNum === state.currentPage;
      return `<button class="ao-btn ${active ? 'ao-btn-primary' : ''}" data-goto-page="${pNum}" style="justify-content:flex-start;">Page ${pNum}</button>`;
    }).join('');
  }

  function renderFormsPane() {
    if (!state.formFields || state.formFields.length === 0) {
      formsPane.style.display = 'none';
      return;
    }
    formsPane.style.display = 'flex';
    formsPane.innerHTML = `
      <strong style="font-size:13px;">Interactive Form Fields</strong>
      ${state.formFields.map(f => {
        if (f.type === 'checkbox') {
          return `<label class="ao-row" style="font-size:12.5px;"><input type="checkbox" data-form-field="${f.name}" ${f.value ? 'checked' : ''}> ${f.name}</label>`;
        }
        return `<div class="ao-field"><label>${f.name}</label><input class="ao-input" data-form-field="${f.name}" value="${String(f.value || '').replace(/"/g, '&quot;')}"></div>`;
      }).join('')}
      <button class="ao-btn ao-btn-primary" data-act="applyForm">Apply Form Values</button>
    `;
  }

  async function renderPage() {
    if (!pdfJsDoc) return;
    const page = await pdfJsDoc.getPage(state.currentPage);
    const viewport = page.getViewport({ scale: state.zoom });
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport }).promise;

    const textContent = await page.getTextContent();
    const pageText = textContent.items.map(it => it.str).join(' ');
    state.extractedTextByPage[state.currentPage] = pageText;
    textEl.textContent = pageText || '(No selectable text on this page)';

    pageInd.textContent = `Page ${state.currentPage} / ${state.pageCount}`;
    zoomInd.textContent = `${Math.round(state.zoom * 100)}%`;
    renderSidebar();
    onStatus(`${state.title} · Page ${state.currentPage} of ${state.pageCount} · ${Math.round(state.zoom * 100)}% · ${state.formFields.length} form field(s)`);
  }

  async function mutatePdf(endpoint, payload, successMsg) {
    try {
      const res = await api.post(endpoint, { base64: state.base64, ...payload });
      if (res.base64) {
        await loadPdfFromBase64(res.base64);
        onDirty();
        if (successMsg) notify(successMsg, 'success');
      }
      return res;
    } catch (err) {
      notify(err.message || 'PDF operation failed.', 'error');
    }
  }

  pagesList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-goto-page]');
    if (!btn) return;
    state.currentPage = Number(btn.dataset.gotoPage);
    renderPage();
  });

  container.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;

    if (act === 'prevPage' && state.currentPage > 1) { state.currentPage--; await renderPage(); }
    else if (act === 'nextPage' && state.currentPage < state.pageCount) { state.currentPage++; await renderPage(); }
    else if (act === 'zoomIn') { state.zoom = Math.min(3, state.zoom + 0.25); await renderPage(); }
    else if (act === 'zoomOut') { state.zoom = Math.max(0.5, state.zoom - 0.25); await renderPage(); }
    else if (act === 'copyPageText') {
      await navigator.clipboard.writeText(state.extractedTextByPage[state.currentPage] || '');
      notify('Page text copied to clipboard.', 'success');
    } else if (act === 'doSearch') {
      const q = container.querySelector('[data-pdf-search]').value.trim().toLowerCase();
      if (!q || !pdfJsDoc) return;
      const hits = [];
      for (let p = 1; p <= state.pageCount; p++) {
        if (!state.extractedTextByPage[p]) {
          const pg = await pdfJsDoc.getPage(p);
          const tc = await pg.getTextContent();
          state.extractedTextByPage[p] = tc.items.map(i => i.str).join(' ');
        }
        if (state.extractedTextByPage[p].toLowerCase().includes(q)) hits.push(p);
      }
      if (hits.length === 0) notify(`No matches found for "${q}".`, 'info');
      else {
        state.currentPage = hits[0];
        await renderPage();
        notify(`Found "${q}" on page(s): ${hits.join(', ')}.`, 'success');
      }
    } else if (act === 'merge') {
      mergeInput.click();
    } else if (act === 'convertToPdf') {
      convInput.click();
    } else if (act === 'insertBlank') {
      await mutatePdf('/api/pdf/insert', { insertAtIndex: state.currentPage }, 'Inserted blank page.');
    } else if (act === 'rotate') {
      await mutatePdf('/api/pdf/rotate', { pageIndices: [state.currentPage - 1], deltaDegrees: 90 }, `Rotated page ${state.currentPage} by 90°.`);
    } else if (act === 'deletePage') {
      if (state.pageCount <= 1) { notify('Cannot delete the only page.', 'warning'); return; }
      await mutatePdf('/api/pdf/delete', { pageIndices: [state.currentPage - 1] }, `Deleted page ${state.currentPage}.`);
    } else if (act === 'moveUp' && state.currentPage > 1) {
      const order = Array.from({ length: state.pageCount }, (_, i) => i);
      const i = state.currentPage - 1;
      [order[i - 1], order[i]] = [order[i], order[i - 1]];
      state.currentPage--;
      await mutatePdf('/api/pdf/reorder', { newOrder: order }, 'Moved page up.');
    } else if (act === 'moveDown' && state.currentPage < state.pageCount) {
      const order = Array.from({ length: state.pageCount }, (_, i) => i);
      const i = state.currentPage - 1;
      [order[i + 1], order[i]] = [order[i], order[i + 1]];
      state.currentPage++;
      await mutatePdf('/api/pdf/reorder', { newOrder: order }, 'Moved page down.');
    } else if (act === 'split') {
      openModal({
        title: 'Extract / Split Pages',
        bodyHtml: `<div class="ao-field"><label>Page Numbers to Extract (1-based, comma-separated, e.g. 1,2)</label><input class="ao-input" id="pdf-ext-p" value="${state.currentPage}"></div>`,
        confirmLabel: 'Extract as New PDF',
        onConfirm: async (m) => {
          const indices = m.querySelector('#pdf-ext-p').value.split(',').map(s => Number(s.trim()) - 1).filter(n => !Number.isNaN(n));
          const res = await api.post('/api/pdf/extract', { base64: state.base64, pageIndices: indices });
          if (res.base64) {
            api.triggerBase64Download(res.base64, `${state.title.replace(/\.pdf$/i, '')}-extracted.pdf`, 'application/pdf');
            notify(`Extracted ${indices.length} page(s).`, 'success');
          }
        }
      });
    } else if (act === 'compress') {
      const prevLen = state.base64.length;
      const res = await mutatePdf('/api/pdf/compress', {}, null);
      if (res?.base64) {
        const delta = Math.round(((prevLen - res.base64.length) / Math.max(1, prevLen)) * 100);
        notify(`PDF optimized (${delta >= 0 ? `${delta}% smaller` : 'rebuilt cleanly'}).`, 'success');
      }
    } else if (act === 'highlight' || act === 'comment' || act === 'signature') {
      openModal({
        title: act === 'highlight' ? 'Add Highlight' : (act === 'comment' ? 'Add Comment' : 'Add Signature'),
        bodyHtml: `
          ${act !== 'highlight' ? `<div class="ao-field"><label>${act === 'signature' ? 'Signature Name' : 'Comment Text'}</label><input class="ao-input" id="pdf-an-txt" value="${act === 'signature' ? 'Alex Morgan' : 'Review note'}"></div>` : ''}
          <div class="ao-row">
            <div class="ao-field" style="flex:1;"><label>X (pt)</label><input class="ao-input" type="number" id="pdf-an-x" value="72"></div>
            <div class="ao-field" style="flex:1;"><label>Y from top (pt)</label><input class="ao-input" type="number" id="pdf-an-y" value="140"></div>
          </div>`,
        confirmLabel: 'Embed into PDF',
        onConfirm: async (m) => {
          const ann = {
            type: act,
            pageIndex: state.currentPage - 1,
            x: Number(m.querySelector('#pdf-an-x').value) || 72,
            y: Number(m.querySelector('#pdf-an-y').value) || 140,
            text: m.querySelector('#pdf-an-txt')?.value || ''
          };
          await mutatePdf('/api/pdf/annotate', { annotations: [ann] }, `Added ${act} to page ${state.currentPage}.`);
        }
      });
    } else if (act === 'applyForm') {
      const values = {};
      formsPane.querySelectorAll('[data-form-field]').forEach(inp => {
        values[inp.dataset.formField] = inp.type === 'checkbox' ? inp.checked : inp.value;
      });
      await mutatePdf('/api/pdf/fill-form', { fieldValues: values }, 'Form fields saved into PDF.');
    } else if (act === 'protect') {
      openModal({
        title: 'Protect PDF with Password (AES-256-GCM)',
        bodyHtml: `<div class="ao-field"><label>Password (min 4 characters)</label><input type="password" class="ao-input ao-input-lg" id="pdf-prot-pw"></div>`,
        confirmLabel: 'Encrypt PDF',
        onConfirm: async (m) => {
          const pw = m.querySelector('#pdf-prot-pw').value;
          await mutatePdf('/api/pdf/protect', { password: pw }, 'PDF encrypted with password protection.');
        }
      });
    } else if (act === 'unlock' || act === 'submitUnlock') {
      if (act === 'submitUnlock') {
        const pw = container.querySelector('[data-unlock-pass]').value;
        await mutatePdf('/api/pdf/unlock', { password: pw }, 'Password verified — PDF unlocked.');
      } else {
        openModal({
          title: 'Remove Password Protection (Authorized)',
          bodyHtml: `<div class="ao-field"><label>Enter Current Authorized Password</label><input type="password" class="ao-input ao-input-lg" id="pdf-un-pw"></div>`,
          confirmLabel: 'Verify & Remove Protection',
          onConfirm: async (m) => {
            await mutatePdf('/api/pdf/unlock', { password: m.querySelector('#pdf-un-pw').value }, 'Protection removed after credential verification.');
          }
        });
      }
    } else if (act === 'print') {
      if (state.encrypted) { notify('Unlock the PDF before printing.', 'warning'); return; }
      const url = URL.createObjectURL(new Blob([base64ToUint8(state.base64)], { type: 'application/pdf' }));
      const w = window.open(url, '_blank');
      if (w) setTimeout(() => w.print(), 500);
    } else if (act === 'exportPdf') {
      api.triggerBase64Download(state.base64, state.title, 'application/pdf');
    }
  });

  mergeInput.addEventListener('change', () => {
    const file = mergeInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const b64 = String(reader.result).split(',')[1];
      await mutatePdf('/api/pdf/merge', { otherBase64: b64 }, `Merged "${file.name}" into current PDF.`);
    };
    reader.readAsDataURL(file);
    mergeInput.value = '';
  });

  convInput.addEventListener('change', () => {
    const file = convInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const b64 = String(reader.result).split(',')[1];
      await mutatePdf('/api/pdf/convert-to-pdf', { fileName: file.name, fileBase64: b64 }, `Converted "${file.name}" to PDF.`);
    };
    reader.readAsDataURL(file);
    convInput.value = '';
  });

  if (state.base64) {
    loadPdfFromBase64(state.base64).catch(err => notify(err.message, 'error'));
  }

  return {
    getDocument() { return { title: state.title, base64: state.base64, encrypted: state.encrypted }; },
    handleShortcut() { return false; },
    destroy() {}
  };
}
