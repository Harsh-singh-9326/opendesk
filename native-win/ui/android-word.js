// OpenDesk Android Word Writer — Touch-Native Document Editor
// Powered by docx-preview (Apache-2.0 reader), docx (MIT writer), marked (MIT), turndown (MIT), and pdf-lib (MIT).
// Native Android Gboard/IME contenteditable editing, Mobile Reflow / Print Page toggle, Sepia/Night themes,
// Tables (+Row/+Col), Images, Find & Replace, Document Outline, Word Count, Page Setup, DOCX/MD/TXT/PDF export.

const loadedScripts = new Map();
function loadScriptOnce(src) {
  if (loadedScripts.has(src)) return loadedScripts.get(src);
  const p = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Failed loading ' + src));
    document.head.appendChild(s);
  });
  loadedScripts.set(src, p);
  return p;
}

async function ensureDocxReader() {
  if (window.__OD_DOCX_READER__) return window.__OD_DOCX_READER__;
  await loadScriptOnce('/vendor/office/jszip.min.js');
  const prev = window.docx;
  await loadScriptOnce('/vendor/office/docx-preview.min.js');
  if (window.docx?.renderAsync) window.__OD_DOCX_READER__ = window.docx;
  if (prev?.Packer) window.docx = prev;
  return window.__OD_DOCX_READER__;
}
async function ensureDocxWriter() {
  if (window.__OD_DOCX_WRITER__) return window.__OD_DOCX_WRITER__;
  const prev = window.docx;
  await loadScriptOnce('/vendor/office/docx.iife.js');
  if (window.docx?.Packer) window.__OD_DOCX_WRITER__ = window.docx;
  else if (prev?.Packer) window.__OD_DOCX_WRITER__ = prev;
  return window.__OD_DOCX_WRITER__;
}
async function ensureMarkdown() {
  await loadScriptOnce('/vendor/office/marked.umd.js');
  await loadScriptOnce('/vendor/office/turndown.js');
}

function ico(name, size = 16) {
  return window.ODIcons?.svg ? window.ODIcons.svg(name, size) : '';
}
function esc(s) {
  return String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
}
function sanitizeEditorHtml(html) {
  return String(html || '')
    .replace(/<\s*(script|iframe|object|embed|base)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|base)[^>]*\/?>/gi, '')
    .replace(/\s(?:on[a-z]+|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

function rtfToPlainHtml(rtf) {
  const txt = String(rtf || '')
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\{\\\*[^}]*\}/g, '')
    .replace(/\\[a-z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '')
    .trim();
  return txt.split(/\n+/).map(p => `<p>${esc(p)}</p>`).join('') || '<p></p>';
}

function dataUrlToUint8(dataUrl) {
  const b64 = String(dataUrl || '').split(',')[1] || '';
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

export async function createBlankDocxBytes() {
  const docxLib = await ensureDocxWriter();
  const { Document, Packer, Paragraph } = docxLib;
  const doc = new Document({ sections: [{ children: [new Paragraph('')] }] });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}

export async function decodeWordToHtml(bytes, fileName = 'Document.docx') {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (!bytes || !bytes.byteLength) return '<p></p>';
  if (ext === 'txt') {
    const t = new TextDecoder().decode(bytes);
    return t.split(/\r?\n/).map(l => `<p>${l ? esc(l) : '<br>'}</p>`).join('');
  }
  if (ext === 'md') {
    await ensureMarkdown();
    const t = new TextDecoder().decode(bytes);
    return sanitizeEditorHtml(window.marked.parse(t));
  }
  if (ext === 'html' || ext === 'htm') {
    const t = new TextDecoder().decode(bytes);
    const body = t.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] || t;
    return sanitizeEditorHtml(body);
  }
  if (ext === 'rtf') {
    return rtfToPlainHtml(new TextDecoder().decode(bytes));
  }

  // Primary DOCX path via docx-preview + fallback OOXML XML extraction via JSZip
  try {
    const readerLib = await ensureDocxReader();
    const tmp = document.createElement('div');
    if (readerLib?.renderAsync) {
      await readerLib.renderAsync(bytes, tmp, null, { inWrapper: false, ignoreWidth: true, ignoreHeight: true, breakPages: false });
      const blocks = [];
      tmp.querySelectorAll('section.docx > *').forEach(el => {
        const tag = el.tagName.toLowerCase();
        if (tag === 'table') {
          const rows = [...el.querySelectorAll('tr')].map(tr =>
            `<tr>${[...tr.querySelectorAll('td,th')].map(c => `<td>${esc(c.innerText.trim())}</td>`).join('')}</tr>`
          ).join('');
          if (rows) blocks.push(`<table>${rows}</table>`);
        } else {
          const imgs = [...el.querySelectorAll('img')].map(im => `<img src="${esc(im.src)}" alt="Document image">`).join('');
          const txt = el.innerText.trim();
          const st = (el.getAttribute('class') || '').toLowerCase();
          if (imgs) blocks.push(`<p>${imgs}</p>`);
          if (txt) {
            if (/heading1|title/.test(st)) blocks.push(`<h1>${esc(txt)}</h1>`);
            else if (/heading2|subtitle/.test(st)) blocks.push(`<h2>${esc(txt)}</h2>`);
            else if (/heading3/.test(st)) blocks.push(`<h3>${esc(txt)}</h3>`);
            else blocks.push(`<p>${sanitizeEditorHtml(el.innerHTML)}</p>`);
          }
        }
      });
      if (blocks.length) return blocks.join('\n');
    }
  } catch { /* fallback to zip XML read */ }

  await loadScriptOnce('/vendor/office/jszip.min.js');
  const zip = await window.JSZip.loadAsync(bytes);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) throw new Error('Invalid DOCX');
  const xml = new DOMParser().parseFromString(docXml, 'application/xml');
  const ps = [...xml.getElementsByTagNameNS('*', 'p')].map(p => {
    const t = [...p.getElementsByTagNameNS('*', 't')].map(x => x.textContent).join('');
    return `<p>${t ? esc(t) : '<br>'}</p>`;
  });
  return ps.join('') || '<p></p>';
}

