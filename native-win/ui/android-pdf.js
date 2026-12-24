// The Android reader shares the editor's local document. Editing reopens the
// source in PDF Studio, so a rendered page never replaces the original PDF.
import { getDocument, GlobalWorkerOptions } from './vendor/pdfjs/pdf.min.js';

GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.js';

export async function showPdf(pane, bytes, signal) {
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
      <output aria-label="Current page"></output>
      <button data-next aria-label="Next page">›</button>
      <button data-minus aria-label="Zoom out">−</button>
      <button data-fit aria-label="Fit page width">Fit</button>
      <button data-plus aria-label="Zoom in">+</button>
    </div>`;
  const view = pane.querySelector('.pdf-scroll');
  const pages = pane.querySelector('.pdf-pages');
  const prev = pane.querySelector('[data-prev]');
  const next = pane.querySelector('[data-next]');
  const count = pane.querySelector('output');
  const plus = pane.querySelector('[data-plus]');
  const minus = pane.querySelector('[data-minus]');
  const fit = pane.querySelector('[data-fit]');
  let zoom = 1;
  let fitContent = true;
  // Inspect the rendered page, including scans and annotations. Never infer
  // empty margins from the text layer alone. Fit restores the paper edges.
  function contentBounds(canvas) {
    const { width, height } = canvas;
    const ctx = canvas.getContext('2d');
    const pixels = ctx.getImageData(0, 0, width, height).data;
    let left = width, right = 0;
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const i = (row + x) * 4;
        if (pixels[i] === 255 && pixels[i+1] === 255 && pixels[i+2] === 255) continue;
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        if (left === 0 && right === width) return null;
      }
    }
    if (left >= right) return null;
    const span = Math.max(0.5, (right - left) / width + 0.04);
    if (span >= 0.96) return null;
    return { span, start: Math.max(0, Math.min(1 - span, (left + right) / (2 * width) - span / 2)) };
  }
  const bounds = new WeakMap();
  let current = 0;

  // Size pages independently so landscape sheets and rotated scans also fit.
  // Only keep bitmaps for pages near the visible area.
  const active = new Map();
  function release(slot) {
    const entry = active.get(slot);
    if (!entry) return;
    active.delete(slot);
    entry.task?.cancel();
    entry.page?.cleanup();
    slot.replaceChildren();
  }

  async function paint(slot) {
    const entry = {};
    active.set(slot, entry);
    try {
      const page = await pdf.getPage(Number(slot.dataset.page));
      if (active.get(slot) !== entry) return;
      entry.page = page;
      const base = page.getViewport({ scale: 1 });
      const crop = fitContent && bounds.get(slot);
      const span = crop ? crop.span : 1;
      slot.style.aspectRatio = span * base.width + ' / ' + base.height;
      const scale = Math.min(
        slot.clientWidth * devicePixelRatio / (span * base.width),
        Math.sqrt(4000000 / (base.width * base.height)),
        4096 / Math.max(base.width, base.height)
      );
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      entry.task = page.render({ canvasContext: canvas.getContext('2d'), viewport });
      await entry.task.promise;
      if (active.get(slot) !== entry) return;
      if (fitContent && !bounds.has(slot)) {
        let margins = null;
        try { margins = contentBounds(canvas); } catch { /* retain the full page */ }
        bounds.set(slot, margins);
        if (margins) {
          release(slot);
          return paint(slot);
        }
      }
      if (crop) {
        canvas.style.width = 100 / span + '%';
        canvas.style.marginLeft = -100 * crop.start / span + '%';
      }
      slot.replaceChildren(canvas);
    } catch (error) {
      if (active.get(slot) === entry) slot.textContent = 'Could not display page ' + slot.dataset.page + '. Try Edit PDF.';
    }
  }

  const observer = new IntersectionObserver(entries => {
    if (signal.aborted) return;
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) release(target);
      else if (!active.has(target)) paint(target);
    }
  }, { root: view, rootMargin: '240px 0px' });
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
  }
  // A rotation can fire a scroll event before the ResizeObserver callback.
  // Keep the last page until its position in the new layout is known.
  view.onscroll = () => {
    if (view.clientWidth === lastWidth) updatePage();
  };
  prev.onclick = () => { view.scrollTop = pages.children[current - 1].offsetTop - 8; };
  next.onclick = () => { view.scrollTop = pages.children[current + 1].offsetTop - 8; };

  let refreshTimer;
  let lastWidth = 0;
  function refresh() {
    // The CSS width responds immediately. Re-rasterize once pinch or rotation settles.
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      for (const slot of Array.from(active.keys())) {
        release(slot);
        paint(slot);
      }
      updatePage();
    }, 120);
  }
  const resize = new ResizeObserver(() => {
    if (!view.clientWidth) return;
    // A short final landscape page must be able to reach the top on a tall phone.
    if (pdf.numPages > 1) {
      pages.style.paddingBottom = Math.max(8, view.clientHeight - pages.lastElementChild.offsetHeight - 8) + 'px';
    }
    if (lastWidth && lastWidth !== view.clientWidth) {
      view.scrollTop = pages.children[current].offsetTop - 8;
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
    view.style.touchAction = zoom === 1 ? 'pan-y' : 'pan-x pan-y';
    pages.style.width = zoom * 100 + '%';
    minus.disabled = zoom === 1;
    plus.disabled = zoom === 4;
    fit.textContent = zoom === 1 ? 'Fit' : Math.round(zoom * 100) + '%';
    view.scrollLeft = (left + x) * zoom / before - x;
    view.scrollTop = (top + y) * zoom / before - y;
    if (before !== zoom) refresh();
  }
  minus.onclick = () => setZoom(zoom - 0.25);
  plus.onclick = () => setZoom(zoom + 0.25);
  fit.onclick = () => {
    fitContent = false;
    setZoom(1);
    refresh();
  };
  view.addEventListener('dblclick', event => {
    const rect = view.getBoundingClientRect();
    setZoom(zoom > 1 ? 1 : 2, event.clientX - rect.left, event.clientY - rect.top);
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
    for (const slot of active.keys()) release(slot);
  }, { once: true });
  setZoom(1);
  updatePage();
}
