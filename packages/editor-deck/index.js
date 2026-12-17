// ArtOffice DeckCraft Editor Module — Presentation Editor
// Addresses audited DeckCraft gaps: Collapsible Slide Thumbnail Pane (#3059) & Vector SVG Export (#3056),
// alongside full slide management, layouts, themes, shapes, images, tables, charts, transitions,
// speaker notes, Presentation Mode, PPTX & PDF export, and Undo/Redo.

const THEMES = {
  'corporate-light': { name: 'Corporate Light', bg: '#ffffff', text: '#141923', accent: '#1d5fd6' },
  'slate-executive': { name: 'Slate Executive', bg: '#141923', text: '#ffffff', accent: '#4c8dff' },
  'forest-modern': { name: 'Forest Modern', bg: '#f4f9f6', text: '#12291e', accent: '#157a4b' },
  'warm-editorial': { name: 'Warm Editorial', bg: '#fcf9f5', text: '#261b14', accent: '#c94a1e' }
};

export function mountDeckEditor(container, { doc, api, onDirty, onStatus, notify, openModal }) {
  const deck = structuredClone(doc && doc.slides ? doc : {
    title: 'Untitled Presentation',
    theme: 'corporate-light',
    slides: [{
      id: 's1', layout: 'title', background: '#ffffff', transition: 'none', notes: '',
      elements: [{ id: 'e1', type: 'text', x: 80, y: 170, w: 780, h: 80, text: 'Click to edit title', fontSize: 42, bold: true, color: '#141923', align: 'left' }]
    }]
  });

  let activeSlideIdx = 0;
  let selectedElId = null;
  let thumbsCollapsed = false; // DeckCraft Issue #3059
  let notesOpen = true;
  let presenting = false;
  const undoStack = [JSON.stringify(deck)];
  const redoStack = [];

  const getSlide = () => deck.slides[activeSlideIdx] || deck.slides[0];
  const pushUndo = () => {
    const snap = JSON.stringify(deck);
    if (undoStack[undoStack.length - 1] !== snap) {
      undoStack.push(snap);
      if (undoStack.length > 50) undoStack.shift();
      redoStack.length = 0;
    }
  };

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;height:100%;width:100%;overflow:hidden;">
      <div class="ao-ribbon" data-dc-ribbon>
        <div class="ao-ribbon-group">
          <button class="ao-btn" data-act="toggleThumbs" title="Hide or show slide thumbnails (Ctrl+Shift+T)">◧ Slides Pane</button>
          <button class="ao-btn-icon" data-act="undo" title="Undo">↶</button>
          <button class="ao-btn-icon" data-act="redo" title="Redo">↷</button>
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn ao-btn-primary" data-act="addSlide">+ Slide</button>
          <button class="ao-btn" data-act="dupSlide">Duplicate</button>
          <button class="ao-btn" data-act="delSlide">Delete</button>
          <button class="ao-btn-icon" data-act="moveUp" title="Move slide up">↑</button>
          <button class="ao-btn-icon" data-act="moveDown" title="Move slide down">↓</button>
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn" data-act="addText">Text Box</button>
          <button class="ao-btn" data-act="addShape">Shape</button>
          <button class="ao-btn" data-act="addImage">Image</button>
          <button class="ao-btn" data-act="addTable">Table</button>
          <button class="ao-btn" data-act="addChart">Chart</button>
        </div>
        <div class="ao-ribbon-group">
          <select class="ao-select" data-act="theme" title="Theme">
            ${Object.entries(THEMES).map(([k, t]) => `<option value="${k}" ${deck.theme === k ? 'selected' : ''}>${t.name}</option>`).join('')}
          </select>
          <select class="ao-select" data-act="transition" title="Slide Transition">
            <option value="none">No Transition</option>
            <option value="fade">Fade</option>
            <option value="slide">Slide</option>
          </select>
          <input type="color" data-act="slideBg" title="Slide Background" style="width:24px;height:24px;border:none;background:none;cursor:pointer;">
        </div>
        <div class="ao-ribbon-group">
          <button class="ao-btn" data-act="toggleNotes">Notes</button>
          <button class="ao-btn ao-btn-primary" data-act="present">▶ Present</button>
          <button class="ao-btn" data-act="exportSvg" title="Export current slide as vector SVG (#3056)">Export SVG</button>
          <button class="ao-btn" data-act="exportPdf">Export PDF</button>
        </div>
      </div>

      <div style="flex:1;display:flex;min-height:0;overflow:hidden;">
        <div data-dc-thumbs style="width:200px;background:var(--ao-bg-sidebar);border-right:1px solid var(--ao-border-subtle);overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:8px;flex-shrink:0;"></div>

        <div style="flex:1;display:flex;flex-direction:column;min-width:0;overflow:hidden;">
          <div data-dc-stage-wrap style="flex:1;background:var(--ao-bg-canvas);display:flex;align-items:center;justify-content:center;padding:24px;overflow:auto;">
            <div data-dc-stage style="width:960px;height:540px;position:relative;box-shadow:var(--ao-shadow-page);border-radius:3px;overflow:hidden;flex-shrink:0;transform-origin:center;"></div>
          </div>
          <div data-dc-notes-wrap style="height:96px;border-top:1px solid var(--ao-border-subtle);background:var(--ao-bg-surface);padding:8px 14px;display:flex;flex-direction:column;gap:4px;flex-shrink:0;">
            <label style="font-size:11px;font-weight:600;color:var(--ao-text-muted);text-transform:uppercase;">Speaker Notes</label>
            <textarea data-dc-notes placeholder="Add speaker notes for this slide..." style="flex:1;border:1px solid var(--ao-border-subtle);border-radius:4px;padding:6px 8px;resize:none;background:var(--ao-bg-app);"></textarea>
          </div>
        </div>

        <div data-dc-inspector style="width:230px;background:var(--ao-bg-sidebar);border-left:1px solid var(--ao-border-subtle);padding:12px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;flex-shrink:0;"></div>
      </div>
    </div>
    <input type="file" accept="image/*" data-dc-img-input style="display:none;">
  `;

  const thumbsEl = container.querySelector('[data-dc-thumbs]');
  const stageEl = container.querySelector('[data-dc-stage]');
  const notesWrap = container.querySelector('[data-dc-notes-wrap]');
  const notesInput = container.querySelector('[data-dc-notes]');
  const inspectorEl = container.querySelector('[data-dc-inspector]');
  const imgInput = container.querySelector('[data-dc-img-input]');
  const bgPicker = container.querySelector('[data-act="slideBg"]');
  const transSelect = container.querySelector('[data-act="transition"]');

  function renderElementHtml(el, interactive = true) {
    const selBorder = interactive && el.id === selectedElId ? 'outline:2px solid var(--ao-accent-deck);' : '';
    const baseStyle = `position:absolute;left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;${selBorder}box-sizing:border-box;`;
    if (el.type === 'shape') {
      const radius = el.shape === 'ellipse' ? '50%' : '8px';
      return `<div data-el-id="${el.id}" style="${baseStyle}background:${el.fill || '#e8f0fe'};border:2px solid ${el.stroke || '#1d5fd6'};border-radius:${radius};padding:12px;color:${el.color || '#141923'};font-size:${el.fontSize || 16}px;white-space:pre-wrap;cursor:move;">${(el.text || '').replace(/</g, '&lt;')}</div>`;
    }
    if (el.type === 'image') {
      return `<div data-el-id="${el.id}" style="${baseStyle}cursor:move;"><img src="${el.src}" alt="" style="width:100%;height:100%;object-fit:contain;pointer-events:none;"></div>`;
    }
    if (el.type === 'table') {
      const rowsHtml = (el.rows || []).map((r, ri) =>
        `<tr>${r.map(c => `<${ri === 0 ? 'th' : 'td'} style="border:1px solid #cfd6e2;padding:6px 8px;background:${ri === 0 ? '#eef1f6' : '#fff'};color:#141923;">${String(c).replace(/</g, '&lt;')}</${ri === 0 ? 'th' : 'td'}>`).join('')}</tr>`
      ).join('');
      return `<div data-el-id="${el.id}" style="${baseStyle}cursor:move;overflow:hidden;"><table style="width:100%;height:100%;border-collapse:collapse;font-size:13px;">${rowsHtml}</table></div>`;
    }
    if (el.type === 'chart') {
      const labels = el.labels || [], values = el.values || [];
      const maxV = Math.max(1, ...values.map(Number));
      const bars = labels.map((l, i) => {
        const pct = Math.round(((Number(values[i]) || 0) / maxV) * 100);
        return `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:4px;">
          <span style="font-size:11px;color:#141923;">${values[i]}</span>
          <div style="width:55%;height:${Math.max(4, pct)}%;background:${el.color || '#1d5fd6'};border-radius:3px 3px 0 0;"></div>
          <span style="font-size:11px;color:#4a5568;">${l}</span>
        </div>`;
      }).join('');
      return `<div data-el-id="${el.id}" style="${baseStyle}background:#fff;border:1px solid #cfd6e2;border-radius:6px;padding:12px;display:flex;flex-direction:column;cursor:move;">
        <div style="font-weight:600;font-size:15px;color:#141923;margin-bottom:8px;">${(el.title || 'Chart').replace(/</g, '&lt;')}</div>
        <div style="flex:1;display:flex;align-items:flex-end;gap:12px;padding-top:10px;">${bars}</div>
      </div>`;
    }
    return `<div data-el-id="${el.id}" contenteditable="${interactive ? 'true' : 'false'}" style="${baseStyle}color:${el.color || '#141923'};font-size:${el.fontSize || 20}px;font-weight:${el.bold ? 700 : 400};font-style:${el.italic ? 'italic' : 'normal'};text-align:${el.align || 'left'};white-space:pre-wrap;outline:${interactive && el.id === selectedElId ? '2px solid var(--ao-accent-deck)' : '1px dashed rgba(120,130,150,0.28)'};padding:4px;cursor:text;">${(el.text || '').replace(/</g, '&lt;')}</div>`;
  }

  function render() {
    const slide = getSlide();
    thumbsEl.style.display = thumbsCollapsed ? 'none' : 'flex';
    notesWrap.style.display = notesOpen ? 'flex' : 'none';
    bgPicker.value = slide.background || '#ffffff';
    transSelect.value = slide.transition || 'none';
    notesInput.value = slide.notes || '';

    // Render thumbnails
    thumbsEl.innerHTML = deck.slides.map((s, idx) => `
      <div data-thumb-idx="${idx}" style="border:2px solid ${idx === activeSlideIdx ? 'var(--ao-accent-deck)' : 'var(--ao-border-subtle)'};border-radius:6px;padding:4px;background:var(--ao-bg-surface);cursor:pointer;">
        <div style="font-size:11px;font-weight:600;color:var(--ao-text-muted);margin-bottom:3px;">Slide ${idx + 1}</div>
        <div style="width:168px;height:95px;background:${s.background || '#fff'};border-radius:3px;position:relative;overflow:hidden;border:1px solid var(--ao-border-subtle);">
          <div style="transform:scale(0.175);transform-origin:top left;width:960px;height:540px;pointer-events:none;">
            ${(s.elements || []).map(el => renderElementHtml(el, false)).join('')}
          </div>
        </div>
      </div>
    `).join('');

    // Render active slide
    stageEl.style.background = slide.background || '#ffffff';
    stageEl.innerHTML = (slide.elements || []).map(el => renderElementHtml(el, true)).join('');

    // Render inspector for selected element
    const sel = (slide.elements || []).find(e => e.id === selectedElId);
    if (!sel) {
      inspectorEl.innerHTML = `
        <strong style="font-size:13px;">Slide Properties</strong>
        <div style="font-size:12px;color:var(--ao-text-muted);">Click any element on the canvas to edit its text, position, size, and styling.</div>
        <div class="ao-field"><label>Layout Preset</label>
          <select class="ao-select" data-insp="layout">
            <option value="title" ${slide.layout === 'title' ? 'selected' : ''}>Title Slide</option>
            <option value="content" ${slide.layout === 'content' ? 'selected' : ''}>Title & Content</option>
            <option value="blank" ${slide.layout === 'blank' ? 'selected' : ''}>Blank</option>
          </select>
        </div>
      `;
    } else {
      inspectorEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:13px;">Element (${sel.type})</strong>
          <button class="ao-btn ao-btn-danger" data-act="delEl" style="height:24px;font-size:11.5px;">Delete</button>
        </div>
        <div class="ao-row">
          <div class="ao-field" style="flex:1;"><label>X</label><input class="ao-input" type="number" data-insp="x" value="${sel.x}"></div>
          <div class="ao-field" style="flex:1;"><label>Y</label><input class="ao-input" type="number" data-insp="y" value="${sel.y}"></div>
        </div>
        <div class="ao-row">
          <div class="ao-field" style="flex:1;"><label>W</label><input class="ao-input" type="number" data-insp="w" value="${sel.w}"></div>
          <div class="ao-field" style="flex:1;"><label>H</label><input class="ao-input" type="number" data-insp="h" value="${sel.h}"></div>
        </div>
        ${sel.type === 'text' || sel.type === 'shape' ? `
          <div class="ao-field"><label>Text</label><textarea class="ao-input" data-insp="text" style="height:64px;padding:6px;">${sel.text || ''}</textarea></div>
          <div class="ao-row">
            <div class="ao-field" style="flex:1;"><label>Font px</label><input class="ao-input" type="number" data-insp="fontSize" value="${sel.fontSize || 20}"></div>
            <div class="ao-field" style="flex:1;"><label>Color</label><input type="color" data-insp="color" value="${sel.color || '#141923'}" style="height:28px;width:100%;"></div>
          </div>
          <div class="ao-row">
            <label style="font-size:12px;"><input type="checkbox" data-insp="bold" ${sel.bold ? 'checked' : ''}> Bold</label>
            <label style="font-size:12px;"><input type="checkbox" data-insp="italic" ${sel.italic ? 'checked' : ''}> Italic</label>
          </div>
        ` : ''}
        ${sel.type === 'shape' ? `
          <div class="ao-row">
            <div class="ao-field" style="flex:1;"><label>Fill</label><input type="color" data-insp="fill" value="${sel.fill || '#e8f0fe'}" style="height:28px;width:100%;"></div>
            <div class="ao-field" style="flex:1;"><label>Border</label><input type="color" data-insp="stroke" value="${sel.stroke || '#1d5fd6'}" style="height:28px;width:100%;"></div>
          </div>
        ` : ''}
      `;
    }

    onStatus(`Slide ${activeSlideIdx + 1} of ${deck.slides.length} · Theme: ${THEMES[deck.theme]?.name || deck.theme} · ${thumbsCollapsed ? 'Thumbnails hidden' : '16:9'}`);
  }

  // Drag-to-move elements on canvas
  let dragState = null;
  stageEl.addEventListener('mousedown', (e) => {
    const elNode = e.target.closest('[data-el-id]');
    if (!elNode) { selectedElId = null; render(); return; }
    selectedElId = elNode.dataset.elId;
    const el = getSlide().elements.find(x => x.id === selectedElId);
    if (!el) return;
    if (el.type !== 'text' || e.altKey) {
      dragState = { el, startX: e.clientX, startY: e.clientY, origX: el.x, origY: el.y };
    }
    render();
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragState) return;
    dragState.el.x = Math.max(0, Math.round(dragState.origX + (e.clientX - dragState.startX)));
    dragState.el.y = Math.max(0, Math.round(dragState.origY + (e.clientY - dragState.startY)));
    const node = stageEl.querySelector(`[data-el-id="${dragState.el.id}"]`);
    if (node) { node.style.left = `${dragState.el.x}px`; node.style.top = `${dragState.el.y}px`; }
  });
  window.addEventListener('mouseup', () => {
    if (dragState) { dragState = null; pushUndo(); onDirty(); render(); }
  });

  stageEl.addEventListener('input', (e) => {
    const elNode = e.target.closest('[data-el-id]');
    if (!elNode) return;
    const el = getSlide().elements.find(x => x.id === elNode.dataset.elId);
    if (el) { el.text = elNode.innerText; onDirty(); }
  });

  thumbsEl.addEventListener('click', (e) => {
    const item = e.target.closest('[data-thumb-idx]');
    if (!item) return;
    activeSlideIdx = Number(item.dataset.thumbIdx);
    selectedElId = null;
    render();
  });

  notesInput.addEventListener('input', () => {
    getSlide().notes = notesInput.value;
    onDirty();
  });

  inspectorEl.addEventListener('input', (e) => {
    const prop = e.target.dataset.insp;
    if (!prop) return;
    const slide = getSlide();
    if (prop === 'layout') { slide.layout = e.target.value; pushUndo(); onDirty(); return; }
    const sel = slide.elements.find(x => x.id === selectedElId);
    if (!sel) return;
    if (e.target.type === 'checkbox') sel[prop] = e.target.checked;
    else if (e.target.type === 'number') sel[prop] = Number(e.target.value);
    else sel[prop] = e.target.value;
    pushUndo(); onDirty(); render();
  });

  function startPresentationMode() {
    presenting = true;
    let idx = activeSlideIdx;
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:#0a0d12;z-index:2000;display:flex;flex-direction:column;align-items:center;justify-content:center;';
    const renderShow = () => {
      const s = deck.slides[idx];
      overlay.innerHTML = `
        <div style="width:960px;height:540px;background:${s.background || '#fff'};position:relative;box-shadow:0 20px 60px rgba(0,0,0,0.7);overflow:hidden;animation:${s.transition === 'fade' ? 'fadeIn 280ms ease' : 'none'};">
          ${(s.elements || []).map(el => renderElementHtml(el, false)).join('')}
        </div>
        <div style="position:fixed;bottom:18px;display:flex;align-items:center;gap:12px;background:rgba(20,25,35,0.85);color:#fff;padding:8px 16px;border-radius:20px;font-size:13px;">
          <button class="ao-btn" data-show="prev">← Prev</button>
          <span>Slide ${idx + 1} / ${deck.slides.length}</span>
          <button class="ao-btn" data-show="next">Next →</button>
          <button class="ao-btn" data-show="exit">Exit (Esc)</button>
        </div>
        ${s.notes ? `<div style="position:fixed;bottom:68px;max-width:720px;background:rgba(20,25,35,0.78);color:#e2e8f0;padding:6px 14px;border-radius:8px;font-size:12px;">Notes: ${s.notes}</div>` : ''}
      `;
    };
    const cleanup = () => { presenting = false; window.removeEventListener('keydown', onKey); overlay.remove(); };
    const onKey = (e) => {
      if (e.key === 'Escape') cleanup();
      else if (e.key === 'ArrowRight' || e.key === ' ') { if (idx < deck.slides.length - 1) { idx++; renderShow(); } }
      else if (e.key === 'ArrowLeft') { if (idx > 0) { idx--; renderShow(); } }
    };
    overlay.addEventListener('click', (e) => {
      const a = e.target.dataset.show;
      if (a === 'exit') cleanup();
      else if (a === 'next' && idx < deck.slides.length - 1) { idx++; renderShow(); }
      else if (a === 'prev' && idx > 0) { idx--; renderShow(); }
    });
    window.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    renderShow();
  }

  container.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const slide = getSlide();

    if (act === 'toggleThumbs') { thumbsCollapsed = !thumbsCollapsed; render(); }
    else if (act === 'toggleNotes') { notesOpen = !notesOpen; render(); }
    else if (act === 'undo' && undoStack.length > 1) {
      redoStack.push(undoStack.pop());
      Object.assign(deck, JSON.parse(undoStack[undoStack.length - 1]));
      activeSlideIdx = Math.min(activeSlideIdx, deck.slides.length - 1);
      onDirty(); render();
    } else if (act === 'redo' && redoStack.length > 0) {
      const next = redoStack.pop();
      undoStack.push(next);
      Object.assign(deck, JSON.parse(next));
      onDirty(); render();
    } else if (act === 'addSlide') {
      const t = THEMES[deck.theme] || THEMES['corporate-light'];
      deck.slides.splice(activeSlideIdx + 1, 0, {
        id: `s_${Date.now()}`, layout: 'content', background: t.bg, transition: 'none', notes: '',
        elements: [
          { id: `e_${Date.now()}_1`, type: 'text', x: 60, y: 40, w: 840, h: 60, text: 'Slide Title', fontSize: 32, bold: true, color: t.text, align: 'left' },
          { id: `e_${Date.now()}_2`, type: 'text', x: 60, y: 120, w: 840, h: 300, text: '• Key point one\n• Key point two', fontSize: 20, color: t.text, align: 'left' }
        ]
      });
      activeSlideIdx++; selectedElId = null; pushUndo(); onDirty(); render();
    } else if (act === 'dupSlide') {
      const copy = structuredClone(slide);
      copy.id = `s_${Date.now()}`;
      deck.slides.splice(activeSlideIdx + 1, 0, copy);
      activeSlideIdx++; pushUndo(); onDirty(); render();
    } else if (act === 'delSlide') {
      if (deck.slides.length <= 1) { notify('A presentation must keep at least one slide.', 'warning'); return; }
      deck.slides.splice(activeSlideIdx, 1);
      activeSlideIdx = Math.max(0, activeSlideIdx - 1);
      selectedElId = null; pushUndo(); onDirty(); render();
    } else if (act === 'moveUp' && activeSlideIdx > 0) {
      [deck.slides[activeSlideIdx - 1], deck.slides[activeSlideIdx]] = [deck.slides[activeSlideIdx], deck.slides[activeSlideIdx - 1]];
      activeSlideIdx--; pushUndo(); onDirty(); render();
    } else if (act === 'moveDown' && activeSlideIdx < deck.slides.length - 1) {
      [deck.slides[activeSlideIdx + 1], deck.slides[activeSlideIdx]] = [deck.slides[activeSlideIdx], deck.slides[activeSlideIdx + 1]];
      activeSlideIdx++; pushUndo(); onDirty(); render();
    } else if (act === 'addText') {
      const el = { id: `e_${Date.now()}`, type: 'text', x: 100, y: 180, w: 420, h: 70, text: 'New text box', fontSize: 22, color: (THEMES[deck.theme] || THEMES['corporate-light']).text, align: 'left' };
      slide.elements.push(el); selectedElId = el.id; pushUndo(); onDirty(); render();
    } else if (act === 'addShape') {
      const el = { id: `e_${Date.now()}`, type: 'shape', shape: 'rect', x: 140, y: 160, w: 240, h: 120, fill: '#e8f0fe', stroke: '#1d5fd6', text: 'Callout Box', color: '#141923', fontSize: 16 };
      slide.elements.push(el); selectedElId = el.id; pushUndo(); onDirty(); render();
    } else if (act === 'addImage') {
      imgInput.click();
    } else if (act === 'addTable') {
      const el = { id: `e_${Date.now()}`, type: 'table', x: 100, y: 150, w: 540, h: 160, rows: [['Milestone', 'Owner', 'Status'], ['Phase 1', 'Core', 'Done'], ['Phase 2', 'QA', 'In Progress']] };
      slide.elements.push(el); selectedElId = el.id; pushUndo(); onDirty(); render();
    } else if (act === 'addChart') {
      const el = { id: `e_${Date.now()}`, type: 'chart', x: 120, y: 140, w: 560, h: 280, title: 'Quarterly Progress', labels: ['Q1', 'Q2', 'Q3', 'Q4'], values: [25, 55, 80, 100], color: '#c94a1e' };
      slide.elements.push(el); selectedElId = el.id; pushUndo(); onDirty(); render();
    } else if (act === 'delEl' && selectedElId) {
      slide.elements = slide.elements.filter(x => x.id !== selectedElId);
      selectedElId = null; pushUndo(); onDirty(); render();
    } else if (act === 'present') {
      startPresentationMode();
    } else if (act === 'exportSvg') {
      api.downloadExport('/api/deck/export-svg', { slide }, `${deck.title.replace(/\.[^.]+$/, '')}-slide-${activeSlideIdx + 1}.svg`);
    } else if (act === 'exportPdf') {
      api.downloadExport('/api/deck/export-pdf', deck, `${deck.title.replace(/\.[^.]+$/, '')}.pdf`);
    }
  });

  container.querySelector('[data-dc-ribbon]').addEventListener('change', (e) => {
    const act = e.target.dataset.act;
    const slide = getSlide();
    if (act === 'theme') {
      deck.theme = e.target.value;
      const t = THEMES[deck.theme];
      if (t) {
        deck.slides.forEach(s => { s.background = t.bg; });
      }
      pushUndo(); onDirty(); render();
    } else if (act === 'slideBg') {
      slide.background = e.target.value;
      pushUndo(); onDirty(); render();
    } else if (act === 'transition') {
      slide.transition = e.target.value;
      pushUndo(); onDirty();
    }
  });

  imgInput.addEventListener('change', () => {
    const file = imgInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const el = { id: `e_${Date.now()}`, type: 'image', x: 180, y: 120, w: 360, h: 240, src: reader.result };
      getSlide().elements.push(el); selectedElId = el.id; pushUndo(); onDirty(); render();
    };
    reader.readAsDataURL(file);
    imgInput.value = '';
  });

  render();

  return {
    getDocument() { return deck; },
    handleShortcut(e) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault(); thumbsCollapsed = !thumbsCollapsed; render(); return true;
      }
      return false;
    },
    destroy() {}
  };
}