export async function exportHtmlToDocxBytes(rootEl, meta = {}) {
  const docxLib = await ensureDocxWriter();
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell, WidthType, ImageRun, Header, Footer, PageNumber } = docxLib;

  function alignMap(styleAlign) {
    if (styleAlign === 'center') return AlignmentType.CENTER;
    if (styleAlign === 'right') return AlignmentType.RIGHT;
    if (styleAlign === 'justify') return AlignmentType.JUSTIFIED;
    return AlignmentType.LEFT;
  }

  function extractRuns(node, inherit = {}) {
    const runs = [];
    for (const ch of node.childNodes) {
      if (ch.nodeType === 3) {
        if (ch.nodeValue) runs.push(new TextRun({ text: ch.nodeValue, ...inherit }));
      } else if (ch.nodeType === 1) {
        const tag = ch.tagName.toUpperCase();
        if (tag === 'BR') { runs.push(new TextRun({ break: 1 })); continue; }
        if (tag === 'IMG' && ch.src?.startsWith('data:image/')) {
          try {
            runs.push(new ImageRun({ data: dataUrlToUint8(ch.src), transformation: { width: 320, height: 200 } }));
          } catch {}
          continue;
        }
        const next = { ...inherit };
        if (tag === 'B' || tag === 'STRONG') next.bold = true;
        if (tag === 'I' || tag === 'EM') next.italics = true;
        if (tag === 'U') next.underline = {};
        if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') next.strike = true;
        if (tag === 'SUB') next.subScript = true;
        if (tag === 'SUP') next.superScript = true;
        if (tag === 'MARK') next.highlight = 'yellow';
        runs.push(...extractRuns(ch, next));
      }
    }
    return runs;
  }

  const children = [];
  for (const el of rootEl.children) {
    const tag = el.tagName.toUpperCase();
    const align = alignMap(el.style?.textAlign);
    if (tag === 'HR') { children.push(new Paragraph({ pageBreakBefore: true })); continue; }
    if (tag === 'TABLE') {
      const trs = [...el.querySelectorAll('tr')].map(tr => new TableRow({
        children: [...tr.querySelectorAll('td,th')].map(cell => new TableCell({
          children: [new Paragraph({ children: extractRuns(cell) })]
        }))
      }));
      if (trs.length) children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: trs }));
      continue;
    }
    if (tag === 'UL' || tag === 'OL') {
      const lis = [...el.querySelectorAll('li')];
      lis.forEach((li, i) => {
        const prefix = tag === 'OL' ? `${i + 1}. ` : '• ';
        children.push(new Paragraph({ children: [new TextRun(prefix), ...extractRuns(li)], spacing: { after: 80 } }));
      });
      continue;
    }
    const headingMap = { H1: HeadingLevel.HEADING_1, H2: HeadingLevel.HEADING_2, H3: HeadingLevel.HEADING_3 };
    children.push(new Paragraph({
      heading: headingMap[tag],
      alignment: align,
      spacing: { after: 140 },
      children: extractRuns(el)
    }));
  }
  if (!children.length) children.push(new Paragraph(rootEl.innerText || ''));

  const doc = new Document({
    sections: [{
      properties: {
        page: {
          size: { orientation: meta.orientation === 'landscape' ? 'landscape' : 'portrait' }
        }
      },
      ...(meta.headerText ? { headers: { default: new Header({ children: [new Paragraph(meta.headerText)] }) } } : {}),
      ...(meta.footerText ? { footers: { default: new Footer({ children: [new Paragraph({ children: [new TextRun(meta.footerText + '  '), new TextRun({ children: [PageNumber.CURRENT] })] })] }) } } : {}),
      children
    }]
  });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}

