// The Android reader shares the editor's local document. Editing reopens the
// source in PDF Studio, so a rendered page never replaces the original PDF.
import { getDocument, GlobalWorkerOptions } from './vendor/pdfjs/pdf.min.js';

GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.js';

export async function showPdf(pane, bytes, signal, opts = {}) {
  const loading = getDocument({
    data: bytes,
    cMapUrl: '/vendor/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/vendor/pdfjs/standard_fonts/'
  });
  signal.addEventListener('abort', () => loading.destroy(), { once: true });
  const pdf = await loading.promise;
  if (signal.aborted) return;

  pane.innerHTML = `
    <div class="pdf-scroll" dir="ltr" role="region" aria-label="PDF pages" tabindex="0">
      <div class="pdf-pages"></div>
    </div>
    <div class="pdf-controls" dir="ltr" role="toolbar" aria-label="PDF navigation">
      <button data-prev aria-label="Previous page">‹</button>
      <button class="pdf-page-btn" data-jump aria-label="Go to page"><output aria-label="Current page"></output></button>
      <button data-next aria-label="Next page">›</button>
      <button data-minus aria-label="Zoom out">−</button>
      <button data-fit aria-label="Fit page width">Fit</button>
      <button data-plus aria-label="Zoom in">+</button>
      <button data-tools aria-label="PDF tools">Tools</button>
    </div>`;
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

  // Detect side margins on a tiny offscreen thumbnail (<1 ms) once per page
  // instead of blocking the UI thread scanning full-res pixels or double-painting.
  const boundsByPage = new Map();
  async function measureMargins(page, pageNum) {
    if (boundsByPage.has(pageNum)) return boundsByPage.get(pageNum);
    let margins = null;
    try {
      const base = page.getViewport({ scale: 1 });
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
  let current = 0;

  // Size pages independently so landscape sheets and rotated scans also fit.
  // Keep rendered bitmaps visible during zoom/resize until the replacement completes.
  const active = new Map();
  let visibleSlots = new Set();
  function release(slot, keepDom = false) {
    const entry = active.get(slot);
    if (entry) {
      active.delete(slot);
      try { entry.task?.cancel(); } catch {}
      try { entry.page?.cleanup(); } catch {}
    }
    if (!keepDom) slot.replaceChildren();
  }

  async function paint(slot) {
    const prevEntry = active.get(slot);
    if (prevEntry) {
      try { prevEntry.task?.cancel(); } catch {}
    }
    const entry = { cancelled: false };
    active.set(slot, entry);
    try {
      const pageNum = Number(slot.dataset.page);
      const page = await pdf.getPage(pageNum);
      if (active.get(slot) !== entry || signal.aborted) return;
      entry.page = page;
      const base = page.getViewport({ scale: 1 });
      const crop = fitContent ? await measureMargins(page, pageNum) : null;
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
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      entry.task = page.render({ canvasContext: canvas.getContext('2d'), viewport });
      await entry.task.promise;
      if (active.get(slot) !== entry || signal.aborted) return;
      if (crop) {
        canvas.style.width = 100 / span + '%';
        canvas.style.marginLeft = -100 * crop.start / span + '%';
      }
      slot.replaceChildren(canvas);
    } catch (error) {
      if (error?.name === 'RenderingCancelledException') return;
      if (active.get(slot) === entry && !slot.firstElementChild) {
        slot.textContent = 'Could not display page ' + slot.dataset.page + '. Tap Edit PDF to open in Studio.';
      }
    }
  }

  const observer = new IntersectionObserver(entries => {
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

  function updatePage() {
    const line = view.scrollTop + Math.min(96, view.clientHeight * 0.35);
    const slots = pages.children;
    while (current > 0 && slots[current].offsetTop > line) current--;
    while (current + 1 < slots.length && slots[current + 1].offsetTop <= line) current++;
    const label = (current + 1) + ' / ' + pdf.numPages;
    count.dataset.page = String(current + 1);
    if (count.value !== label) count.value = label;
    prev.disabled = current === 0;
    next.disabled = current === pdf.numPages - 1;
    opts.onPageChange?.(current + 1, pdf.numPages);
  }
  function goToPage(pageNumber) {
    const idx = Math.max(0, Math.min(pdf.numPages - 1, Math.round(pageNumber) - 1));
    current = idx;
    view.scrollTop = Math.max(0, pages.children[idx].offsetTop - 8);
    updatePage();
  }
  // A rotation can fire a scroll event before the ResizeObserver callback.
  // Keep the last page until its position in the new layout is known.
  view.onscroll = () => {
    if (view.clientWidth === lastWidth) updatePage();
  };
  prev.onclick = () => goToPage(current);
  next.onclick = () => goToPage(current + 2);
  jump.onclick = () => {
    if (pdf.numPages <= 1) return;
    if (opts.onJumpPage) return opts.onJumpPage(current + 1, pdf.numPages, goToPage);
    const val = window.prompt('Go to page (1–' + pdf.numPages + '):', String(current + 1));
    const num = Number(val);
    if (Number.isFinite(num) && num >= 1) goToPage(num);
  };
  toolsBtn.onclick = () => opts.onOpenTools?.();

  let refreshTimer;
  let lastWidth = 0;
  function refresh() {
    // The CSS width responds immediately. Re-rasterize once pinch or rotation settles,
    // keeping existing canvases on screen until their high-res replacements finish.
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      const targets = visibleSlots.size ? Array.from(visibleSlots) : Array.from(active.keys());
      for (const slot of targets) paint(slot);
      updatePage();
    }, 140);
  }
  const resize = new ResizeObserver(() => {
    if (!view.clientWidth) return;
    // A short final landscape page must be able to reach the top on a tall phone.
    if (pdf.numPages > 1) {
      pages.style.paddingBottom = Math.max(8, view.clientHeight - pages.lastElementChild.offsetHeight - 8) + 'px';
    }
    if (lastWidth && lastWidth !== view.clientWidth) {
      view.scrollTop = Math.max(0, pages.children[current].offsetTop - 8);
      refresh();
    }
    lastWidth = view.clientWidth;
    updatePage();
  });
  resize.observe(view);
  resize.observe(pages.lastElementChild);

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
    if (zoom > 1.01) {
      fitContent = false;
      setZoom(1);
    } else {
      fitContent = !fitContent;
      setZoom(1);
    }
    refresh();
  };
  view.addEventListener('dblclick', event => {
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
  signal.addEventListener('abort', () => {
    clearTimeout(refreshTimer);
    observer.disconnect();
    resize.disconnect();
    for (const slot of Array.from(active.keys())) release(slot);
  }, { once: true });
  setZoom(1);
  if (opts.initialPage > 1) requestAnimationFrame(() => goToPage(opts.initialPage));
  updatePage();
}
