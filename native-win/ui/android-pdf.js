// OpenDesk Android PDF Pro — Touch-Native PDF Viewer & Editor
// Powered by PDF.js (Apache-2.0) + pdf-lib (MIT) + Lucide SVG Icons (ISC).
// Zero emojis; full offline annotation, forms, signatures, text selection markup,
// reading themes, links, stamps, watermarks, page management, and binary PDF saves.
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

const SIG_STORE_KEY = 'od_pdf_saved_sigs_v1';

function ico(name, size = 16) {
  return window.ODIcons?.svg ? window.ODIcons.svg(name, size) : '';
}

function escHtml(str) {
  return String(str ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
}

function hexToRgbTuple(hex) {
  const clean = String(hex || '#facc15').replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean, 16);
  if (!Number.isFinite(n)) return [0.98, 0.8, 0.08];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function toWinAnsiSafe(text) {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?');
}

function newAnnotId() {
  return 'an_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
}

function smoothSvgPath(points) {
  if (!points?.length) return '';
  if (points.length === 1) return `M${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  let d = `M${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q${points[i].x.toFixed(1)},${points[i].y.toFixed(1)} ${midX.toFixed(1)},${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  return d + ` L${last.x.toFixed(1)},${last.y.toFixed(1)}`;
}

function squigglySvgPath(x, y, w) {
  let d = `M${x.toFixed(1)},${y.toFixed(1)}`;
  const step = 4;
  for (let px = x + step, up = true; px <= x + w; px += step, up = !up) {
    d += ` L${Math.min(x + w, px).toFixed(1)},${(y + (up ? -1.8 : 1.8)).toFixed(1)}`;
  }
  return d;
}

export async function showPdf(pane, initialBytes, signal, opts = {}) {
  const { onPageChange, onOpenTools, onOpenPages, onDirtyChange, onToolChange, initialPage, fileName, isBlankNew } = opts;

  if (!isBlankNew && (!initialBytes || !initialBytes.byteLength)) {
    const msg = window.formatOpenDeskError?.('pdf', 'empty', fileName) || { title: "OpenDesk PDF Studio couldn't open this PDF.", reason: 'The file is empty or missing required data.' };
    pane.innerHTML = `<div class="pdf-workspace" style="justify-content:center;padding:24px;"><div class="md-empty-card">${ico('lock', 28)}<strong>${escHtml(msg.title)}</strong><p>${escHtml(msg.reason)}</p><div class="md-empty-btns"><button class="btn btn-p" data-err-open>${ico('folder', 16)} Choose Another File</button><button class="btn" data-err-home>Back to Home</button></div></div></div>`;
    pane.querySelector('[data-err-open]')?.addEventListener('click', () => window.openLocalFileDialog?.());
    pane.querySelector('[data-err-home]')?.addEventListener('click', () => window.activateTab?.(null));
    return null;
  }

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

  function renderErrorState(title, message) {
    pane.innerHTML = `
      <div class="pdf-workspace" style="justify-content:center;padding:24px;">
        <div class="md-empty-card">
          ${ico('lock', 28)}
          <strong>${escHtml(title)}</strong>
          <p>${escHtml(message)}</p>
          <div class="md-empty-btns">
            <button class="btn btn-p" data-err-open>${ico('folder', 16)} Choose Another File</button>
          </div>
        </div>
      </div>`;
    pane.querySelector('[data-err-open]')?.addEventListener('click', () => window.openLocalFileDialog?.());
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
      } catch (pwErr) {
        const msg = window.formatOpenDeskError?.('pdf', pwErr || 'password', fileName) || { title: "OpenDesk PDF Studio couldn't open this PDF.", reason: 'Could not unlock this PDF with the password entered.' };
        renderErrorState(msg.title, msg.reason);
        return;
      }
    } else {
      const msg = window.formatOpenDeskError?.('pdf', err, fileName) || { title: "OpenDesk PDF Studio couldn't open this PDF.", reason: 'The file appears corrupted or uses an unsupported encoding. Try another copy.' };
      renderErrorState(msg.title, msg.reason);
      return;
    }
  }
  if (signal.aborted) return;

  function loadSavedSigs() {
    try { return JSON.parse(localStorage.getItem(SIG_STORE_KEY) || '[]'); } catch { return []; }
  }
  function saveSavedSigs(list) {
    try { localStorage.setItem(SIG_STORE_KEY, JSON.stringify(list.slice(-5))); } catch {}
  }

  const docState = {
    tool: 'hand', // hand | select | highlight | underline | strike | squiggly | ink | shape | text | note | stamp | sign | eraser | search
    shapeKind: 'rect', // rect | circle | line | arrow
    stampLabel: 'APPROVED',
    inkOpacity: 1,
    color: '#e11d48',
    highlightColor: '#fde047',
    strokeWidth: 3.2,
    readingTheme: 'light', // light | sepia | night
    pagedMode: false,
    annotations: [],
    formValues: {},
    undoStack: [],
    redoStack: [],
    dirty: false,
    outline: [],
    searchQuery: '',
    searchMatches: [],
    searchIndex: -1,
    savedSigs: loadSavedSigs(),
    activeSigIdx: 0
  };

  function cloneSnapshot() {
    return {
      annotations: JSON.parse(JSON.stringify(docState.annotations)),
      formValues: JSON.parse(JSON.stringify(docState.formValues))
    };
  }
  function pushUndo() {
    docState.undoStack.push(cloneSnapshot());
    if (docState.undoStack.length > 50) docState.undoStack.shift();
    docState.redoStack = [];
    markDirty(true);
  }
  function markDirty(val) {
    docState.dirty = !!val;
    onDirtyChange?.(docState.dirty);
  }

  const MODES = [
    ['hand', 'hand', 'Hand'],
    ['select', 'select', 'Select'],
    ['highlight', 'highlight', 'Highlight'],
    ['underline', 'underline', 'Underline'],
    ['strike', 'strike', 'Strike'],
    ['squiggly', 'squiggly', 'Wave'],
    ['ink', 'ink', 'Draw'],
    ['shape', 'rect', 'Shapes'],
    ['text', 'text', 'Text'],
    ['note', 'note', 'Note'],
    ['stamp', 'stamp', 'Stamp'],
    ['sign', 'sign', 'Sign'],
    ['eraser', 'eraser', 'Erase']
  ];

  pane.innerHTML = `
    <div class="pdf-workspace">
      <div class="pdf-mode-strip" data-mode-strip role="toolbar" aria-label="PDF editing modes">
        ${MODES.map(([id, iconName, label]) => `
          <button class="pdf-mode-pill ${id === 'hand' ? 'active' : ''}" data-pdf-tool="${id}" aria-label="${label}">
            ${ico(iconName, 15)}<span>${label}</span>
          </button>`).join('')}
        <button class="pdf-mode-pill" data-pdf-pages aria-label="Organize Pages">
          ${ico('pages', 15)}<span>Pages</span>
        </button>
      </div>
      <div class="pdf-scroll" dir="ltr" role="region" aria-label="PDF pages" tabindex="0">
        <div class="pdf-pages"></div>
      </div>
      <div class="pdf-floating-pill" data-float-pill></div>
      <div class="pdf-sel-pop" data-sel-pop hidden>
        <button data-sel-act="copy">${ico('copy', 14)} Copy</button>
        <button data-sel-act="highlight">${ico('highlight', 14)} Highlight</button>
        <button data-sel-act="underline">${ico('underline', 14)} Underline</button>
        <button data-sel-act="strike">${ico('strike', 14)} Strike</button>
      </div>
      <div class="pdf-subbar" data-context-bar hidden></div>
      <div class="pdf-controls" dir="ltr" role="toolbar" aria-label="PDF navigation">
        <button data-prev aria-label="Previous page"><span class="pdf-ico">${ico('chevLeft', 18)}</span><span class="pdf-lbl">Prev</span></button>
        <button class="pdf-page-btn" data-jump aria-label="Go to page"><output aria-label="Current page"></output></button>
        <button data-next aria-label="Next page"><span class="pdf-ico">${ico('chevRight', 18)}</span><span class="pdf-lbl">Next</span></button>
        <button data-minus aria-label="Zoom out"><span class="pdf-ico">${ico('zoomOut', 17)}</span><span class="pdf-lbl">Out</span></button>
        <button data-fit aria-label="Fit page width">Fit</button>
        <button data-plus aria-label="Zoom in"><span class="pdf-ico">${ico('zoomIn', 17)}</span><span class="pdf-lbl">In</span></button>
        <button data-tools aria-label="PDF tools"><span class="pdf-ico">${ico('sliders', 17)}</span><span class="pdf-lbl">Tools</span></button>
      </div>
    </div>`;

  const modeStrip = pane.querySelector('[data-mode-strip]');
  const ctxBar = pane.querySelector('[data-context-bar]');
  const view = pane.querySelector('.pdf-scroll');
  const pages = pane.querySelector('.pdf-pages');
  const floatPill = pane.querySelector('[data-float-pill]');
  const selPop = pane.querySelector('[data-sel-pop]');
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
  let floatHideTimer = null;

  try {
    docState.outline = (await pdf.getOutline()) || [];
  } catch {
    docState.outline = [];
  }

  function showFloatingPill(text) {
    floatPill.textContent = text;
    floatPill.classList.add('show');
    clearTimeout(floatHideTimer);
    floatHideTimer = setTimeout(() => floatPill.classList.remove('show'), 1500);
  }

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
    if (!base || !svg) return;

    const svgW = Math.round(base.width);
    const svgH = Math.round(base.height);
    svg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
    const interactive = ['ink', 'shape', 'highlight', 'underline', 'strike', 'squiggly', 'text', 'note', 'stamp', 'sign', 'eraser'].includes(docState.tool);
    svg.classList.toggle('interactive', interactive);
    if (txt) {
      txt.classList.toggle('selectable', docState.tool === 'select');
    }

    const crop = slot._crop;
    const formLayer = slot.querySelector('.pdf-form-layer');
    if (crop) {
      const wPct = 100 / crop.span + '%';
      const mlPct = -100 * crop.start / crop.span + '%';
      [svg, txt, formLayer].forEach(el => {
        if (!el) return;
        el.style.width = wPct;
        el.style.marginLeft = mlPct;
      });
    } else {
      [svg, txt, formLayer].forEach(el => {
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
        const y = a.rect.y + a.rect.h - 2;
        parts.push(`<line data-aid="${a.id}" x1="${a.rect.x}" y1="${y}" x2="${a.rect.x + a.rect.w}" y2="${y}" stroke="${a.color}" stroke-width="2.4" stroke-linecap="round"/>`);
      } else if (a.type === 'strike') {
        const y = a.rect.y + a.rect.h / 2;
        parts.push(`<line data-aid="${a.id}" x1="${a.rect.x}" y1="${y}" x2="${a.rect.x + a.rect.w}" y2="${y}" stroke="${a.color}" stroke-width="2.4" stroke-linecap="round"/>`);
      } else if (a.type === 'squiggly') {
        const y = a.rect.y + a.rect.h - 2;
        parts.push(`<path data-aid="${a.id}" d="${squigglySvgPath(a.rect.x, y, a.rect.w)}" fill="none" stroke="${a.color}" stroke-width="1.8" stroke-linecap="round"/>`);
      } else if (a.type === 'ink' || a.type === 'sign-ink') {
        if (a.points?.length > 0) {
          parts.push(`<path data-aid="${a.id}" d="${smoothSvgPath(a.points)}" fill="none" stroke="${a.color}" stroke-opacity="${a.opacity ?? 1}" stroke-width="${a.width || 3}" stroke-linecap="round" stroke-linejoin="round"/>`);
        }
      } else if (a.type === 'shape') {
        const r = a.rect;
        const sw = a.width || 2.5;
        if (a.shape === 'rect') {
          parts.push(`<rect data-aid="${a.id}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="none" stroke="${a.color}" stroke-width="${sw}" rx="3"/>`);
        } else if (a.shape === 'circle') {
          parts.push(`<ellipse data-aid="${a.id}" cx="${r.x + r.w / 2}" cy="${r.y + r.h / 2}" rx="${r.w / 2}" ry="${r.h / 2}" fill="none" stroke="${a.color}" stroke-width="${sw}"/>`);
        } else if (a.shape === 'line' || a.shape === 'arrow') {
          const x1 = a.start.x, y1 = a.start.y, x2 = a.end.x, y2 = a.end.y;
          parts.push(`<line data-aid="${a.id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${a.color}" stroke-width="${sw}" stroke-linecap="round"/>`);
          if (a.shape === 'arrow') {
            const ang = Math.atan2(y2 - y1, x2 - x1);
            const hl = Math.max(10, sw * 3.5);
            const ax = x2 - hl * Math.cos(ang - 0.48), ay = y2 - hl * Math.sin(ang - 0.48);
            const bx = x2 - hl * Math.cos(ang + 0.48), by = y2 - hl * Math.sin(ang + 0.48);
            parts.push(`<polygon data-aid="${a.id}" points="${x2},${y2} ${ax},${ay} ${bx},${by}" fill="${a.color}"/>`);
          }
        }
      } else if (a.type === 'stamp') {
        const tw = Math.max(92, (a.text?.length || 6) * 9 + 20);
        const th = 28;
        parts.push(`<g data-aid="${a.id}" transform="translate(${a.x - tw / 2},${a.y - th / 2}) rotate(-6 ${tw / 2} ${th / 2})">
          <rect width="${tw}" height="${th}" rx="5" fill="${a.color}" fill-opacity="0.12" stroke="${a.color}" stroke-width="2.2"/>
          <text x="${tw / 2}" y="19" text-anchor="middle" fill="${a.color}" font-size="13" font-weight="800" font-family="sans-serif" letter-spacing="1">${escHtml(a.text)}</text>
        </g>`);
      } else if (a.type === 'text') {
        const lines = String(a.text || '').split('\n');
        const fontSize = a.fontSize || 14;
        const textHtml = lines.map((line, i) =>
          `<tspan x="${a.x}" dy="${i === 0 ? 0 : fontSize * 1.25}">${escHtml(line)}</tspan>`
        ).join('');
        parts.push(`<text data-aid="${a.id}" x="${a.x}" y="${a.y}" fill="${a.color || '#111827'}" font-size="${fontSize}" font-weight="600" font-family="sans-serif">${textHtml}</text>`);
      } else if (a.type === 'note') {
        parts.push(`<g data-aid="${a.id}" transform="translate(${a.x - 13},${a.y - 13})">
          <circle cx="13" cy="13" r="12" fill="#f59e0b" stroke="#ffffff" stroke-width="2"/>
          <path d="M8 9h10M8 13h7M8 17h4" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>
        </g>`);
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
        const target = docState.annotations.find(a => {
          if (a.pageNum !== pageNum) return false;
          if (a.points) return a.points.some(p => Math.hypot(p.x - pt.x, p.y - pt.y) < 18);
          if (a.rect) return pt.x >= a.rect.x - 10 && pt.x <= a.rect.x + a.rect.w + 10 && pt.y >= a.rect.y - 10 && pt.y <= a.rect.y + a.rect.h + 10;
          if (a.start && a.end) return Math.hypot(a.start.x - pt.x, a.start.y - pt.y) < 18 || Math.hypot(a.end.x - pt.x, a.end.y - pt.y) < 18;
          return Math.hypot((a.x || 0) - pt.x, (a.y || 0) - pt.y) < 28;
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
            x: pt.x, y: pt.y, text: text.trim(),
            color: docState.color === '#e11d48' ? '#111827' : docState.color, fontSize: 15
          });
          syncOverlayForSlot(slot);
        }
        return;
      }

      if (tool === 'stamp') {
        pushUndo();
        docState.annotations.push({
          id: newAnnotId(), pageNum, type: 'stamp',
          x: pt.x, y: pt.y, text: docState.stampLabel,
          color: docState.stampLabel === 'APPROVED' || docState.stampLabel === 'PASSED' ? '#15803d'
            : docState.stampLabel === 'CONFIDENTIAL' || docState.stampLabel === 'URGENT' ? '#b91c1c' : '#1d4ed8'
        });
        syncOverlayForSlot(slot);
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
        const sig = docState.savedSigs[docState.activeSigIdx];
        if (!sig?.strokes?.length) {
          openSignaturePad(strokes => {
            if (!strokes.length) return;
            docState.savedSigs.push({ id: 'sig_' + Date.now(), strokes });
            docState.activeSigIdx = docState.savedSigs.length - 1;
            saveSavedSigs(docState.savedSigs);
            renderSubbar();
            placeSignatureAt(pageNum, pt, strokes);
            syncOverlayForSlot(slot);
          });
        } else {
          placeSignatureAt(pageNum, pt, sig.strokes);
          syncOverlayForSlot(slot);
        }
        return;
      }

      if (tool === 'ink') {
        startPt = pt;
        draftAnnot = {
          id: newAnnotId(), pageNum, type: 'ink',
          color: docState.color, width: docState.strokeWidth, opacity: docState.inkOpacity,
          points: [pt]
        };
        draftPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        draftPath.setAttribute('fill', 'none');
        draftPath.setAttribute('stroke', draftAnnot.color);
        draftPath.setAttribute('stroke-opacity', String(draftAnnot.opacity));
        draftPath.setAttribute('stroke-width', String(draftAnnot.width));
        draftPath.setAttribute('stroke-linecap', 'round');
        draftPath.setAttribute('stroke-linejoin', 'round');
        draftPath.setAttribute('d', `M${pt.x.toFixed(1)},${pt.y.toFixed(1)}`);
        svg.appendChild(draftPath);
      } else if (tool === 'shape') {
        startPt = pt;
        const kind = docState.shapeKind;
        draftAnnot = {
          id: newAnnotId(), pageNum, type: 'shape', shape: kind,
          color: docState.color, width: docState.strokeWidth,
          rect: { x: pt.x, y: pt.y, w: 4, h: 4 },
          start: pt, end: pt
        };
        const tag = kind === 'circle' ? 'ellipse' : (kind === 'rect' ? 'rect' : 'line');
        draftPath = document.createElementNS('http://www.w3.org/2000/svg', tag);
        draftPath.setAttribute('fill', 'none');
        draftPath.setAttribute('stroke', draftAnnot.color);
        draftPath.setAttribute('stroke-width', String(draftAnnot.width));
        svg.appendChild(draftPath);
      } else if (tool === 'highlight' || tool === 'underline' || tool === 'strike' || tool === 'squiggly') {
        startPt = pt;
        draftAnnot = {
          id: newAnnotId(), pageNum, type: tool,
          color: tool === 'highlight' ? docState.highlightColor : docState.color,
          rect: { x: pt.x, y: pt.y, w: 4, h: 16 }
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
        if (Math.hypot(pt.x - last.x, pt.y - last.y) < 1.6) return;
        draftAnnot.points.push(pt);
        draftPath.setAttribute('d', smoothSvgPath(draftAnnot.points));
      } else if (draftAnnot.type === 'shape') {
        const x = Math.min(startPt.x, pt.x), y = Math.min(startPt.y, pt.y);
        const w = Math.max(4, Math.abs(pt.x - startPt.x)), h = Math.max(4, Math.abs(pt.y - startPt.y));
        draftAnnot.rect = { x, y, w, h };
        draftAnnot.end = pt;
        if (draftAnnot.shape === 'rect') {
          draftPath.setAttribute('x', String(x)); draftPath.setAttribute('y', String(y));
          draftPath.setAttribute('width', String(w)); draftPath.setAttribute('height', String(h));
        } else if (draftAnnot.shape === 'circle') {
          draftPath.setAttribute('cx', String(x + w / 2)); draftPath.setAttribute('cy', String(y + h / 2));
          draftPath.setAttribute('rx', String(w / 2)); draftPath.setAttribute('ry', String(h / 2));
        } else {
          draftPath.setAttribute('x1', String(startPt.x)); draftPath.setAttribute('y1', String(startPt.y));
          draftPath.setAttribute('x2', String(pt.x)); draftPath.setAttribute('y2', String(pt.y));
        }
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
    const w = 135, h = 54;
    for (const stroke of strokes) {
      docState.annotations.push({
        id: newAnnotId(), pageNum, type: 'sign-ink',
        color: '#0f172a', width: 2.2, opacity: 1,
        points: stroke.map(p => ({ x: pt.x - w / 2 + p.x * w, y: pt.y - h / 2 + p.y * h }))
      });
    }
  }

  function openSignaturePad(onConfirm) {
    if (typeof window.showModal !== 'function') return;
    const strokes = [];
    let activeStroke = null;
    window.showModal('Create Signature', `
      <div style="display:flex;flex-direction:column;gap:8px;">
        <div style="font-size:12.5px;color:var(--muted);">Sign cleanly with finger or stylus. Saved locally for quick 1-tap stamping.</div>
        <canvas class="pdf-sig-canvas" width="520" height="220"></canvas>
      </div>`, [
      { label: 'Clear', onClick: () => openSignaturePad(onConfirm) },
      { label: 'Cancel' },
      { label: 'Save & Apply', primary: true, onClick: () => onConfirm(strokes) }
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

  // Interactive text selection toolbar in Select mode
  function checkSelectionPopover() {
    if (docState.tool !== 'select') { selPop.hidden = true; return; }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { selPop.hidden = true; return; }
    const node = sel.anchorNode?.parentElement;
    if (!node || !view.contains(node)) { selPop.hidden = true; return; }
    selPop.hidden = false;
  }
  document.addEventListener('selectionchange', checkSelectionPopover, { signal });

  selPop.addEventListener('click', e => {
    const btn = e.target.closest('[data-sel-act]');
    if (!btn) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const act = btn.dataset.selAct;
    if (act === 'copy') {
      navigator.clipboard?.writeText(sel.toString()).catch(() => {});
      window.toast?.('Copied selected text');
      sel.removeAllRanges();
      selPop.hidden = true;
      return;
    }
    const range = sel.getRangeAt(0);
    const rects = Array.from(range.getClientRects()).filter(r => r.width > 1 && r.height > 1);
    const slot = (sel.anchorNode?.parentElement || sel.anchorNode)?.closest?.('.pdf-sheet');
    const svg = slot?.querySelector('.pdf-annot-svg');
    if (slot && svg && rects.length) {
      const pageNum = Number(slot.dataset.page);
      pushUndo();
      for (const r of rects) {
        const tl = clientToViewport(svg, r.left, r.top);
        const br = clientToViewport(svg, r.right, r.bottom);
        docState.annotations.push({
          id: newAnnotId(), pageNum, type: act,
          color: act === 'highlight' ? docState.highlightColor : docState.color,
          rect: { x: tl.x, y: tl.y, w: Math.max(4, br.x - tl.x), h: Math.max(8, br.y - tl.y) }
        });
      }
      syncOverlayForSlot(slot);
    }
    sel.removeAllRanges();
    selPop.hidden = true;
  });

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
      const cssScale = rW / (span * base.width);
      const tv = page.getViewport({ scale: cssScale });
      txtLayer.replaceChildren();
      const layer = new TextLayer({
        textContentSource: textContent,
        container: txtLayer,
        viewport: tv
      });
      await layer.render();
    } catch { /* scan PDF */ }

    try {
      const widgets = await page.getAnnotations();
      if (signal.aborted || !formLayer) return;
      formLayer.replaceChildren();
      for (const w of widgets) {
        if (w.subtype === 'Link' && w.rect && (w.url || w.dest)) {
          const [x1, y1, x2, y2] = base.convertToViewportRectangle(w.rect);
          const a = document.createElement('a');
          a.style.cssText = `position:absolute;pointer-events:auto;left:${(Math.min(x1, x2) / base.width) * 100}%;top:${(Math.min(y1, y2) / base.height) * 100}%;width:${(Math.abs(x2 - x1) / base.width) * 100}%;height:${(Math.abs(y2 - y1) / base.height) * 100}%;cursor:pointer;`;
          a.setAttribute('aria-label', w.url ? 'Open link' : 'Jump to section');
          a.onclick = async ev => {
            ev.preventDefault();
            if (w.url && /^https?:\/\//i.test(w.url)) window.open(w.url, '_blank', 'noopener');
            else if (w.dest) {
              try {
                const resolved = typeof w.dest === 'string' ? await pdf.getDestination(w.dest) : w.dest;
                if (resolved?.[0]) goToPage((await pdf.getPageIndex(resolved[0])) + 1);
              } catch {}
            }
          };
          formLayer.appendChild(a);
          continue;
        }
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
          cb.onchange = () => { pushUndo(); docState.formValues[w.fieldName] = cb.checked; };
          formLayer.appendChild(cb);
        } else {
          const inp = document.createElement('input');
          inp.type = 'text';
          inp.className = 'pdf-form-widget';
          inp.value = w.fieldName in docState.formValues ? String(docState.formValues[w.fieldName]) : String(w.fieldValue || '');
          inp.setAttribute('aria-label', w.fieldName);
          inp.style.cssText = `left:${left}%;top:${top}%;width:${Math.max(width, 8)}%;height:${Math.max(height, 3.2)}%;`;
          inp.onchange = () => { pushUndo(); docState.formValues[w.fieldName] = inp.value; };
          formLayer.appendChild(inp);
        }
      }
    } catch { /* non-critical */ }
  }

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
    if (prevEntry) { try { prevEntry.task?.cancel(); } catch {} }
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
    applyLayoutMode();
  }

  function applyLayoutMode() {
    view.classList.toggle('paged', !!docState.pagedMode);
    view.classList.toggle('theme-sepia', docState.readingTheme === 'sepia');
    view.classList.toggle('theme-night', docState.readingTheme === 'night');
    const sheetW = Math.max(240, (view.clientWidth - 28) * zoom);
    if (docState.pagedMode) {
      pages.style.width = '';
      for (const s of pages.children) s.style.width = sheetW + 'px';
    } else {
      pages.style.width = zoom * 100 + '%';
      for (const s of pages.children) s.style.width = '100%';
    }
  }
  buildSlots();

  function updatePage(showPill = false) {
    const slots = pages.children;
    if (!slots.length) return;
    current = Math.max(0, Math.min(current, slots.length - 1));
    if (docState.pagedMode) {
      const line = view.scrollLeft + view.clientWidth * 0.45;
      while (current > 0 && slots[current].offsetLeft > line) current--;
      while (current + 1 < slots.length && slots[current + 1].offsetLeft <= line) current++;
    } else {
      const line = view.scrollTop + Math.min(96, view.clientHeight * 0.35);
      while (current > 0 && slots[current].offsetTop > line) current--;
      while (current + 1 < slots.length && slots[current + 1].offsetTop <= line) current++;
    }
    const label = (current + 1) + ' / ' + pdf.numPages;
    count.dataset.page = String(current + 1);
    if (count.value !== label) count.value = label;
    prev.disabled = current === 0;
    next.disabled = current === pdf.numPages - 1;
    if (showPill && pdf.numPages > 1) showFloatingPill(`Page ${label}`);
    onPageChange?.(current + 1, pdf.numPages);
  }

  function goToPage(pageNumber) {
    if (!pages.children.length) return;
    const idx = Math.max(0, Math.min(pdf.numPages - 1, Math.round(pageNumber) - 1));
    current = idx;
    if (docState.pagedMode) view.scrollLeft = Math.max(0, pages.children[idx].offsetLeft - 14);
    else view.scrollTop = Math.max(0, pages.children[idx].offsetTop - 8);
    updatePage();
  }

  view.onscroll = () => {
    if (view.clientWidth === lastWidth) updatePage(true);
  };
  prev.onclick = () => goToPage(current);
  next.onclick = () => goToPage(current + 2);
  jump.onclick = () => {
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
    }, 120);
  }

  const resize = new ResizeObserver(() => {
    if (!view.clientWidth || !pages.lastElementChild) return;
    if (!docState.pagedMode && pdf.numPages > 1) {
      pages.style.paddingBottom = Math.max(8, view.clientHeight - pages.lastElementChild.offsetHeight - 8) + 'px';
    } else {
      pages.style.paddingBottom = '24px';
    }
    applyLayoutMode();
    if (lastWidth && lastWidth !== view.clientWidth && pages.children[current]) {
      goToPage(current + 1);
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
    view.style.touchAction = zoomed || docState.pagedMode ? 'pan-x pan-y' : 'pan-y';
    applyLayoutMode();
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
        ${['#e11d48', '#1d4ed8', '#111827', '#15803d', '#f59e0b', '#7c3aed'].map(c =>
          `<button class="pdf-swatch ${docState.color === c ? 'active' : ''}" data-sw="${c}" style="background:${c};" aria-label="Color ${c}"></button>`
        ).join('')}
        ${[[2, 'Thin'], [3.5, 'Med'], [6.5, 'Bold']].map(([w, lbl]) =>
          `<button class="pdf-sub-pill ${Math.abs(docState.strokeWidth - w) < 0.8 ? 'active' : ''}" data-sw-w="${w}">${lbl}</button>`
        ).join('')}
        <button class="pdf-sub-pill ${docState.inkOpacity < 0.8 ? 'active' : ''}" data-sw-op>${docState.inkOpacity < 0.8 ? 'Marker' : 'Pen'}</button>
        <button class="pdf-sub-pill" data-sub-done>${ico('check', 14)} Done</button>`;
    } else if (t === 'shape') {
      ctxBar.hidden = false;
      ctxBar.innerHTML = `
        ${[['rect', 'rect', 'Box'], ['circle', 'circle', 'Oval'], ['line', 'line', 'Line'], ['arrow', 'arrow', 'Arrow']].map(([k, ic, lbl]) =>
          `<button class="pdf-sub-pill ${docState.shapeKind === k ? 'active' : ''}" data-sh="${k}">${ico(ic, 14)} ${lbl}</button>`
        ).join('')}
        ${['#e11d48', '#1d4ed8', '#15803d', '#111827'].map(c =>
          `<button class="pdf-swatch ${docState.color === c ? 'active' : ''}" data-sw="${c}" style="background:${c};"></button>`
        ).join('')}
        <button class="pdf-sub-pill" data-sub-done>${ico('check', 14)} Done</button>`;
    } else if (t === 'stamp') {
      ctxBar.hidden = false;
      ctxBar.innerHTML = `
        ${['APPROVED', 'REVIEWED', 'CONFIDENTIAL', 'DRAFT', 'IMPORTANT', 'PASSED'].map(lbl =>
          `<button class="pdf-sub-pill ${docState.stampLabel === lbl ? 'active' : ''}" data-st="${lbl}">${lbl}</button>`
        ).join('')}
        <button class="pdf-sub-pill" data-sub-done>${ico('check', 14)} Done</button>`;
    } else if (t === 'sign') {
      ctxBar.hidden = false;
      ctxBar.innerHTML = `
        <button class="pdf-sub-pill" data-sig-new>${ico('plus', 14)} New Signature</button>
        ${docState.savedSigs.map((s, idx) =>
          `<button class="pdf-sub-pill ${docState.activeSigIdx === idx ? 'active' : ''}" data-sig-idx="${idx}">${ico('sign', 14)} Saved #${idx + 1}</button>`
        ).join('')}
        <span style="font-size:12px;color:var(--muted);flex-shrink:0;">Tap page to place</span>
        <button class="pdf-sub-pill" data-sub-done>${ico('check', 14)} Done</button>`;
    } else if (t === 'highlight' || t === 'underline' || t === 'strike' || t === 'squiggly') {
      ctxBar.hidden = false;
      const cur = t === 'highlight' ? docState.highlightColor : docState.color;
      ctxBar.innerHTML = `
        ${['#fde047', '#86efac', '#93c5fd', '#f9a8d4', '#e11d48'].map(c =>
          `<button class="pdf-swatch ${cur === c ? 'active' : ''}" data-sw="${c}" style="background:${c};" aria-label="Color ${c}"></button>`
        ).join('')}
        <span style="font-size:12px;color:var(--muted);flex-shrink:0;">Drag on page</span>
        <button class="pdf-sub-pill" data-sub-done>${ico('check', 14)} Done</button>`;
    } else if (t === 'text' || t === 'note' || t === 'eraser') {
      const hintMap = {
        text: 'Tap page to place text box',
        note: 'Tap page to add or edit note',
        eraser: 'Tap any annotation to remove'
      };
      ctxBar.hidden = false;
      ctxBar.innerHTML = `
        <span style="font-size:12.5px;color:var(--text2);flex:1;">${hintMap[t]}</span>
        <button class="pdf-sub-pill" data-sub-done>${ico('check', 14)} Done</button>`;
    } else if (t === 'search') {
      ctxBar.hidden = false;
      const status = docState.searchMatches.length
        ? `${docState.searchIndex + 1}/${docState.searchMatches.length}`
        : (docState.searchQuery ? '0' : '');
      ctxBar.innerHTML = `
        <input class="field-input" id="pdf-inline-find" value="${escHtml(docState.searchQuery)}" placeholder="Find in PDF…" style="flex:1;min-width:110px;height:36px;font-size:14px;">
        <span style="font-size:12px;color:var(--muted);">${status}</span>
        <button class="pdf-sub-pill" data-find-prev>${ico('chevUp', 14)}</button>
        <button class="pdf-sub-pill" data-find-next>${ico('chevDown', 14)}</button>
        <button class="pdf-sub-pill" data-sub-done>${ico('close', 14)}</button>`;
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
      btn.onclick = () => { docState.strokeWidth = Number(btn.dataset.swW); renderSubbar(); };
    });
    ctxBar.querySelector('[data-sw-op]')?.addEventListener('click', () => {
      docState.inkOpacity = docState.inkOpacity < 0.8 ? 1 : 0.42;
      renderSubbar();
    });
    ctxBar.querySelectorAll('[data-sh]').forEach(btn => {
      btn.onclick = () => { docState.shapeKind = btn.dataset.sh; renderSubbar(); };
    });
    ctxBar.querySelectorAll('[data-st]').forEach(btn => {
      btn.onclick = () => { docState.stampLabel = btn.dataset.st; renderSubbar(); };
    });
    ctxBar.querySelector('[data-sig-new]')?.addEventListener('click', () => {
      openSignaturePad(strokes => {
        if (!strokes.length) return;
        docState.savedSigs.push({ id: 'sig_' + Date.now(), strokes });
        docState.activeSigIdx = docState.savedSigs.length - 1;
        saveSavedSigs(docState.savedSigs);
        renderSubbar();
      });
    });
    ctxBar.querySelectorAll('[data-sig-idx]').forEach(btn => {
      btn.onclick = () => { docState.activeSigIdx = Number(btn.dataset.sigIdx); renderSubbar(); };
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
    if (nextTool !== 'select') selPop.hidden = true;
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

  async function exportPdfBytes({ flatten = false } = {}) {
    const { PDFDocument, StandardFonts, degrees, rgb } = await loadPdfLib();
    const doc = await PDFDocument.load(currentBytes, { ignoreEncryption: true });
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const pdfPages = doc.getPages();

    try {
      const form = doc.getForm();
      for (const [name, val] of Object.entries(docState.formValues)) {
        try {
          if (typeof val === 'boolean') {
            const cb = form.getCheckBox(name);
            if (val) cb.check(); else cb.uncheck();
          } else {
            form.getTextField(name).setText(toWinAnsiSafe(val));
          }
        } catch {}
      }
      if (flatten) form.flatten();
    } catch {}

    for (const a of docState.annotations) {
      const targetPage = pdfPages[a.pageNum - 1];
      if (!targetPage) continue;
      const pdfJsPage = await pdf.getPage(a.pageNum);
      const vp = pdfJsPage.getViewport({ scale: 1 });
      const toPt = (vx, vy) => vp.convertToPdfPoint(vx, vy);
      const [r, g, b] = hexToRgbTuple(a.color);

      if (['highlight', 'underline', 'strike', 'squiggly'].includes(a.type)) {
        const p1 = toPt(a.rect.x, a.rect.y);
        const p2 = toPt(a.rect.x + a.rect.w, a.rect.y + a.rect.h);
        const x = Math.min(p1[0], p2[0]), y = Math.min(p1[1], p2[1]);
        const w = Math.max(2, Math.abs(p2[0] - p1[0])), h = Math.max(2, Math.abs(p2[1] - p1[1]));
        if (a.type === 'highlight') {
          targetPage.drawRectangle({ x, y, width: w, height: h, color: rgb(r, g, b), opacity: 0.35 });
        } else if (a.type === 'strike') {
          targetPage.drawLine({ start: { x, y: y + h / 2 }, end: { x: x + w, y: y + h / 2 }, thickness: 2, color: rgb(r, g, b) });
        } else {
          targetPage.drawLine({ start: { x, y }, end: { x: x + w, y }, thickness: 2, color: rgb(r, g, b) });
        }
      } else if ((a.type === 'ink' || a.type === 'sign-ink') && a.points?.length > 1) {
        for (let i = 1; i < a.points.length; i++) {
          const s = toPt(a.points[i - 1].x, a.points[i - 1].y);
          const e = toPt(a.points[i].x, a.points[i].y);
          targetPage.drawLine({
            start: { x: s[0], y: s[1] }, end: { x: e[0], y: e[1] },
            thickness: a.width || 2.5, color: rgb(r, g, b), opacity: a.opacity ?? 1
          });
        }
      } else if (a.type === 'shape') {
        if (a.shape === 'rect') {
          const p1 = toPt(a.rect.x, a.rect.y), p2 = toPt(a.rect.x + a.rect.w, a.rect.y + a.rect.h);
          targetPage.drawRectangle({
            x: Math.min(p1[0], p2[0]), y: Math.min(p1[1], p2[1]),
            width: Math.abs(p2[0] - p1[0]), height: Math.abs(p2[1] - p1[1]),
            borderColor: rgb(r, g, b), borderWidth: a.width || 2
          });
        } else if (a.shape === 'circle') {
          const c = toPt(a.rect.x + a.rect.w / 2, a.rect.y + a.rect.h / 2);
          targetPage.drawEllipse({ x: c[0], y: c[1], xScale: a.rect.w / 2, yScale: a.rect.h / 2, borderColor: rgb(r, g, b), borderWidth: a.width || 2 });
        } else if (a.start && a.end) {
          const s = toPt(a.start.x, a.start.y), e = toPt(a.end.x, a.end.y);
          targetPage.drawLine({ start: { x: s[0], y: s[1] }, end: { x: e[0], y: e[1] }, thickness: a.width || 2.2, color: rgb(r, g, b) });
        }
      } else if (a.type === 'stamp') {
        const pt = toPt(a.x, a.y);
        const tw = Math.max(92, (a.text?.length || 6) * 9 + 20);
        targetPage.drawRectangle({ x: pt[0] - tw / 2, y: pt[1] - 14, width: tw, height: 28, borderColor: rgb(r, g, b), borderWidth: 2, rotate: degrees(6) });
        targetPage.drawText(toWinAnsiSafe(a.text), { x: pt[0] - tw / 2 + 10, y: pt[1] - 5, size: 12, font, color: rgb(r, g, b), rotate: degrees(6) });
      } else if (a.type === 'text') {
        const pt = toPt(a.x, a.y);
        targetPage.drawText(toWinAnsiSafe(a.text), { x: pt[0], y: pt[1], size: a.fontSize || 14, font, color: rgb(r, g, b) });
      } else if (a.type === 'note') {
        const pt = toPt(a.x, a.y);
        targetPage.drawCircle({ x: pt[0], y: pt[1], size: 8, color: rgb(0.96, 0.62, 0.04) });
        targetPage.drawText('[' + toWinAnsiSafe(a.text).slice(0, 60) + ']', { x: pt[0] + 10, y: pt[1] - 4, size: 9, font, color: rgb(0.6, 0.3, 0.02) });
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
    setReadingTheme(theme) {
      docState.readingTheme = theme;
      applyLayoutMode();
    },
    setPagedMode(on) {
      docState.pagedMode = !!on;
      applyLayoutMode();
      goToPage(current + 1);
    },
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
    rotatePage: (idx = current, delta = 90) => applyPageTransform((doc, degrees) => {
      const p = doc.getPage(Math.max(0, Math.min(doc.getPageCount() - 1, idx)));
      p.setRotation(degrees(((p.getRotation()?.angle || 0) + delta + 360) % 360));
      return { pageNum: idx + 1 };
    }, idx + 1),
    duplicatePage: (idx = current) => applyPageTransform(async doc => {
      const [copied] = await doc.copyPages(doc, [idx]);
      doc.insertPage(idx + 1, copied);
      return { pageNum: idx + 2 };
    }, idx + 2),
    insertBlankPage: (afterIdx = current) => applyPageTransform(doc => {
      const ref = doc.getPage(Math.max(0, Math.min(doc.getPageCount() - 1, afterIdx)));
      const { width, height } = ref.getSize();
      doc.insertPage(afterIdx + 1, [width, height]);
      return { pageNum: afterIdx + 2 };
    }, afterIdx + 2),
    appendImagePage: async (imageBytes, mime = 'image/png') => applyPageTransform(async doc => {
      const img = /jpe?g/i.test(mime) ? await doc.embedJpg(imageBytes) : await doc.embedPng(imageBytes);
      const { width, height } = img.scale(1);
      const page = doc.addPage([Math.max(300, width), Math.max(300, height)]);
      page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
      return { pageNum: doc.getPageCount() };
    }),
    addWatermarkAndNumbers: async ({ watermark = '', pageNumbers = true } = {}) => applyPageTransform(async doc => {
      const { StandardFonts, degrees, rgb } = await loadPdfLib();
      const font = await doc.embedFont(StandardFonts.HelveticaBold);
      const total = doc.getPageCount();
      doc.getPages().forEach((pg, i) => {
        const { width, height } = pg.getSize();
        if (watermark.trim()) {
          pg.drawText(toWinAnsiSafe(watermark.trim()), {
            x: width * 0.16, y: height * 0.44, size: 42, font,
            color: rgb(0.55, 0.58, 0.65), opacity: 0.22, rotate: degrees(32)
          });
        }
        if (pageNumbers) {
          pg.drawText(`Page ${i + 1} of ${total}`, {
            x: width / 2 - 28, y: 18, size: 10, font, color: rgb(0.35, 0.4, 0.48)
          });
        }
      });
    }),
    extractPages: async indices => {
      if (docState.annotations.length || Object.keys(docState.formValues).length) await exportPdfBytes();
      const { PDFDocument } = await loadPdfLib();
      const src = await PDFDocument.load(currentBytes, { ignoreEncryption: true });
      const out = await PDFDocument.create();
      const valid = indices.filter(i => i >= 0 && i < src.getPageCount());
      const copied = await out.copyPages(src, valid);
      copied.forEach(p => out.addPage(p));
      return await out.save();
    },
    deletePage: async (idx = current) => {
      if (pdf.numPages <= 1) throw new Error('Cannot delete the only page in a PDF.');
      await applyPageTransform(doc => { doc.removePage(idx); return { pageNum: Math.min(idx + 1, doc.getPageCount()) }; }, idx + 1);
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
    getAnnotations: () => docState.annotations.map(a => ({ ...a })),
    deleteAnnotation: id => {
      pushUndo();
      docState.annotations = docState.annotations.filter(a => a.id !== id);
      for (const s of pages.children) syncOverlayForSlot(s);
    },
    exportPdfBytes,
    getBytes: () => currentBytes,
    getSummary: () => ({
      page: current + 1,
      pages: pdf.numPages,
      zoom: Math.round(zoom * 100),
      tool: docState.tool,
      readingTheme: docState.readingTheme,
      pagedMode: docState.pagedMode,
      dirty: docState.dirty,
      undoCount: docState.undoStack.length,
      redoCount: docState.redoStack.length,
      annotCount: docState.annotations.length,
      outline: docState.outline
    })
  };
  pane._pdfController = controller;

  signal.addEventListener('abort', () => {
    clearTimeout(refreshTimer);
    clearTimeout(floatHideTimer);
    observer?.disconnect();
    resize.disconnect();
    for (const slot of Array.from(active.keys())) release(slot, false);
  }, { once: true });

  setZoom(1);
  if (initialPage > 1) requestAnimationFrame(() => goToPage(initialPage));
  updatePage();
  return controller;
}