export async function mountAndroidWord(pane, initialBytes, signal, opts = {}) {
  const { fileName = 'Document1.docx', isBlankNew, onDirtyChange, onStatusChange, onOpenTools } = opts;
  let initialHtml = '<p></p>';
  try {
    if (!isBlankNew && (!initialBytes || !initialBytes.byteLength)) throw new Error('empty');
    if (initialBytes && initialBytes.byteLength) initialHtml = await decodeWordToHtml(initialBytes, fileName);
  } catch (err) {
    const msg = window.formatOpenDeskError?.('word', err, fileName) || { title: "OpenDesk Writer couldn't open this document.", reason: 'The file appears to be corrupted or damaged.' };
    pane.innerHTML = `<div class="od-ed-ws" style="justify-content:center;padding:24px;"><div class="md-empty-card">${ico('fileText', 28)}<strong>${esc(msg.title)}</strong><p>${esc(msg.reason)}</p><div class="md-empty-btns"><button class="btn btn-p" data-err-open>${ico('folder', 16)} Choose Another File</button><button class="btn" data-err-home>Back to Home</button></div></div></div>`;
    pane.querySelector('[data-err-open]')?.addEventListener('click', () => window.openLocalFileDialog?.());
    pane.querySelector('[data-err-home]')?.addEventListener('click', () => window.activateTab?.(null));
    return null;
  }
  if (signal.aborted) return null;

  const state = {
    pageLayout: false,
    paperTheme: 'light', // light | sepia | night
    headerText: '',
    footerText: '',
    orientation: 'portrait',
    dirty: false,
    undoStack: [initialHtml],
    redoStack: []
  };

  function markDirty(v) { state.dirty = !!v; onDirtyChange?.(state.dirty); }
  let snapTimer = null;
  function recordSnap() {
    clearTimeout(snapTimer);
    snapTimer = setTimeout(() => {
      const html = editorEl.innerHTML;
      if (state.undoStack[state.undoStack.length - 1] !== html) {
        state.undoStack.push(html);
        if (state.undoStack.length > 60) state.undoStack.shift();
        state.redoStack.length = 0;
      }
    }, 320);
  }

  pane.innerHTML = `
    <div class="od-ed-ws od-word-ws">
      <div class="od-ed-ribbon" data-w-ribbon>
        <button class="od-pill" data-wact="style">${ico('text', 15)}<span>Style</span></button>
        <button class="od-pill" data-wcmd="bold" aria-label="Bold">${ico('bold', 15)}</button>
        <button class="od-pill" data-wcmd="italic" aria-label="Italic">${ico('italic', 15)}</button>
        <button class="od-pill" data-wcmd="underline" aria-label="Underline">${ico('underline', 15)}</button>
        <button class="od-pill" data-wact="highlight">${ico('highlight', 15)}<span>Mark</span></button>
        <button class="od-pill" data-wact="align">${ico('alignLeft', 15)}<span>Align</span></button>
        <button class="od-pill" data-wcmd="insertUnorderedList">${ico('list', 15)}<span>List</span></button>
        <button class="od-pill" data-wcmd="insertOrderedList">${ico('listOrdered', 15)}<span>1.2.3</span></button>
        <button class="od-pill" data-wact="table">${ico('table', 15)}<span>Table</span></button>
        <button class="od-pill" data-wact="image">${ico('image', 15)}<span>Image</span></button>
        <button class="od-pill" data-wact="viewMode">${ico('bookOpen', 15)}<span>Page</span></button>
        <button class="od-pill" data-wact="find">${ico('search', 15)}<span>Find</span></button>
        <button class="od-pill" data-wact="tools">${ico('sliders', 15)}<span>Tools</span></button>
      </div>
      <div class="pdf-subbar" data-w-findbar hidden>
        <input class="field-input" data-wf-q placeholder="Find text…" style="flex:1;min-width:100px;height:36px;">
        <input class="field-input" data-wf-r placeholder="Replace…" style="flex:1;min-width:90px;height:36px;">
        <button class="pdf-sub-pill" data-wact="doFind">${ico('search', 14)}</button>
        <button class="pdf-sub-pill" data-wact="doReplaceAll">Replace All</button>
        <button class="pdf-sub-pill" data-wact="find">${ico('close', 14)}</button>
      </div>
      <div class="pdf-subbar" data-w-tablebar hidden>
        <span style="font-size:12px;font-weight:700;color:var(--text2);">Table</span>
        <button class="pdf-sub-pill" data-wact="tblAddRow">+ Row</button>
        <button class="pdf-sub-pill" data-wact="tblAddCol">+ Col</button>
        <button class="pdf-sub-pill" data-wact="tblDelRow">- Row</button>
      </div>
      <div class="od-word-scroll" data-w-scroll>
        <div class="od-word-paper" data-w-paper>
          <div class="od-word-hf" data-w-header hidden></div>
          <div class="od-word-editor" contenteditable="true" spellcheck="true" data-w-editor></div>
          <div class="od-word-hf footer" data-w-footer hidden></div>
        </div>
      </div>
      <input type="file" accept="image/*" data-w-imgfile hidden>
    </div>`;

  const editorEl = pane.querySelector('[data-w-editor]');
  const paperEl = pane.querySelector('[data-w-paper]');
  const headerEl = pane.querySelector('[data-w-header]');
  const footerEl = pane.querySelector('[data-w-footer]');
  const findbarEl = pane.querySelector('[data-w-findbar]');
  const tablebarEl = pane.querySelector('[data-w-tablebar]');
  const imgInputEl = pane.querySelector('[data-w-imgfile]');

  editorEl.innerHTML = sanitizeEditorHtml(initialHtml);

  function updateCounts() {
    const txt = (editorEl.innerText || '').trim();
    const words = txt ? txt.split(/\s+/).length : 0;
    const mins = Math.max(1, Math.ceil(words / 200));
    onStatusChange?.(`${words} words · ${txt.length} chars · ${mins} min read`);
  }

  function syncPaperView() {
    paperEl.classList.toggle('page-layout', !!state.pageLayout);
    paperEl.classList.toggle('theme-sepia', state.paperTheme === 'sepia');
    paperEl.classList.toggle('theme-night', state.paperTheme === 'night');
    headerEl.hidden = !state.headerText;
    headerEl.textContent = state.headerText;
    footerEl.hidden = !state.footerText;
    footerEl.textContent = state.footerText;
    pane.querySelector('[data-wact="viewMode"]')?.classList.toggle('active', !!state.pageLayout);
    updateCounts();
  }

  function currentTableCell() {
    const node = window.getSelection()?.anchorNode;
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    return el?.closest?.('td,th') || null;
  }
  document.addEventListener('selectionchange', () => {
    const td = currentTableCell();
    tablebarEl.hidden = !(td && editorEl.contains(td));
  }, { signal });

  editorEl.addEventListener('input', () => {
    markDirty(true);
    recordSnap();
    updateCounts();
  });

  imgInputEl.onchange = () => {
    const file = imgInputEl.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      editorEl.focus();
      document.execCommand('insertHTML', false, `<p><img src="${reader.result}" alt="Inserted image"></p>`);
      markDirty(true); recordSnap();
    };
    reader.readAsDataURL(file);
    imgInputEl.value = '';
  };

  function runCommand(cmd) {
    if (cmd === 'style') {
      window.showModal?.('Paragraph Style', `
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${[['P', 'Normal Text', 'Body paragraph'], ['H1', 'Heading 1', 'Large section title'], ['H2', 'Heading 2', 'Subsection title'], ['H3', 'Heading 3', 'Small heading'], ['BLOCKQUOTE', 'Quote', 'Callout block']].map(([tag, lbl, sub]) => `
            <button class="pdf-cmd-row" data-ws="${tag}"><div><strong>${lbl}</strong><span>${sub}</span></div><span class="pdf-cmd-tag">${tag}</span></button>
          `).join('')}
        </div>`, [{ label: 'Close' }]);
      document.querySelectorAll('[data-ws]').forEach(b => b.onclick = () => {
        editorEl.focus();
        document.execCommand('formatBlock', false, b.dataset.ws);
        document.querySelector('.modal-bg')?.remove();
        markDirty(true); recordSnap();
      });
      return;
    }
    if (cmd === 'highlight') {
      editorEl.focus();
      document.execCommand('hiliteColor', false, '#fef08a');
      markDirty(true); recordSnap(); return;
    }
    if (cmd === 'align') {
      const cycle = ['justifyLeft', 'justifyCenter', 'justifyRight', 'justifyFull'];
      state._alIdx = ((state._alIdx ?? 0) + 1) % cycle.length;
      editorEl.focus();
      document.execCommand(cycle[state._alIdx], false, null);
      markDirty(true); recordSnap(); return;
    }
    if (cmd === 'table') {
      editorEl.focus();
      document.execCommand('insertHTML', false, '<table><tr><th>Header 1</th><th>Header 2</th><th>Header 3</th></tr><tr><td>Item</td><td>Value</td><td>Notes</td></tr></table><p><br></p>');
      markDirty(true); recordSnap(); return;
    }
    if (cmd === 'image') { imgInputEl.click(); return; }
    if (cmd === 'link') {
      const url = window.prompt('Enter URL:', 'https://');
      if (url && /^https?:\/\//i.test(url)) { editorEl.focus(); document.execCommand('createLink', false, url); markDirty(true); recordSnap(); }
      return;
    }
    if (cmd === 'pageBreak') {
      editorEl.focus();
      document.execCommand('insertHTML', false, '<hr data-page-break="1"><p><br></p>');
      markDirty(true); recordSnap(); return;
    }
    if (cmd === 'viewMode') { state.pageLayout = !state.pageLayout; syncPaperView(); return; }
    if (cmd === 'theme') {
      const ord = ['light', 'sepia', 'night'];
      state.paperTheme = ord[(ord.indexOf(state.paperTheme) + 1) % ord.length];
      syncPaperView(); return;
    }
    if (cmd === 'find') { findbarEl.hidden = !findbarEl.hidden; if (!findbarEl.hidden) findbarEl.querySelector('[data-wf-q]').focus(); return; }
    if (cmd === 'doFind') {
      const q = findbarEl.querySelector('[data-wf-q]').value;
      if (q && window.find) window.find(q, false, false, true);
      return;
    }
    if (cmd === 'doReplaceAll') {
      const q = findbarEl.querySelector('[data-wf-q]').value;
      const r = findbarEl.querySelector('[data-wf-r]').value;
      if (!q) return;
      editorEl.innerHTML = sanitizeEditorHtml(editorEl.innerHTML.split(q).join(esc(r)));
      markDirty(true); recordSnap(); updateCounts(); return;
    }
    if (cmd === 'tblAddRow' || cmd === 'tblDelRow' || cmd === 'tblAddCol') {
      const td = currentTableCell();
      const tbl = td?.closest('table');
      const tr = td?.closest('tr');
      if (!tbl || !tr) return;
      if (cmd === 'tblAddRow') {
        const nr = document.createElement('tr');
        for (let i = 0; i < tr.cells.length; i++) nr.innerHTML += '<td></td>';
        tr.after(nr);
      } else if (cmd === 'tblDelRow' && tbl.rows.length > 1) tr.remove();
      else if (cmd === 'tblAddCol') [...tbl.rows].forEach((row, idx) => row.insertAdjacentHTML('beforeend', idx === 0 ? '<th>Col</th>' : '<td></td>'));
      markDirty(true); recordSnap(); return;
    }
    if (cmd === 'outline') {
      const hs = [...editorEl.querySelectorAll('h1,h2,h3')];
      window.showModal?.('Document Outline', hs.length ? `
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${hs.map((h, i) => `<button class="pdf-cmd-row" data-oh="${i}"><div><strong>${esc(h.innerText)}</strong><span>${h.tagName}</span></div></button>`).join('')}
        </div>` : '<p style="color:var(--muted);">Add H1–H3 headings to see your document outline.</p>', [{ label: 'Close' }]);
      document.querySelectorAll('[data-oh]').forEach(b => b.onclick = () => {
        hs[Number(b.dataset.oh)]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        document.querySelector('.modal-bg')?.remove();
      });
      return;
    }
    if (cmd === 'pageSetup') {
      window.showModal?.('Page Setup & Headers', `
        <div style="display:flex;flex-direction:column;gap:10px;">
          <label style="font-size:13px;font-weight:600;">Header Text<input class="field-input" id="wd-hdr" value="${esc(state.headerText)}" placeholder="Course or document header..."></label>
          <label style="font-size:13px;font-weight:600;">Footer Text<input class="field-input" id="wd-ftr" value="${esc(state.footerText)}" placeholder="Author or assignment footer..."></label>
        </div>`, [
        { label: 'Cancel' },
        { label: 'Apply', primary: true, onClick: () => {
          state.headerText = document.getElementById('wd-hdr').value;
          state.footerText = document.getElementById('wd-ftr').value;
          markDirty(true); syncPaperView();
        } }
      ]);
      return;
    }
    if (cmd === 'tools') onOpenTools?.();
  }

  pane.addEventListener('click', e => {
    const cmdBtn = e.target.closest('[data-wcmd]');
    if (cmdBtn) { editorEl.focus(); document.execCommand(cmdBtn.dataset.wcmd, false, null); markDirty(true); recordSnap(); return; }
    const actBtn = e.target.closest('[data-wact]');
    if (actBtn) runCommand(actBtn.dataset.wact);
  });

  const controller = {
    runCommand,
    undo() {
      if (state.undoStack.length <= 1) return false;
      state.redoStack.push(state.undoStack.pop());
      editorEl.innerHTML = sanitizeEditorHtml(state.undoStack[state.undoStack.length - 1]);
      markDirty(state.undoStack.length > 1); updateCounts(); return true;
    },
    redo() {
      if (!state.redoStack.length) return false;
      const next = state.redoStack.pop();
      state.undoStack.push(next);
      editorEl.innerHTML = sanitizeEditorHtml(next);
      markDirty(true); updateCounts(); return true;
    },
    async exportBytes() {
      const bytes = await exportHtmlToDocxBytes(editorEl, state);
      markDirty(false);
      return bytes;
    },
    async exportMarkdown() {
      await ensureMarkdown();
      return new window.TurndownService({ headingStyle: 'atx' }).turndown(editorEl.innerHTML);
    },
    exportPlainText: () => editorEl.innerText || '',
    getSummary: () => ({
      dirty: state.dirty,
      words: (editorEl.innerText.trim() ? editorEl.innerText.trim().split(/\s+/).length : 0),
      headings: editorEl.querySelectorAll('h1,h2,h3').length,
      tables: editorEl.querySelectorAll('table').length,
      undoCount: Math.max(0, state.undoStack.length - 1),
      redoCount: state.redoStack.length
    })
  };
  pane._editorController = controller;
  syncPaperView();
  return controller;
}
