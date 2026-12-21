// ArtOffice WordCraft Editor Module — Full Paginated Document Editor
// Lazy-loaded on demand. Zero external dependencies, local-first, offline-capable.

const PAGE_DIMS_PX = {
  Letter: { w: 816, h: 1056 },
  A4: { w: 794, h: 1123 },
  Legal: { w: 816, h: 1344 },
  Executive: { w: 696, h: 1008 },
  A5: { w: 559, h: 794 },
  'Envelope #10': { w: 396, h: 912 },
  'Envelope DL': { w: 416, h: 832 }
};

export function mountWordEditor(container, { doc, api, onDirty, onStatus, notify, openModal }) {
  const state = {
    title: doc.title || 'Untitled Document',
    pageSize: doc.pageSize || 'Letter',
    customWidthPt: doc.customWidthPt || 612,
    customHeightPt: doc.customHeightPt || 792,
    orientation: doc.orientation || 'portrait',
    margins: { top: 72, right: 72, bottom: 72, left: 72, ...(doc.margins || {}) },
    headerText: doc.headerText || '',
    footerText: doc.footerText || '',
    showPageNumbers: Boolean(doc.showPageNumbers),
    html: doc.html || '<p></p>',
    spellcheck: true,
    zoom: 100,
    findOpen: false,
    undoStack: [doc.html || '<p></p>'],
    redoStack: []
  };

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;height:100%;width:100%;overflow:hidden;">
      <div class="ao-ribbon" data-wc-ribbon>
        <div class="ao-ribbon-group">
          <button class="ao-btn-icon" data-act="undo" title="Undo (Ctrl+Z)">↶</button>
          <button class="ao-btn-icon" data-act="redo" title="Redo (Ctrl+Y)">↷</button>
        </div>
        <div class="ao-ribbon-group">
          <select class="ao-select" data-act="block" title="Paragraph style">
            <option value="P">Normal</option>
            <option value="H1">Heading 1</option>
            <option value="H2">Heading 2</option>
            <option value="H3">Heading 3</option>
          </select>
          <select class="ao-select" data-act="fontName" title="Font family">
            <option value="Inter, Segoe UI, Arial, sans-serif">Inter / Sans</option>
            <option value="Georgia, Times New Roman, serif">Georgia / Serif</option>
            <option value="JetBrains Mono, Consolas, monospace">Monospace</option>
            <option value="Arial, Helvetica, sans-serif">Arial</option>
            <option value="Times New Roman, serif">Times New Roman</option>
          </select>
          <select class="ao-select" data-act="fontSize" title="Font size">
            <option value="2">10 pt</option>
            <option value="3" selected>12 pt</option>
            <option value="4">14 pt</option>
            <option value="5">18 pt</option>
            <option value="6">24 pt</option>
          </select>
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn-icon" data-cmd="bold" title="Bold (Ctrl+B)"><b>B</b></button>
          <button class="ao-btn-icon" data-cmd="italic" title="Italic (Ctrl+I)"><i>I</i></button>
          <button class="ao-btn-icon" data-cmd="underline" title="Underline (Ctrl+U)"><u>U</u></button>
          <button class="ao-btn-icon" data-cmd="strikeThrough" title="Strikethrough"><s>S</s></button>
          <input type="color" value="#141923" data-act="foreColor" title="Text color" style="width:24px;height:24px;border:none;background:none;cursor:pointer;padding:0;">
          <input type="color" value="#fff59d" data-act="hiliteColor" title="Highlight color" style="width:24px;height:24px;border:none;background:none;cursor:pointer;padding:0;">
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn-icon" data-cmd="justifyLeft" title="Align Left">≡</button>
          <button class="ao-btn-icon" data-cmd="justifyCenter" title="Align Center">≣</button>
          <button class="ao-btn-icon" data-cmd="justifyRight" title="Align Right">⫸</button>
          <button class="ao-btn-icon" data-cmd="insertUnorderedList" title="Bullets">•≡</button>
          <button class="ao-btn-icon" data-cmd="insertOrderedList" title="Numbering">1.</button>
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn" data-act="insertTable">Table</button>
          <button class="ao-btn" data-act="insertImage">Image</button>
          <button class="ao-btn" data-act="insertLink">Link</button>
          <button class="ao-btn" data-act="pageBreak">Page Break</button>
          <button class="ao-btn" data-act="pageSetup">Page Setup</button>
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn" data-act="toggleFind" title="Find & Replace (Ctrl+F)">Find</button>
          <button class="ao-btn" data-act="toggleSpell">Spell: On</button>
          <button class="ao-btn" data-act="print">Print</button>
          <button class="ao-btn" data-act="exportPdf">Export PDF</button>
          <button class="ao-btn" data-act="exportTxt">Export TXT</button>
        </div>
      </div>

      <div data-wc-findbar style="display:none;background:var(--ao-bg-subtle);border-bottom:1px solid var(--ao-border-subtle);padding:6px 14px;align-items:center;gap:8px;">
        <input class="ao-input" data-find-q placeholder="Find text..." style="width:180px;">
        <input class="ao-input" data-replace-q placeholder="Replace with..." style="width:180px;">
        <button class="ao-btn" data-act="doFind">Find</button>
        <button class="ao-btn" data-act="doReplace">Replace</button>
        <button class="ao-btn" data-act="doReplaceAll">Replace All</button>
        <span data-find-count style="font-size:12px;color:var(--ao-text-muted);"></span>
        <button class="ao-btn-icon" data-act="toggleFind" style="margin-left:auto;">✕</button>
      </div>

      <div data-wc-scroll style="flex:1;overflow:auto;background:var(--ao-bg-canvas);padding:24px;display:flex;justify-content:center;align-items:flex-start;">
        <div data-wc-page style="background:#ffffff;color:#141923;box-shadow:var(--ao-shadow-page);border-radius:2px;display:flex;flex-direction:column;transition:width 120ms ease;">
          <div data-wc-header style="font-size:11px;color:#6c778b;border-bottom:1px dashed #e2e6ee;padding-bottom:6px;margin-bottom:12px;display:none;"></div>
          <div data-wc-editor contenteditable="true" spellcheck="true" style="flex:1;outline:none;min-height:600px;font-size:14.5px;line-height:1.6;"></div>
          <div data-wc-footer style="font-size:11px;color:#6c778b;border-top:1px dashed #e2e6ee;padding-top:6px;margin-top:14px;display:none;justify-content:space-between;"></div>
        </div>
      </div>
    </div>
    <input type="file" accept="image/*" data-wc-img-input style="display:none;">
  `;

  const editor = container.querySelector('[data-wc-editor]');
  const pageEl = container.querySelector('[data-wc-page]');
  const headerEl = container.querySelector('[data-wc-header]');
  const footerEl = container.querySelector('[data-wc-footer]');
  const findbar = container.querySelector('[data-wc-findbar]');
  const imgInput = container.querySelector('[data-wc-img-input]');
  const spellBtn = container.querySelector('[data-act="toggleSpell"]');

  const safeInitialHtml = String(state.html || '')
    .replace(/<\s*(script|iframe|object|embed|base|svg)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|base|svg)[^>]*\/?>/gi, '')
    .replace(/\s(?:on[a-z]+|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  editor.innerHTML = safeInitialHtml;

  function applyPageGeometry() {
    const base = PAGE_DIMS_PX[state.pageSize] || {
      w: Math.round((state.customWidthPt || 612) * (96 / 72)),
      h: Math.round((state.customHeightPt || 792) * (96 / 72))
    };
    const w = state.orientation === 'landscape' ? base.h : base.w;
    const h = state.orientation === 'landscape' ? base.w : base.h;
    const m = state.margins;
    const scale = state.zoom / 100;
    pageEl.style.width = `${Math.round(w * scale)}px`;
    pageEl.style.minHeight = `${Math.round(h * scale)}px`;
    pageEl.style.padding = `${Math.round(m.top * 1.1)}px ${Math.round(m.right * 1.1)}px ${Math.round(m.bottom * 1.1)}px ${Math.round(m.left * 1.1)}px`;

    if (state.headerText) {
      headerEl.style.display = 'block';
      headerEl.textContent = state.headerText;
    } else {
      headerEl.style.display = 'none';
    }
    if (state.footerText || state.showPageNumbers) {
      footerEl.style.display = 'flex';
      footerEl.innerHTML = `<span>${state.footerText || ''}</span><span>${state.showPageNumbers ? 'Page 1' : ''}</span>`;
    } else {
      footerEl.style.display = 'none';
    }
  }

  let snapshotTimer = null;
  function pushSnapshot() {
    const current = editor.innerHTML;
    if (state.undoStack[state.undoStack.length - 1] !== current) {
      state.undoStack.push(current);
      if (state.undoStack.length > 60) state.undoStack.shift();
      state.redoStack = [];
    }
  }

  function updateMetrics() {
    const text = (editor.innerText || '').trim();
    const words = text ? text.split(/\s+/).length : 0;
    const chars = text.length;
    onStatus(`${words} words · ${chars} chars · ${state.pageSize} (${state.orientation})`);
  }

  editor.addEventListener('input', () => {
    state.html = editor.innerHTML;
    onDirty();
    updateMetrics();
    clearTimeout(snapshotTimer);
    snapshotTimer = setTimeout(pushSnapshot, 350);
  });

  // Style inner tables cleanly
  const styleTag = document.createElement('style');
  styleTag.textContent = `
    [data-wc-editor] table { border-collapse: collapse; width: 100%; margin: 12px 0; }
    [data-wc-editor] th, [data-wc-editor] td { border: 1px solid #cfd6e2; padding: 6px 10px; text-align: left; }
    [data-wc-editor] th { background: #eef1f6; font-weight: 600; }
    [data-wc-editor] hr[data-page-break] { border: none; border-top: 2px dashed #9aa5b8; margin: 22px 0; position: relative; }
    [data-wc-editor] img { max-width: 100%; height: auto; border-radius: 3px; }
  `;
  container.appendChild(styleTag);

  container.querySelector('[data-wc-ribbon]').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const cmd = btn.dataset.cmd;
    const act = btn.dataset.act;
    if (cmd) {
      editor.focus();
      document.execCommand(cmd, false, null);
      state.html = editor.innerHTML;
      pushSnapshot();
      onDirty();
      return;
    }
    if (act === 'undo' && state.undoStack.length > 1) {
      const cur = state.undoStack.pop();
      state.redoStack.push(cur);
      state.html = state.undoStack[state.undoStack.length - 1];
      const safeInitialHtml = String(state.html || '')
    .replace(/<\s*(script|iframe|object|embed|base|svg)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|base|svg)[^>]*\/?>/gi, '')
    .replace(/\s(?:on[a-z]+|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  editor.innerHTML = safeInitialHtml;
      onDirty(); updateMetrics();
    } else if (act === 'redo' && state.redoStack.length > 0) {
      const next = state.redoStack.pop();
      state.undoStack.push(next);
      state.html = next;
      const safeInitialHtml = String(state.html || '')
    .replace(/<\s*(script|iframe|object|embed|base|svg)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|base|svg)[^>]*\/?>/gi, '')
    .replace(/\s(?:on[a-z]+|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  editor.innerHTML = safeInitialHtml;
      onDirty(); updateMetrics();
    } else if (act === 'insertTable') {
      openModal({
        title: 'Insert Table',
        bodyHtml: `
          <div class="ao-row">
            <div class="ao-field" style="flex:1;"><label>Rows</label><input class="ao-input" type="number" id="wc-tbl-r" value="3" min="1" max="30"></div>
            <div class="ao-field" style="flex:1;"><label>Columns</label><input class="ao-input" type="number" id="wc-tbl-c" value="3" min="1" max="12"></div>
          </div>`,
        confirmLabel: 'Insert',
        onConfirm: (m) => {
          const rows = Math.max(1, Math.min(30, Number(m.querySelector('#wc-tbl-r').value) || 3));
          const cols = Math.max(1, Math.min(12, Number(m.querySelector('#wc-tbl-c').value) || 3));
          let html = '<table><thead><tr>' + Array.from({ length: cols }, (_, i) => `<th>Column ${i + 1}</th>`).join('') + '</tr></thead><tbody>';
          for (let r = 1; r < rows; r++) {
            html += '<tr>' + Array.from({ length: cols }, () => '<td>&nbsp;</td>').join('') + '</tr>';
          }
          html += '</tbody></table><p></p>';
          editor.focus();
          document.execCommand('insertHTML', false, html);
          state.html = editor.innerHTML; pushSnapshot(); onDirty();
        }
      });
    } else if (act === 'insertImage') {
      imgInput.click();
    } else if (act === 'insertLink') {
      openModal({
        title: 'Insert Hyperlink',
        bodyHtml: `
          <div class="ao-field"><label>URL (https:// or mailto:)</label><input class="ao-input ao-input-lg" id="wc-lnk-u" placeholder="https://example.org"></div>
          <div class="ao-field"><label>Display Text</label><input class="ao-input ao-input-lg" id="wc-lnk-t" placeholder="Optional link text"></div>`,
        confirmLabel: 'Insert Link',
        onConfirm: (m) => {
          const url = m.querySelector('#wc-lnk-u').value.trim();
          const label = m.querySelector('#wc-lnk-t').value.trim() || url;
          if (!/^https?:\/\/|^mailto:/i.test(url)) {
            notify('Only https://, http://, and mailto: links are permitted for security.', 'warning');
            return;
          }
          editor.focus();
          document.execCommand('insertHTML', false, `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`);
          state.html = editor.innerHTML; pushSnapshot(); onDirty();
        }
      });
    } else if (act === 'pageBreak') {
      editor.focus();
      document.execCommand('insertHTML', false, '<hr data-page-break="true"/><p></p>');
      state.html = editor.innerHTML; pushSnapshot(); onDirty();
    } else if (act === 'pageSetup') {
      openModal({
        title: 'Page Setup & Envelopes',
        bodyHtml: `
          <div class="ao-row">
            <div class="ao-field" style="flex:1;">
              <label>Page / Envelope Size</label>
              <select class="ao-select" id="wc-ps-size">
                ${[...Object.keys(PAGE_DIMS_PX), 'Custom'].map(s => `<option value="${s}" ${state.pageSize === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
            <div class="ao-field" style="flex:1;">
              <label>Orientation</label>
              <select class="ao-select" id="wc-ps-orient">
                <option value="portrait" ${state.orientation === 'portrait' ? 'selected' : ''}>Portrait</option>
                <option value="landscape" ${state.orientation === 'landscape' ? 'selected' : ''}>Landscape</option>
              </select>
            </div>
          </div>
          <div class="ao-row">
            <div class="ao-field" style="flex:1;"><label>Custom Width (pt)</label><input class="ao-input" type="number" id="wc-ps-cw" value="${state.customWidthPt}" min="144" max="1584"></div>
            <div class="ao-field" style="flex:1;"><label>Custom Height (pt)</label><input class="ao-input" type="number" id="wc-ps-ch" value="${state.customHeightPt}" min="144" max="1584"></div>
          </div>
          <div class="ao-row">
            <div class="ao-field" style="flex:1;"><label>Top/Bottom Margin (pt)</label><input class="ao-input" type="number" id="wc-ps-my" value="${state.margins.top}" min="18" max="200"></div>
            <div class="ao-field" style="flex:1;"><label>Left/Right Margin (pt)</label><input class="ao-input" type="number" id="wc-ps-mx" value="${state.margins.left}" min="18" max="200"></div>
          </div>
          <div class="ao-field"><label>Header Text</label><input class="ao-input" id="wc-ps-hdr" value="${state.headerText}"></div>
          <div class="ao-field"><label>Footer Text</label><input class="ao-input" id="wc-ps-ftr" value="${state.footerText}"></div>
          <label class="ao-row" style="font-size:13px;"><input type="checkbox" id="wc-ps-pn" ${state.showPageNumbers ? 'checked' : ''}> Show Page Numbers in Footer</label>
        `,
        confirmLabel: 'Apply',
        onConfirm: (m) => {
          state.pageSize = m.querySelector('#wc-ps-size').value;
          state.orientation = m.querySelector('#wc-ps-orient').value;
          state.customWidthPt = Number(m.querySelector('#wc-ps-cw').value) || 612;
          state.customHeightPt = Number(m.querySelector('#wc-ps-ch').value) || 792;
          const my = Number(m.querySelector('#wc-ps-my').value) || 72;
          const mx = Number(m.querySelector('#wc-ps-mx').value) || 72;
          state.margins = { top: my, bottom: my, left: mx, right: mx };
          state.headerText = m.querySelector('#wc-ps-hdr').value;
          state.footerText = m.querySelector('#wc-ps-ftr').value;
          state.showPageNumbers = m.querySelector('#wc-ps-pn').checked;
          applyPageGeometry(); updateMetrics(); onDirty();
        }
      });
    } else if (act === 'toggleFind') {
      state.findOpen = !state.findOpen;
      findbar.style.display = state.findOpen ? 'flex' : 'none';
      if (state.findOpen) findbar.querySelector('[data-find-q]').focus();
    } else if (act === 'toggleSpell') {
      state.spellcheck = !state.spellcheck;
      editor.setAttribute('spellcheck', String(state.spellcheck));
      spellBtn.textContent = `Spell: ${state.spellcheck ? 'On' : 'Off'}`;
    } else if (act === 'print') {
      const win = window.open('', '_blank', 'width=900,height=720');
      if (win) {
        win.document.write(`<!doctype html><html><head><title>${state.title}</title><style>body{font-family:Inter,Arial,sans-serif;padding:40px;color:#141923}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:6px 10px}</style></head><body>${editor.innerHTML}</body></html>`);
        win.document.close();
        win.focus();
        win.print();
      }
    } else if (act === 'exportPdf') {
      api.downloadExport('/api/word/export-pdf', getDocument(), `${state.title.replace(/\.[^.]+$/, '')}.pdf`);
    } else if (act === 'exportTxt') {
      api.downloadExport('/api/word/export-txt', getDocument(), `${state.title.replace(/\.[^.]+$/, '')}.txt`);
    }
  });

  container.querySelector('[data-wc-ribbon]').addEventListener('change', (e) => {
    const act = e.target.dataset.act;
    if (!act) return;
    editor.focus();
    if (act === 'block') document.execCommand('formatBlock', false, e.target.value);
    else if (act === 'fontName') document.execCommand('fontName', false, e.target.value);
    else if (act === 'fontSize') document.execCommand('fontSize', false, e.target.value);
    else if (act === 'foreColor') document.execCommand('foreColor', false, e.target.value);
    else if (act === 'hiliteColor') document.execCommand('hiliteColor', false, e.target.value);
    state.html = editor.innerHTML; pushSnapshot(); onDirty();
  });

  imgInput.addEventListener('change', () => {
    const file = imgInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      editor.focus();
      document.execCommand('insertHTML', false, `<img src="${reader.result}" alt="${file.name}" style="max-width:480px;"/>`);
      state.html = editor.innerHTML; pushSnapshot(); onDirty();
    };
    reader.readAsDataURL(file);
    imgInput.value = '';
  });

  // Find & Replace actions
  findbar.addEventListener('click', (e) => {
    const act = e.target.dataset.act;
    if (!act) return;
    const q = findbar.querySelector('[data-find-q]').value;
    const rep = findbar.querySelector('[data-replace-q]').value;
    const countEl = findbar.querySelector('[data-find-count]');
    if (act === 'toggleFind') {
      state.findOpen = false;
      findbar.style.display = 'none';
      return;
    }
    if (!q) return;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = (editor.innerText.match(new RegExp(escaped, 'gi')) || []).length;
    countEl.textContent = `${matches} match${matches === 1 ? '' : 'es'}`;
    if (act === 'doFind') {
      window.find(q);
    } else if (act === 'doReplace' || act === 'doReplaceAll') {
      const re = new RegExp(escaped, act === 'doReplaceAll' ? 'gi' : 'i');
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      let replaced = 0;
      let node;
      while ((node = walker.nextNode())) {
        if (re.test(node.nodeValue)) {
          node.nodeValue = node.nodeValue.replace(re, rep);
          replaced++;
          if (act === 'doReplace') break;
        }
      }
      state.html = editor.innerHTML; pushSnapshot(); onDirty(); updateMetrics();
      notify(`Replaced ${replaced} occurrence(s).`, 'success');
    }
  });

  applyPageGeometry();
  updateMetrics();

  function getDocument() {
    return {
      title: state.title,
      pageSize: state.pageSize,
      customWidthPt: state.customWidthPt,
      customHeightPt: state.customHeightPt,
      orientation: state.orientation,
      margins: state.margins,
      headerText: state.headerText,
      footerText: state.footerText,
      showPageNumbers: state.showPageNumbers,
      html: editor.innerHTML
    };
  }

  return {
    getDocument,
    handleShortcut(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        state.findOpen = true;
        findbar.style.display = 'flex';
        findbar.querySelector('[data-find-q]').focus();
        return true;
      }
      return false;
    },
    destroy() { clearTimeout(snapshotTimer); }
  };
}
