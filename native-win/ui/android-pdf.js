// Touch-native Android PDF Viewer & Editor powered by PDF.js (MIT/Apache-2.0) and pdf-lib (MIT).
// Replaces desktop egui canvas chrome on mobile with 48dp native controls, smooth pinch/pan zoom,
// selectable text, vector annotations, AcroForm filling, page organization, and real PDF binary saves.
import { getDocument, GlobalWorkerOptions, TextLayer } from './vendor/pdfjs/pdf.min.js';

GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.js';

let pdfLibPromise = null;
export function loadPdfLib() {
  if (!pdfLibPromise) pdfLibPromise = import('./vendor/pdf-lib/pdf-lib.esm.js');
  return pdfLibPromise;
}

export async function createBlankPdfBytes() {
  const { PDFDocument } = await loadPdfLib();
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  return await doc.save();
}

function hexToRgbTuple(hex) {
  const clean = String(hex || '#facc15').replace('#', '');
  const n = parseInt(clean.length === 3
    ? clean.split('').map(c => c + c).join('')
    : clean, 16);
  if (!Number.isFinite(n)) return [0.98, 0.8, 0.08];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function newAnnotId() {
  return 'an_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
}

export async function showPdf(pane, initialBytes, signal, opts = {}) {
  const { onPageChange, onOpenTools, onOpenPages, onDirtyChange, onToolChange, initialPage } = opts;

  let currentBytes = initialBytes && initialBytes.byteLength
    ? new Uint8Array(initialBytes.slice ? initialBytes.slice(0) : initialBytes)
    : await createBlankPdfBytes();

  let pdf = null;
  let passwordPrompted = '';
  async function loadPdfDoc(bytesToLoad, password) {
    const loading = getDocument({
      data: bytesToLoad.slice(0),
      password,
      cMapUrl: '/vendor/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/vendor/pdfjs/standard_fonts/'
    });
    signal.addEventListener('abort', () => { try { loading.destroy(); } catch {} }, { once: true });
    return await loading.promise;
  }

  try {
    pdf = await loadPdfDoc(currentBytes);
  } catch (err) {
    if (signal.aborted) return;
    if (err?.name === 'PasswordException') {
      const entered = window.prompt('This PDF is password-protected. Enter password to open:', '');
      if (!entered) {
        renderErrorState('Password required', 'Enter the document password when prompted to view or annotate this PDF.');
        return;
      }
      passwordPrompted = entered;
      try {
        pdf = await loadPdfDoc(currentBytes, entered);
      } catch {
        renderErrorState('Incorrect password', 'Could not unlock this PDF with the password entered.');
        return;
      }
    } else {
      renderErrorState('Could not open this PDF', 'The file appears corrupted or uses an unsupported PDF encoding. Try another copy.');
      return;
    }
  }
  if (signal.aborted) return;

  function renderErrorState(title, message) {
    pane.innerHTML = `
      <div class="pdf-workspace" style="justify-content:center;padding:24px;">
        <div class="md-empty-card">
          <strong>${title}</strong>
          <p>${message}</p>
          <div class="md-empty-btns">
            <button class="btn btn-p" data-err-open>Choose Another File</button>
          </div>
        </div>
      </div>`;
    pane.querySelector('[data-err-open]')?.addEventListener('click', () => window.openLocalFileDialog?.());
  }

  // Editor state (annotations, pending page edits, Undo/Redo, active tool)
  const docState = {
    tool: 'hand', // hand | select | highlight | underline | ink | text | note | sign | eraser
    color: '#e11d48',
    highlightColor: '#fde047',
    strokeWidth: 3.2,
    annotations: [], // { id, pageNum, type, color, width, opacity, points?, rect?, text?, dataUrl? }
    formValues: {},  // fieldName -> value
    pageOps: [],     // { type: 'rotate'|'delete'|'insertBlank'|'move'|'merge', ... }
    undoStack: [],
    redoStack: [],
    dirty: false,
    outline: [],
    searchQuery: '',
    searchMatches: [],
    searchIndex: -1,
    savedSignatureUrl: ''
  };

  function cloneSnapshot() {
    return {
      annotations: JSON.parse(JSON.stringify(docState.annotations)),
      formValues: JSON.parse(JSON.stringify(docState.formValues))
    };
  }
  function pushUndo() {
    docState.undoStack.push(cloneSnapshot());
    if (docState.undoStack.length > 40) docState.undoStack.shift();
    docState.redoStack = [];
    markDirty(true);
  }
  function markDirty(val) {
    docState.dirty = !!val;
    onDirtyChange?.(docState.dirty);
  }

  pane.innerHTML = `
    <div class="pdf-workspace">
      <div class="pdf-subbar" data-mode-strip role="toolbar" aria-label="PDF editing modes">
        <button class="pdf-sub-pill active" data-pdf-tool="hand">✋ Hand</button>
        <button class="pdf-sub-pill" data-pdf-tool="select">🔤 Select</button>
        <button class="pdf-sub-pill" data-pdf-tool="highlight">🖍 Highlight</button>
        <button class="pdf-sub-pill" data-pdf-tool="ink">✏️ Draw</button>
        <button class="pdf-sub-pill" data-pdf-tool="text">T Text</button>
        <button class="pdf-sub-pill" data-pdf-tool="note">💬 Note</button>
        <button class="pdf-sub-pill" data-pdf-tool="sign">✍ Sign</button>
        <button class="pdf-sub-pill" data-pdf-tool="eraser">🧹 Erase</button>
        <button class="pdf-sub-pill" data-pdf-pages>📄 Pages</button>
      </div>
      <div class="pdf-scroll" dir="ltr" role="region" aria-label="PDF pages" tabindex="0">
        <div class="pdf-pages"></div>
      </div>
      <div class="pdf-subbar" data-context-bar hidden></div>
      <div class="pdf-controls" dir="ltr" role="toolbar" aria-label="PDF navigation">
        <button data-prev aria-label="Previous page"><span class="pdf-ico">‹</span></button>
        <button class="pdf-page-btn" data-jump aria-label="Go to page"><output aria-label="Current page"></output></button>
        <button data-next aria-label="Next page"><span class="pdf-ico">›</span></button>
        <button data-minus aria-label="Zoom out"><span class="pdf-ico">−</span></button>
        <button data-fit aria-label="Fit page width">Fit</button>
        <button data-plus aria-label="Zoom in"><span class="pdf-ico">+</span></button>
        <button data-tools aria-label="PDF tools"><span class="pdf-ico">🛠</span><span class="pdf-lbl">Tools</span></button>
      </div>
    </div>`;

  const modeStrip = pane.querySelector('[data-mode-strip]');
  const ctxBar = pane.querySelector('[data-context-bar]');
  const view = pane.querySelector('.pdf-scroll');
  const pages = pane.querySelector('.pdf-pages');
  const prev = pane.querySelector('[data-prev]');
  const next = pane.querySelector('[data-next]');
  const jump = pane.querySelector('[data-jump]');
  const count = pane.querySelector('output');
  const plus = pane.querySelector('[data-plus]');
  const minus = pane.querySelector('[data-minus]');
  const fit = pane.querySelector('[data-fit]');
  const toolsBtn = pane.querySelector('[data-tools]');
  let zoom = 1;
  let fitContent = true;
  let current = 0;

  try {
    docState.outline = (await pdf.getOutline()) || [];
  } catch {
    docState.outline = [];
  }

  // Fast thumbnail-resolution margin detection (< 1 ms) once per page
  const boundsByPage = new Map();
  const baseViewportByPage = new Map();
  async function measureMargins(page, pageNum) {
    if (boundsByPage.has(pageNum)) return boundsByPage.get(pageNum);
    let margins = null;
    try {
      const base = page.getViewport({ scale: 1 });
      baseViewportByPage.set(pageNum, base);
      const thumbScale = Math.min(0.4, 96 / Math.max(1, base.width));
      const tv = page.getViewport({ scale: thumbScale });
      const w = Math.max(1, Math.ceil(tv.width));
      const h = Math.max(1, Math.ceil(tv.height));
      const probe = document.createElement('canvas');
      probe.width = w;
      probe.height = h;
      const ctx = probe.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      await page.render({ canvasContext: ctx, viewport: tv }).promise;
      const pixels = ctx.getImageData(0, 0, w, h).data;
      let left = w, right = 0;
      const stepY = h > 80 ? 2 : 1;
      for (let y = 0; y < h; y += stepY) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const i = (row + x) * 4;
          if (pixels[i] >= 250 && pixels[i + 1] >= 250 && pixels[i + 2] >= 250) continue;
          if (x < left) left = x;
          if (x + 1 > right) right = x + 1;
        }
      }
      if (left < right) {
        const span = Math.max(0.5, (right - left) / w + 0.04);
        if (span < 0.96) {
          margins = { span, start: Math.max(0, Math.min(1 - span, (left + right) / (2 * w) - span / 2)) };
        }
      }
    } catch {
      margins = null;
    }
    boundsByPage.set(pageNum, margins);
    return margins;
  }

  function syncOverlayForSlot(slot) {
    const pageNum = Number(slot.dataset.page);
    const base = baseViewportByPage.get(pageNum);
    const svg = slot.querySelector('.pdf-annot-svg');
    const txt = slot.querySelector('.pdf-text-layer');
    const notesLayer = slot.querySelector('.pdf-notes-layer');
    if (!base || !svg) return;

    const svgW = Math.round(base.width);
    const svgH = Math.round(base.height);
    svg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
    const interactive = ['ink', 'highlight', 'underline', 'text', 'note', 'sign', 'eraser'].includes(docState.tool);
    svg.classList.toggle('interactive', interactive);
    if (txt) {
      const selActive = docState.tool === 'select';
      txt.classList.toggle('selectable', selActive);
    }

    const crop = slot._crop;
    if (crop) {
      const wPct = 100 / crop.span + '%';
      const mlPct = -100 * crop.start / crop.span + '%';
      [svg, txt, slot.querySelector('.pdf-form-layer'), notesLayer].forEach(el => {
        if (!el) return;
        el.style.width = wPct;
        el.style.marginLeft = mlPct;
      });
    } else {
      [svg, txt, slot.querySelector('.pdf-form-layer'), notesLayer].forEach(el => {
        if (!el) return;
        el.style.width = '100%';
        el.style.marginLeft = '0';
      });
    }

    const pageAnnots = docState.annotations.filter(a => a.pageNum === pageNum);
    const matchList = docState.searchMatches.filter(m => m.pageNum === pageNum);
    const parts = [];
    for (const m of matchList) {
      const isCur = docState.searchMatches[docState.searchIndex] === m;
      parts.push(`<rect x="${m.x}" y="${m.y}" width="${m.w}" height="${m.h}" fill="${isCur ? 'rgba(249,115,22,0.45)' : 'rgba(250,204,21,0.38)'}" stroke="${isCur ? '#ea580c' : 'none'}" stroke-width="1.5" rx="2"/>`);
    }
    for (const a of pageAnnots) {
      if (a.type === 'highlight') {
        parts.push(`<rect data-aid="${a.id}" x="${a.rect.x}" y="${a.rect.y}" width="${a.rect.w}" height="${a.rect.h}" fill="${a.color}" fill-opacity="0.38" rx="2"/>`);
      } else if (a.type === 'underline') {
        const y = a.rect.y + a.rect.h;
        parts.push(`<line data-aid="${a.id}" x1="${a.rect.x}" y1="${y}" x2="${a.rect.x + a.rect.w}" y2="${y}" stroke="${a.color}" stroke-width="2.4" stroke-linecap="round"/>`);
      } else if (a.type === 'ink' || a.type === 'sign-ink') {
        if (a.points?.length > 1) {
          const d = a.points.map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
          parts.push(`<path data-aid="${a.id}" d="${d}" fill="none" stroke="${a.color}" stroke-width="${a.width || 3}" stroke-linecap="round" stroke-linejoin="round"/>`);
        }
      } else if (a.type === 'text') {
        const lines = String(a.text || '').split('\n');
        const fontSize = a.fontSize || 14;
        const textHtml = lines.map((line, i) =>
          `<tspan x="${a.x}" dy="${i === 0 ? 0 : fontSize * 1.25}">${line.replace(/[<>&]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch]))}</tspan>`
        ).join('');
        parts.push(`<text data-aid="${a.id}" x="${a.x}" y="${a.y}" fill="${a.color || '#111827'}" font-size="${fontSize}" font-weight="600" font-family="sans-serif">${textHtml}</text>`);
      } else if (a.type === 'note') {
        parts.push(`<circle data-aid="${a.id}" cx="${a.x}" cy="${a.y}" r="11" fill="#f59e0b" stroke="#ffffff" stroke-width="2"/>`);
        parts.push(`<text data-aid="${a.id}" x="${a.x}" y="${a.y + 4}" text-anchor="middle" fill="#ffffff" font-size="12" font-weight="700">💬</text>`);
      }
    }
    svg.innerHTML = parts.join('');
  }

  function clientToViewport(svg, clientX, clientY) {
    const r = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    const w = vb?.width || r.width || 1;
    const h = vb?.height || r.height || 1;
    return {
      x: Math.max(0, Math.min(w, ((clientX - r.left) / Math.max(1, r.width)) * w)),
      y: Math.max(0, Math.min(h, ((clientY - r.top) / Math.max(1, r.height)) * h))
    };
  }

  function wireSlotInteractions(slot) {
    const svg = slot.querySelector('.pdf-annot-svg');
    if (!svg || svg.dataset.wired === '1') return;
    svg.dataset.wired = '1';
    const pageNum = Number(slot.dataset.page);
    let draftAnnot = null;
    let draftPath = null;
    let startPt = null;

    svg.addEventListener('pointerdown', event => {
      const tool = docState.tool;
      if (tool === 'hand' || tool === 'select') return;
      if (event.button > 0) return;
      event.preventDefault();
      svg.setPointerCapture?.(event.pointerId);
      const pt = clientToViewport(svg, event.clientX, event.clientY);

      if (tool === 'eraser') {
        const hit = event.target?.closest?.('[data-aid]');
        if (hit) {
          pushUndo();
          docState.annotations = docState.annotations.filter(a => a.id !== hit.dataset.aid);
          syncOverlayForSlot(slot);
          return;
        }
        // Fuzzy radius erase nearby ink/marks
        const target = docState.annotations.find(a => {
          if (a.pageNum !== pageNum) return false;
          if (a.points) return a.points.some(p => Math.hypot(p.x - pt.x, p.y - pt.y) < 16);
          if (a.rect) return pt.x >= a.rect.x - 8 && pt.x <= a.rect.x + a.rect.w + 8 && pt.y >= a.rect.y - 8 && pt.y <= a.rect.y + a.rect.h + 8;
          return Math.hypot((a.x || 0) - pt.x, (a.y || 0) - pt.y) < 22;
        });
        if (target) {
          pushUndo();
          docState.annotations = docState.annotations.filter(a => a.id !== target.id);
          syncOverlayForSlot(slot);
        }
        return;
      }

      if (tool === 'text') {
        const text = window.prompt('Enter text to place on page:', '');
        if (text && text.trim()) {
          pushUndo();
          docState.annotations.push({
            id: newAnnotId(), pageNum, type: 'text',
            x: pt.x, y: pt.y, text: text.trim(), color: docState.color === '#e11d48' ? '#111827' : docState.color, fontSize: 15
          });
          syncOverlayForSlot(slot);
        }
        return;
      }

      if (tool === 'note') {
        const existingHit = event.target?.closest?.('[data-aid]');
        const existing = existingHit && docState.annotations.find(a => a.id === existingHit.dataset.aid && a.type === 'note');
        if (existing) {
          const updated = window.prompt('Edit sticky note:', existing.text || '');
          if (updated !== null && updated.trim()) {
            pushUndo();
            existing.text = updated.trim();
            syncOverlayForSlot(slot);
          }
          return;
        }
        const text = window.prompt('Sticky note text:', '');
        if (text && text.trim()) {
          pushUndo();
          docState.annotations.push({ id: newAnnotId(), pageNum, type: 'note', x: pt.x, y: pt.y, text: text.trim() });
          syncOverlayForSlot(slot);
        }
        return;
      }

      if (tool === 'sign') {
        if (!docState.savedSignatureStrokes?.length) {
          openSignaturePad(strokes => {
            if (!strokes.length) return;
            docState.savedSignatureStrokes = strokes;
            placeSignatureAt(pageNum, pt, strokes);
            syncOverlayForSlot(slot);
          });
        } else {
          placeSignatureAt(pageNum, pt, docState.savedSignatureStrokes);
          syncOverlayForSlot(slot);
        }
        return;
      }

      if (tool === 'ink') {
        startPt = pt;
        draftAnnot = {
          id: newAnnotId(), pageNum, type: 'ink',
          color: docState.color, width: docState.strokeWidth,
          points: [pt]
        };
        draftPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        draftPath.setAttribute('fill', 'none');
        draftPath.setAttribute('stroke', draftAnnot.color);
        draftPath.setAttribute('stroke-width', String(draftAnnot.width));
        draftPath.setAttribute('stroke-linecap', 'round');
        draftPath.setAttribute('stroke-linejoin', 'round');
        draftPath.setAttribute('d', `M${pt.x.toFixed(1)},${pt.y.toFixed(1)}`);
        svg.appendChild(draftPath);
      } else if (tool === 'highlight' || tool === 'underline') {
        startPt = pt;
        draftAnnot = {
          id: newAnnotId(), pageNum, type: tool,
          color: tool === 'highlight' ? docState.highlightColor : docState.color,
          rect: { x: pt.x, y: pt.y, w: 4, h: tool === 'highlight' ? 16 : 12 }
        };
        draftPath = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        draftPath.setAttribute('fill', draftAnnot.color);
        draftPath.setAttribute('fill-opacity', tool === 'highlight' ? '0.38' : '0.22');
        draftPath.setAttribute('x', String(pt.x));
        draftPath.setAttribute('y', String(pt.y - 8));
        draftPath.setAttribute('width', '4');
        draftPath.setAttribute('height', '16');
        svg.appendChild(draftPath);
      }
    });

    svg.addEventListener('pointermove', event => {
      if (!draftAnnot || !draftPath) return;
      const pt = clientToViewport(svg, event.clientX, event.clientY);
      if (draftAnnot.type === 'ink') {
        const last = draftAnnot.points[draftAnnot.points.length - 1];
        if (Math.hypot(pt.x - last.x, pt.y - last.y) < 1.5) return;
        draftAnnot.points.push(pt);
        draftPath.setAttribute('d', draftPath.getAttribute('d') + ` L${pt.x.toFixed(1)},${pt.y.toFixed(1)}`);
      } else {
        const x = Math.min(startPt.x, pt.x);
        const y = Math.min(startPt.y, pt.y) - 6;
        const w = Math.max(8, Math.abs(pt.x - startPt.x));
        const h = Math.max(14, Math.abs(pt.y - startPt.y) + 12);
        draftAnnot.rect = { x, y, w, h };
        draftPath.setAttribute('x', String(x));
        draftPath.setAttribute('y', String(y));
        draftPath.setAttribute('width', String(w));
        draftPath.setAttribute('height', String(h));
      }
    });

    const finishDraft = () => {
      if (!draftAnnot) return;
      if (draftAnnot.type === 'ink' && draftAnnot.points.length === 1) {
        draftAnnot.points.push({ x: draftAnnot.points[0].x + 0.5, y: draftAnnot.points[0].y + 0.5 });
      }
      pushUndo();
      docState.annotations.push(draftAnnot);
      draftAnnot = null;
      draftPath = null;
      startPt = null;
      syncOverlayForSlot(slot);
    };
    svg.addEventListener('pointerup', finishDraft);
    svg.addEventListener('pointercancel', () => {
      if (draftPath) draftPath.remove();
      draftAnnot = null;
      draftPath = null;
    });
  }

  function placeSignatureAt(pageNum, pt, strokes) {
    pushUndo();
    const w = 130, h = 52;
    for (const stroke of strokes) {
      docState.annotations.push({
        id: newAnnotId(), pageNum, type: 'sign-ink',
        color: '#0f172a', width: 2.2,
        points: stroke.map(p => ({ x: pt.x - w / 2 + p.x * w, y: pt.y - h / 2 + p.y * h }))
      });
    }
  }

  function openSignaturePad(onConfirm) {
    if (typeof window.showModal !== 'function') return;
    const strokes = [];
    let activeStroke = null;
    window.showModal('Draw Signature', `
      <div style="display:flex;flex-direction:column;gap:8px;">
        <div style="font-size:12.5px;color:var(--muted);">Sign below with your finger or stylus, then tap Apply.</div>
        <canvas class="pdf-sig-canvas" width="520" height="220"></canvas>
      </div>`, [
      { label: 'Clear', onClick: () => openSignaturePad(onConfirm) },
      { label: 'Cancel' },
      { label: 'Apply Signature', primary: true, onClick: () => onConfirm(strokes) }
    ]);
    const canvas = document.querySelector('.pdf-sig-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const norm = e => {
      const r = canvas.getBoundingClientRect();
      return {
        cx: ((e.clientX - r.left) / r.width) * canvas.width,
        cy: ((e.clientY - r.top) / r.height) * canvas.height,
        nx: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
        ny: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
      };
    };
    canvas.addEventListener('pointerdown', e => {
      e.preventDefault();
      canvas.setPointerCapture?.(e.pointerId);
      const p = norm(e);
      activeStroke = [{ x: p.nx, y: p.ny }];
      ctx.beginPath();
      ctx.moveTo(p.cx, p.cy);
    });
    canvas.addEventListener('pointermove', e => {
      if (!activeStroke) return;
      const p = norm(e);
      activeStroke.push({ x: p.nx, y: p.ny });
      ctx.lineTo(p.cx, p.cy);
      ctx.stroke();
    });
    const end = () => {
      if (activeStroke?.length) strokes.push(activeStroke);
      activeStroke = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  async function populateTextAndForms(slot, page, base) {
    const pageNum = Number(slot.dataset.page);
    const txtLayer = slot.querySelector('.pdf-text-layer');
    const formLayer = slot.querySelector('.pdf-form-layer');
    if (!txtLayer || slot.dataset.metaLoaded === '1') return;
    slot.dataset.metaLoaded = '1';

    try {
      const textContent = await page.getTextContent();
      if (signal.aborted) return;
      const rW = slot.clientWidth || view.clientWidth || 320;
      const span = slot._crop?.span || 1;
      const cssScale = (rW / (span * base.width));
      const tv = page.getViewport({ scale: cssScale });
      txtLayer.replaceChildren();
      const layer = new TextLayer({
        textContentSource: textContent,
        container: txtLayer,
        viewport: tv
      });
      await layer.render();
    } catch { /* non-critical for image-only scans */ }

    try {
      const widgets = await page.getAnnotations();
      if (signal.aborted || !formLayer) return;
      formLayer.replaceChildren();
      for (const w of widgets) {
        if (w.subtype !== 'Widget' || !w.fieldName || !w.rect) continue;
        const [x1, y1, x2, y2] = base.convertToViewportRectangle(w.rect);
        const left = (Math.min(x1, x2) / base.width) * 100;
        const top = (Math.min(y1, y2) / base.height) * 100;
        const width = (Math.abs(x2 - x1) / base.width) * 100;
        const height = (Math.abs(y2 - y1) / base.height) * 100;

        if (w.checkBox) {
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.className = 'pdf-form-widget';
          cb.checked = w.fieldName in docState.formValues ? !!docState.formValues[w.fieldName] : !!w.fieldValue;
          cb.setAttribute('aria-label', w.fieldName);
          cb.style.cssText = `left:${left}%;top:${top}%;width:${Math.max(width, 4)}%;height:${Math.max(height, 3)}%;`;
          cb.onchange = () => {
            pushUndo();
            docState.formValues[w.fieldName] = cb.checked;
          };
          formLayer.appendChild(cb);
        } else {
          const inp = document.createElement('input');
          inp.type = 'text';
          inp.className = 'pdf-form-widget';
          inp.value = w.fieldName in docState.formValues ? String(docState.formValues[w.fieldName]) : String(w.fieldValue || '');
          inp.setAttribute('aria-label', w.fieldName);
          inp.style.cssText = `left:${left}%;top:${top}%;width:${Math.max(width, 8)}%;height:${Math.max(height, 3.2)}%;`;
          inp.onchange = () => {
            pushUndo();
            docState.formValues[w.fieldName] = inp.value;
          };
          formLayer.appendChild(inp);
        }
      }
    } catch { /* non-critical */ }
  }

  // Size pages independently so landscape sheets and rotated scans also fit cleanly.
  // Keep rendered bitmaps visible during zoom/resize until replacements complete.
  const active = new Map();
  let visibleSlots = new Set();
  function release(slot, keepDom = false) {
    const entry = active.get(slot);
    if (entry) {
      active.delete(slot);
      try { entry.task?.cancel(); } catch {}
      try { entry.page?.cleanup(); } catch {}
    }
    if (!keepDom) {
      slot.dataset.metaLoaded = '0';
      slot.querySelector('canvas.pdf-canvas')?.remove();
    }
  }

  function ensureSlotLayers(slot) {
    if (slot.querySelector('.pdf-annot-svg')) return;
    slot.innerHTML = `
      <div class="pdf-text-layer"></div>
      <svg class="pdf-annot-svg"></svg>
      <div class="pdf-form-layer"></div>`;
    wireSlotInteractions(slot);
  }

  async function paint(slot) {
    const prevEntry = active.get(slot);
    if (prevEntry) {
      try { prevEntry.task?.cancel(); } catch {}
    }
    const entry = {};
    active.set(slot, entry);
    try {
      ensureSlotLayers(slot);
      const pageNum = Number(slot.dataset.page);
      const page = await pdf.getPage(pageNum);
      if (active.get(slot) !== entry || signal.aborted) return;
      entry.page = page;
      const base = page.getViewport({ scale: 1 });
      baseViewportByPage.set(pageNum, base);
      const crop = fitContent ? await measureMargins(page, pageNum) : null;
      slot._crop = crop;
      if (active.get(slot) !== entry || signal.aborted) return;
      const span = crop ? crop.span : 1;
      slot.style.aspectRatio = span * base.width + ' / ' + base.height;
      const targetWidth = Math.max(120, slot.clientWidth || view.clientWidth || 320);
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      const scale = Math.min(
        targetWidth * dpr / (span * base.width),
        Math.sqrt(3200000 / Math.max(1, base.width * base.height)),
        3072 / Math.max(1, base.width, base.height)
      );
      const viewport = page.getViewport({ scale: Math.max(0.25, scale) });
      const canvas = document.createElement('canvas');
      canvas.className = 'pdf-canvas';
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      entry.task = page.render({ canvasContext: canvas.getContext('2d'), viewport });
      await entry.task.promise;
      if (active.get(slot) !== entry || signal.aborted) return;
      if (crop) {
        canvas.style.width = 100 / span + '%';
        canvas.style.marginLeft = -100 * crop.start / span + '%';
      }
      const oldCanvas = slot.querySelector('canvas.pdf-canvas');
      if (oldCanvas) oldCanvas.replaceWith(canvas);
      else slot.prepend(canvas);
      syncOverlayForSlot(slot);
      populateTextAndForms(slot, page, base);
    } catch (error) {
      if (error?.name === 'RenderingCancelledException') return;
      if (active.get(slot) === entry && !slot.querySelector('canvas.pdf-canvas')) {
        slot.textContent = 'Could not display page ' + slot.dataset.page + '.';
      }
    }
  }

  let observer = null;
  function buildSlots() {
    observer?.disconnect();
    for (const s of Array.from(active.keys())) release(s, false);
    pages.replaceChildren();
    visibleSlots.clear();

    observer = new IntersectionObserver(entries => {
      if (signal.aborted) return;
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) {
          visibleSlots.delete(target);
          release(target, false);
        } else {
          visibleSlots.add(target);
          if (!active.has(target)) paint(target);
        }
      }
    }, { root: view, rootMargin: '280px 0px' });

    for (let number = 1; number <= pdf.numPages; number++) {
      const slot = document.createElement('div');
      slot.className = 'pdf-sheet';
      slot.dataset.page = number;
      slot.setAttribute('role', 'img');
      slot.setAttribute('aria-label', 'Page ' + number);
      pages.appendChild(slot);
      observer.observe(slot);
    }
  }
  buildSlots();

  function updatePage() {
    const line = view.scrollTop + Math.min(96, view.clientHeight * 0.35);
    const slots = pages.children;
    if (!slots.length) return;
    current = Math.max(0, Math.min(current, slots.length - 1));
    while (current > 0 && slots[current].offsetTop > line) current--;
    while (current + 1 < slots.length && slots[current + 1].offsetTop <= line) current++;
    const label = (current + 1) + ' / ' + pdf.numPages;
    count.dataset.page = String(current + 1);
    if (count.value !== label) count.value = label;
    prev.disabled = current === 0;
    next.disabled = current === pdf.numPages - 1;
    onPageChange?.(current + 1, pdf.numPages);
  }

  function goToPage(pageNumber) {
    if (!pages.children.length) return;
    const idx = Math.max(0, Math.min(pdf.numPages - 1, Math.round(pageNumber) - 1));
    current = idx;
    view.scrollTop = Math.max(0, pages.children[idx].offsetTop - 8);
    updatePage();
  }

  view.onscroll = () => {
    if (view.clientWidth === lastWidth) updatePage();
  };
  prev.onclick = () => goToPage(current);
  next.onclick = () => goToPage(current + 2);
  jump.onclick = () => {
    if (pdf.numPages <= 1 && !onOpenPages) return;
    if (onOpenPages) return onOpenPages();
    const val = window.prompt('Go to page (1–' + pdf.numPages + '):', String(current + 1));
    const num = Number(val);
    if (Number.isFinite(num) && num >= 1) goToPage(num);
  };
  toolsBtn.onclick = () => onOpenTools?.();

  let refreshTimer;
  let lastWidth = 0;
  function refresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      const targets = visibleSlots.size ? Array.from(visibleSlots) : Array.from(active.keys());
      for (const slot of targets) paint(slot);
      updatePage();
    }, 130);
  }

  const resize = new ResizeObserver(() => {
    if (!view.clientWidth || !pages.lastElementChild) return;
    if (pdf.numPages > 1) {
      pages.style.paddingBottom = Math.max(8, view.clientHeight - pages.lastElementChild.offsetHeight - 8) + 'px';
    }
    if (lastWidth && lastWidth !== view.clientWidth && pages.children[current]) {
      view.scrollTop = Math.max(0, pages.children[current].offsetTop - 8);
      refresh();
    }
    lastWidth = view.clientWidth;
    updatePage();
  });
  resize.observe(view);

  function setZoom(value, x = view.clientWidth / 2, y = view.clientHeight / 2) {
    const before = zoom;
    const left = view.scrollLeft;
    const top = view.scrollTop;
    zoom = Math.max(1, Math.min(4, value));
    const zoomed = zoom > 1.01;
    view.classList.toggle('zoomed', zoomed);
    view.style.touchAction = zoomed ? 'pan-x pan-y' : 'pan-y';
    pages.style.width = zoom * 100 + '%';
    minus.disabled = !zoomed;
    plus.disabled = zoom >= 3.99;
    fit.textContent = zoomed ? Math.round(zoom * 100) + '%' : (fitContent ? 'Full' : 'Fit');
    fit.title = zoomed ? 'Reset zoom to Fit width' : (fitContent ? 'Show full page width' : 'Trim extra side margins');
    view.scrollLeft = (left + x) * zoom / before - x;
    view.scrollTop = (top + y) * zoom / before - y;
    if (Math.abs(before - zoom) > 0.01) refresh();
  }
  minus.onclick = () => setZoom(zoom - 0.35);
  plus.onclick = () => setZoom(zoom + 0.35);
  fit.onclick = () => {
    fitContent = zoom > 1.01 ? false : !fitContent;
    setZoom(1);
    refresh();
  };

  view.addEventListener('dblclick', event => {
    if (docState.tool !== 'hand' && docState.tool !== 'select') return;
    const rect = view.getBoundingClientRect();
    setZoom(zoom > 1.05 ? 1 : 2, event.clientX - rect.left, event.clientY - rect.top);
  });

  const distance = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  let pinchStart;
  view.addEventListener('touchstart', event => {
    pinchStart = event.touches.length === 2 ? distance(...event.touches) / zoom : 0;
  }, { passive: true });
  view.addEventListener('touchmove', event => {
    if (!pinchStart || event.touches.length !== 2) return;
    if (event.cancelable) event.preventDefault();
    const [a, b] = event.touches;
    const rect = view.getBoundingClientRect();
    setZoom(distance(a, b) / pinchStart,
      (a.clientX + b.clientX) / 2 - rect.left, (a.clientY + b.clientY) / 2 - rect.top);
  }, { passive: false });

  function renderSubbar() {
    const t = docState.tool;
    if (t === 'ink') {
      ctxBar.hidden = false;
      ctxBar.innerHTML = `
        ${['#e11d48', '#1d4ed8', '#111827', '#15803d', '#f59e0b'].map(c =>
          `<button class="pdf-swatch ${docState.color === c ? 'active' : ''}" data-sw="${c}" style="background:${c};" aria-label="Ink color ${c}"></button>`
        ).join('')}
        ${[[2, 'Thin'], [3.5, 'Med'], [6, 'Bold']].map(([w, lbl]) =>
          `<button class="pdf-sub-pill ${Math.abs(docState.strokeWidth - w) < 0.8 ? 'active' : ''}" data-sw-w="${w}">${lbl}</button>`
        ).join('')}
        <button class="pdf-sub-pill" data-sub-done>Done</button>`;
    } else if (t === 'highlight' || t === 'underline') {
      ctxBar.hidden = false;
      const cur = t === 'highlight' ? docState.highlightColor : docState.color;
      ctxBar.innerHTML = `
        ${['#fde047', '#86efac', '#93c5fd', '#f9a8d4', '#e11d48'].map(c =>
          `<button class="pdf-swatch ${cur === c ? 'active' : ''}" data-sw="${c}" style="background:${c};" aria-label="Mark color ${c}"></button>`
        ).join('')}
        <span style="font-size:12px;color:var(--muted);flex-shrink:0;">Drag across page to mark</span>
        <button class="pdf-sub-pill" data-sub-done>Done</button>`;
    } else if (t === 'text' || t === 'note' || t === 'sign' || t === 'eraser') {
      const hintMap = {
        text: 'Tap page to place text',
        note: 'Tap page to add or edit note',
        sign: 'Tap page to place signature',
        eraser: 'Tap any mark or ink stroke to erase'
      };
      ctxBar.hidden = false;
      ctxBar.innerHTML = `
        <span style="font-size:12.5px;color:var(--text2);flex:1;">${hintMap[t]}</span>
        <button class="pdf-sub-pill" data-sub-done>Done (Hand)</button>`;
    } else if (t === 'search') {
      ctxBar.hidden = false;
      const status = docState.searchMatches.length
        ? `${docState.searchIndex + 1}/${docState.searchMatches.length}`
        : (docState.searchQuery ? '0' : '');
      ctxBar.innerHTML = `
        <input class="field-input" id="pdf-inline-find" value="${docState.searchQuery.replace(/"/g, '&quot;')}" placeholder="Find in PDF…" style="flex:1;min-width:110px;height:36px;font-size:14px;">
        <span style="font-size:12px;color:var(--muted);">${status}</span>
        <button class="pdf-sub-pill" data-find-prev>▲</button>
        <button class="pdf-sub-pill" data-find-next>▼</button>
        <button class="pdf-sub-pill" data-sub-done>✕</button>`;
      const inp = ctxBar.querySelector('#pdf-inline-find');
      inp.focus();
      inp.oninput = () => runSearch(inp.value);
      ctxBar.querySelector('[data-find-prev]').onclick = () => stepSearch(-1);
      ctxBar.querySelector('[data-find-next]').onclick = () => stepSearch(1);
    } else {
      ctxBar.hidden = true;
      ctxBar.replaceChildren();
    }

    ctxBar.querySelectorAll('[data-sw]').forEach(btn => {
      btn.onclick = () => {
        if (docState.tool === 'highlight') docState.highlightColor = btn.dataset.sw;
        else docState.color = btn.dataset.sw;
        renderSubbar();
      };
    });
    ctxBar.querySelectorAll('[data-sw-w]').forEach(btn => {
      btn.onclick = () => {
        docState.strokeWidth = Number(btn.dataset.swW);
        renderSubbar();
      };
    });
    ctxBar.querySelector('[data-sub-done]')?.addEventListener('click', () => {
      if (docState.tool === 'search') {
        docState.searchQuery = '';
        docState.searchMatches = [];
        for (const s of pages.children) syncOverlayForSlot(s);
      }
      setTool('hand');
    });
  }

  function setTool(nextTool) {
    docState.tool = nextTool;
    modeStrip.querySelectorAll('[data-pdf-tool]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.pdfTool === nextTool);
    });
    for (const slot of pages.children) syncOverlayForSlot(slot);
    renderSubbar();
    onToolChange?.(nextTool);
  }

  modeStrip.querySelectorAll('[data-pdf-tool]').forEach(btn => {
    btn.onclick = () => setTool(btn.dataset.pdfTool);
  });
  modeStrip.querySelector('[data-pdf-pages]')?.addEventListener('click', () => onOpenPages?.());

  async function runSearch(query) {
    docState.searchQuery = query.trim();
    docState.searchMatches = [];
    docState.searchIndex = -1;
    if (!docState.searchQuery) {
      for (const s of pages.children) syncOverlayForSlot(s);
      return;
    }
    const qLower = docState.searchQuery.toLowerCase();
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const base = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      for (const item of tc.items) {
        if (!item.str || !item.str.toLowerCase().includes(qLower)) continue;
        const [x, y] = base.convertToViewportPoint(item.transform[4], item.transform[5]);
        const h = Math.max(10, Math.abs(item.height || item.transform[3] || 12));
        const w = Math.max(16, item.width || item.str.length * 6);
        docState.searchMatches.push({ pageNum: p, x, y: y - h, w, h });
      }
    }
    if (docState.searchMatches.length) stepSearch(1);
    else {
      for (const s of pages.children) syncOverlayForSlot(s);
      renderSubbar();
    }
  }

  function stepSearch(delta) {
    if (!docState.searchMatches.length) return;
    docState.searchIndex = (docState.searchIndex + delta + docState.searchMatches.length) % docState.searchMatches.length;
    const m = docState.searchMatches[docState.searchIndex];
    goToPage(m.pageNum);
    for (const s of pages.children) syncOverlayForSlot(s);
    const status = ctxBar.querySelector('span');
    if (status) status.textContent = `${docState.searchIndex + 1}/${docState.searchMatches.length}`;
  }

  // Remap normalized annotations cleanly when pages are rotated/deleted/inserted/reordered
  async function commitStructuralBytes(nextBytes, reloadPageNum = current + 1) {
    pushUndo();
    currentBytes = new Uint8Array(nextBytes);
    boundsByPage.clear();
    baseViewportByPage.clear();
    pdf = await loadPdfDoc(currentBytes, passwordPrompted || undefined);
    buildSlots();
    goToPage(Math.max(1, Math.min(pdf.numPages, reloadPageNum)));
    updatePage();
  }

  async function applyPageTransform(fn, targetPageNum = current + 1) {
    if (docState.annotations.length || Object.keys(docState.formValues).length) {
      await exportPdfBytes();
    }
    const { PDFDocument, degrees } = await loadPdfLib();
    const doc = await PDFDocument.load(currentBytes, { ignoreEncryption: true });
    const result = await fn(doc, degrees, PDFDocument);
    const nextBytes = await doc.save();
    await commitStructuralBytes(nextBytes, result?.pageNum || targetPageNum);
    markDirty(true);
  }

  async function exportPdfBytes() {
    const { PDFDocument, StandardFonts, rgb } = await loadPdfLib();
    const doc = await PDFDocument.load(currentBytes, { ignoreEncryption: true });
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const pdfPages = doc.getPages();

    // Commit form widget values
    try {
      const form = doc.getForm();
      for (const [name, val] of Object.entries(docState.formValues)) {
        try {
          if (typeof val === 'boolean') {
            const cb = form.getCheckBox(name);
            if (val) cb.check(); else cb.uncheck();
          } else {
            form.getTextField(name).setText(String(val || ''));
          }
        } catch { /* field type mismatch */ }
      }
    } catch { /* PDF has no AcroForm */ }

    // Commit vector annotations per page using PDF.js viewport->pdfPoint transform
    for (const a of docState.annotations) {
      const targetPage = pdfPages[a.pageNum - 1];
      if (!targetPage) continue;
      const pdfJsPage = await pdf.getPage(a.pageNum);
      const vp = pdfJsPage.getViewport({ scale: 1 });
      const toPt = (vx, vy) => vp.convertToPdfPoint(vx, vy);
      const [r, g, b] = hexToRgbTuple(a.color);

      if (a.type === 'highlight' || a.type === 'underline') {
        const p1 = toPt(a.rect.x, a.rect.y);
        const p2 = toPt(a.rect.x + a.rect.w, a.rect.y + a.rect.h);
        const x = Math.min(p1[0], p2[0]);
        const y = Math.min(p1[1], p2[1]);
        const w = Math.max(2, Math.abs(p2[0] - p1[0]));
        const h = Math.max(2, Math.abs(p2[1] - p1[1]));
        if (a.type === 'highlight') {
          targetPage.drawRectangle({ x, y, width: w, height: h, color: rgb(r, g, b), opacity: 0.35 });
        } else {
          targetPage.drawLine({ start: { x, y }, end: { x: x + w, y }, thickness: 2, color: rgb(r, g, b) });
        }
      } else if ((a.type === 'ink' || a.type === 'sign-ink') && a.points?.length > 1) {
        for (let i = 1; i < a.points.length; i++) {
          const s = toPt(a.points[i - 1].x, a.points[i - 1].y);
          const e = toPt(a.points[i].x, a.points[i].y);
          targetPage.drawLine({
            start: { x: s[0], y: s[1] },
            end: { x: e[0], y: e[1] },
            thickness: a.width || 2.5,
            color: rgb(r, g, b)
          });
        }
      } else if (a.type === 'text') {
        const pt = toPt(a.x, a.y);
        const safeText = String(a.text || '').replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?');
        targetPage.drawText(safeText, { x: pt[0], y: pt[1], size: a.fontSize || 14, font, color: rgb(r, g, b) });
      } else if (a.type === 'note') {
        const pt = toPt(a.x, a.y);
        targetPage.drawCircle({ x: pt[0], y: pt[1], size: 8, color: rgb(0.96, 0.62, 0.04) });
        const safeNote = String(a.text || '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
        targetPage.drawText('[' + safeNote.slice(0, 60) + ']', { x: pt[0] + 10, y: pt[1] - 4, size: 9, font, color: rgb(0.6, 0.3, 0.02) });
      }
    }

    const outBytes = await doc.save();
    currentBytes = new Uint8Array(outBytes);
    docState.annotations = [];
    docState.formValues = {};
    docState.undoStack = [];
    docState.redoStack = [];
    markDirty(false);
    boundsByPage.clear();
    pdf = await loadPdfDoc(currentBytes, passwordPrompted || undefined);
    buildSlots();
    goToPage(current + 1);
    return currentBytes;
  }

  const controller = {
    setTool,
    undo() {
      if (!docState.undoStack.length) return false;
      docState.redoStack.push(cloneSnapshot());
      const prevSnap = docState.undoStack.pop();
      docState.annotations = prevSnap.annotations;
      docState.formValues = prevSnap.formValues;
      markDirty(docState.undoStack.length > 0);
      for (const s of pages.children) { s.dataset.metaLoaded = '0'; syncOverlayForSlot(s); }
      return true;
    },
    redo() {
      if (!docState.redoStack.length) return false;
      docState.undoStack.push(cloneSnapshot());
      const nextSnap = docState.redoStack.pop();
      docState.annotations = nextSnap.annotations;
      docState.formValues = nextSnap.formValues;
      markDirty(true);
      for (const s of pages.children) { s.dataset.metaLoaded = '0'; syncOverlayForSlot(s); }
      return true;
    },
    goToPage,
    prevPage: () => goToPage(current),
    nextPage: () => goToPage(current + 2),
    zoomIn: () => setZoom(zoom + 0.35),
    zoomOut: () => setZoom(zoom - 0.35),
    fitWidth: () => { fitContent = false; setZoom(1); refresh(); },
    toggleTrim: () => { fitContent = !fitContent; setZoom(1); refresh(); },
    openSearch: () => setTool('search'),
    rotatePage: (idx = current) => applyPageTransform((doc, degrees) => {
      const p = doc.getPage(Math.max(0, Math.min(doc.getPageCount() - 1, idx)));
      p.setRotation(degrees(((p.getRotation()?.angle || 0) + 90) % 360));
      return { pageNum: idx + 1 };
    }, idx + 1),
    insertBlankPage: (afterIdx = current) => applyPageTransform(doc => {
      const ref = doc.getPage(Math.max(0, Math.min(doc.getPageCount() - 1, afterIdx)));
      const { width, height } = ref.getSize();
      doc.insertPage(afterIdx + 1, [width, height]);
      return { pageNum: afterIdx + 2 };
    }, afterIdx + 2),
    deletePage: async (idx = current) => {
      if (pdf.numPages <= 1) throw new Error('Cannot delete the only page in a PDF.');
      await applyPageTransform(doc => {
        doc.removePage(idx);
        return { pageNum: Math.min(idx + 1, doc.getPageCount()) };
      }, idx + 1);
    },
    movePage: (idx, delta) => applyPageTransform(doc => {
      const target = idx + delta;
      if (target < 0 || target >= doc.getPageCount()) return { pageNum: idx + 1 };
      const page = doc.getPage(idx);
      doc.removePage(idx);
      doc.insertPage(target, page);
      return { pageNum: target + 1 };
    }, idx + delta + 1),
    mergeBytes: async extraBytes => applyPageTransform(async (doc, _degrees, PDFDocument) => {
      const src = await PDFDocument.load(extraBytes, { ignoreEncryption: true });
      const copied = await doc.copyPages(src, src.getPageIndices());
      copied.forEach(p => doc.addPage(p));
      return { pageNum: doc.getPageCount() };
    }),
    renderThumb: async (pageNum, canvas) => {
      const page = await pdf.getPage(pageNum);
      const base = page.getViewport({ scale: 1 });
      const scale = 180 / Math.max(1, base.width);
      const vp = page.getViewport({ scale });
      canvas.width = Math.max(1, Math.ceil(vp.width));
      canvas.height = Math.max(1, Math.ceil(vp.height));
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    },
    exportPdfBytes,
    getBytes: () => currentBytes,
    getSummary: () => ({
      page: current + 1,
      pages: pdf.numPages,
      zoom: Math.round(zoom * 100),
      tool: docState.tool,
      dirty: docState.dirty,
      undoCount: docState.undoStack.length,
      redoCount: docState.redoStack.length,
      outline: docState.outline
    })
  };
  pane._pdfController = controller;

  signal.addEventListener('abort', () => {
    clearTimeout(refreshTimer);
    observer?.disconnect();
    resize.disconnect();
    for (const slot of Array.from(active.keys())) release(slot, false);
  }, { once: true });

  setZoom(1);
  if (initialPage > 1) requestAnimationFrame(() => goToPage(initialPage));
  updatePage();
  return controller;
}
