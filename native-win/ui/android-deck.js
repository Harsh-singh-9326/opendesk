// OpenDesk Android Slides Studio — Touch-Native Presentation Editor & Presenter
// OOXML PPTX R/W via fflate (MIT) & PptxGenJS (MIT), Lucide SVG Icons (ISC).
// Auto-fitted 16:9 touch stage, direct drag & corner-handle resize, Gboard text editing,
// shapes/tables/charts/images/themes/speaker notes, filmstrip, SVG/PDF export, & Fullscreen Presenter + Laser.

const EMU_PER_PX = 9525;
const SLIDE_W = 960;
const SLIDE_H = 540;

const loaded = new Map();
function loadScript(src) {
  if (loaded.has(src)) return loaded.get(src);
  const p = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res();
    s.onerror = () => rej(new Error('Failed loading ' + src));
    document.head.appendChild(s);
  });
  loaded.set(src, p);
  return p;
}

const THEMES = {
  corporate: { name: 'Corporate Blue', bg: '#ffffff', text: '#0f172a', accent: '#1d4ed8', fill: '#e8f0fe' },
  slate: { name: 'Slate Executive', bg: '#0f172a', text: '#f8fafc', accent: '#60a5fa', fill: '#1e293b' },
  forest: { name: 'Forest Studio', bg: '#f4f9f6', text: '#102a1d', accent: '#157a4b', fill: '#dcfce7' },
  editorial: { name: 'Warm Editorial', bg: '#fcf9f5', text: '#261b14', accent: '#c94a1e', fill: '#ffedd5' }
};

function ico(name, size = 16) {
  return window.ODIcons?.svg ? window.ODIcons.svg(name, size) : '';
}
function esc(s) {
  return String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
}
function escXml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function unescXml(s) {
  return String(s ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

export async function decodePptxBytes(bytes, title = 'Presentation.pptx') {
  await loadScript('/vendor/office/fflate.js');
  const { unzipSync, strFromU8 } = window.fflate;
  const zip = unzipSync(new Uint8Array(bytes));
  const presRaw = zip['ppt/presentation.xml'];
  if (!presRaw) throw new Error('Invalid PPTX');
  const presXml = strFromU8(presRaw);
  const presRelsXml = zip['ppt/_rels/presentation.xml.rels'] ? strFromU8(zip['ppt/_rels/presentation.xml.rels']) : '';
  const presRels = new Map();
  for (const m of presRelsXml.matchAll(/<Relationship[^>]+Id="([^"]+)"[^>]+Target="([^"]+)"/g)) {
    presRels.set(m[1], m[2].startsWith('/') ? m[2].slice(1) : 'ppt/' + m[2]);
  }
  const slidePaths = [...presXml.matchAll(/<p:sldId[^>]*r:id="([^"]+)"/g)].map(m => presRels.get(m[1])).filter(Boolean);
  if (!slidePaths.length) {
    Object.keys(zip).filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort().forEach(k => slidePaths.push(k));
  }

  const textOf = xml => [...xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)].map(([, p]) =>
    [...p.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/>/g)].map(([, t]) => t === undefined ? '\n' : unescXml(t)).join('')
  ).join('\n');

  const slides = slidePaths.map((sPath, idx) => {
    const sXml = strFromU8(zip[sPath] || new Uint8Array());
    const bgM = sXml.match(/<p:bg>[\s\S]*?<a:srgbClr[^>]*val="([0-9A-Fa-f]{6})"/);
    const background = bgM ? `#${bgM[1]}` : '#ffffff';
    const relPath = sPath.replace(/(^|\/)([^/]+)$/, '$1_rels/$2.rels');
    const relXml = zip[relPath] ? strFromU8(zip[relPath]) : '';
    const relMap = new Map();
    for (const m of relXml.matchAll(/<Relationship[^>]+Id="([^"]+)"[^>]+Target="([^"]+)"/g)) {
      const tgt = m[2].replace(/^\.\.\//, 'ppt/');
      relMap.set(m[1], tgt.startsWith('ppt/') ? tgt : 'ppt/slides/' + tgt);
    }

    const elements = [];
    let eid = 1;
    for (const [, kind, inner] of sXml.matchAll(/<p:(sp|pic|graphicFrame)\b[^>]*>([\s\S]*?)<\/p:\1>/g)) {
      const offM = inner.match(/<a:off\s+x="(-?\d+)"\s+y="(-?\d+)"/);
      const extM = inner.match(/<a:ext\s+cx="(\d+)"\s+cy="(\d+)"/);
      const x = offM ? Math.round(Number(offM[1]) / EMU_PER_PX) : 60;
      const y = offM ? Math.round(Number(offM[2]) / EMU_PER_PX) : 60 + eid * 50;
      const w = extM ? Math.max(40, Math.round(Number(extM[1]) / EMU_PER_PX)) : 480;
      const h = extM ? Math.max(30, Math.round(Number(extM[2]) / EMU_PER_PX)) : 70;

      if (kind === 'pic') {
        const rId = inner.match(/r:embed="([^"]+)"/)?.[1];
        const imgPath = rId && relMap.get(rId);
        const imgRaw = imgPath && zip[imgPath];
        if (imgRaw) {
          const ext = (imgPath.split('.').pop() || 'png').toLowerCase();
          let b64 = '';
          for (let i = 0; i < imgRaw.length; i += 4096) b64 += String.fromCharCode(...imgRaw.subarray(i, i + 4096));
          elements.push({ id: `e${idx}_${eid++}`, type: 'image', x, y, w, h, src: `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${btoa(b64)}` });
        }
        continue;
      }
      if (kind === 'graphicFrame') {
        const rows = [...inner.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)].map(([, row]) =>
          [...row.matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)].map(([, cell]) => textOf(cell)));
        if (rows.length) elements.push({ id: `e${idx}_${eid++}`, type: 'table', x, y, w, h, rows });
        continue;
      }
      const text = textOf(inner);
      const alg = inner.match(/<a:pPr\b[^>]*\balgn="([^"]+)"/)?.[1];
      const align = alg === 'ctr' ? 'center' : (alg === 'r' ? 'right' : 'left');
      const prst = inner.match(/<a:prstGeom[^>]*prst="([^"]+)"/)?.[1];
      const fillM = inner.match(/<p:spPr[\s\S]*?<a:solidFill>\s*<a:srgbClr[^>]*val="([0-9A-Fa-f]{6})"/);
      const szM = inner.match(/<a:rPr[^>]*sz="(\d+)"/);
      const bold = /<a:rPr[^>]*b="1"/.test(inner);
      const italic = /<a:rPr[^>]*i="1"/.test(inner);
      const colM = inner.match(/<a:rPr[\s\S]*?<a:srgbClr[^>]*val="([0-9A-Fa-f]{6})"/);

      if (fillM || (prst && !/txBox="1"/.test(inner) && !text)) {
        elements.push({
          id: `e${idx}_${eid++}`, type: 'shape',
          shape: prst === 'ellipse' ? 'ellipse' : (prst === 'triangle' ? 'triangle' : 'rect'),
          x, y, w, h, fill: fillM ? `#${fillM[1]}` : '#e8f0fe', stroke: '#1d4ed8',
          text, fontSize: szM ? Math.round(Number(szM[1]) / 100) : 18, bold, italic,
          color: colM ? `#${colM[1]}` : '#0f172a', align
        });
      } else if (text) {
        elements.push({
          id: `e${idx}_${eid++}`, type: 'text', x, y, w, h, text,
          fontSize: szM ? Math.round(Number(szM[1]) / 100) : 22, bold, italic,
          color: colM ? `#${colM[1]}` : '#0f172a', align
        });
      }
    }

    const noteTgt = [...relMap.values()].find(t => t.includes('notesSlides/'));
    let notes = '';
    if (noteTgt && zip[noteTgt]) {
      const nXml = strFromU8(zip[noteTgt]);
      notes = [...nXml.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)].map(m => unescXml(m[1])).join(' ').trim();
    }
    const trans = sXml.match(/<p:transition\b[^>]*>\s*<p:(fade|push)\b/)?.[1];
    return { id: `s_${idx + 1}`, background, transition: trans === 'push' ? 'slide' : (trans || 'none'), hidden: false, notes, elements };
  });

  if (!slides.length) {
    slides.push({
      id: 's_1', background: '#ffffff', transition: 'none', hidden: false, notes: '',
      elements: [{ id: 'e_1', type: 'text', x: 80, y: 180, w: 800, h: 90, text: 'Tap twice to edit title', fontSize: 40, bold: true, color: '#0f172a', align: 'center' }]
    });
  }
  return { title, theme: 'corporate', slides };
}

export async function encodePptxBytes(deck) {
  await loadScript('/vendor/office/pptxgen.bundle.js');
  const PptxGen = window.PptxGenJS;
  const pptx = new PptxGen();
  pptx.layout = 'LAYOUT_16x9'; // 10 x 5.625 in -> matches 960x540 (96 px/in)
  pptx.title = deck.title || 'OpenDesk Presentation';

  const toIn = px => (Number(px) || 0) / 96;
  const cleanHex = c => String(c || '#0f172a').replace('#', '').toUpperCase().padEnd(6, '0').slice(0, 6);

  for (const s of deck.slides || []) {
    const slide = pptx.addSlide();
    if (s.background) slide.background = { color: cleanHex(s.background) };
    if (s.notes) slide.addNotes(s.notes);

    for (const el of s.elements || []) {
      const opts = { x: toIn(el.x), y: toIn(el.y), w: Math.max(0.4, toIn(el.w)), h: Math.max(0.3, toIn(el.h)) };
      if (el.type === 'text') {
        slide.addText(el.text || '', {
          ...opts, fontSize: Math.max(8, Math.round((el.fontSize || 20) * 0.75)),
          bold: !!el.bold, italic: !!el.italic, color: cleanHex(el.color), align: el.align || 'left'
        });
      } else if (el.type === 'shape') {
        const shapeType = el.shape === 'ellipse' ? pptx.ShapeType.ellipse
          : (el.shape === 'triangle' ? pptx.ShapeType.triangle : pptx.ShapeType.roundRect);
        slide.addShape(shapeType, {
          ...opts,
          fill: { color: cleanHex(el.fill || '#e8f0fe') },
          line: { color: cleanHex(el.stroke || '#1d4ed8'), width: 1.5 }
        });
        if (el.text) {
          slide.addText(el.text, { ...opts, fontSize: Math.max(8, Math.round((el.fontSize || 16) * 0.75)), bold: !!el.bold, color: cleanHex(el.color), align: el.align || 'center' });
        }
      } else if (el.type === 'image' && el.src) {
        try { slide.addImage({ data: el.src, ...opts }); } catch {}
      } else if (el.type === 'table' && el.rows?.length) {
        slide.addTable(el.rows, { ...opts, border: { pt: 1, color: 'CBD5E1' }, fontSize: 12 });
      } else if (el.type === 'chart' && el.labels?.length) {
        slide.addChart(pptx.ChartType.bar, [{ name: el.title || 'Series 1', labels: el.labels, values: el.values.map(Number) }], { ...opts, showTitle: true, title: el.title || 'Chart' });
      }
    }
  }
  const out = await pptx.write({ outputType: 'uint8array' });
  return new Uint8Array(out);
}

export async function createBlankPptxBytes() {
  return await encodePptxBytes({
    title: 'Presentation1.pptx',
    slides: [{
      id: 's_1', background: '#ffffff', notes: '', transition: 'none',
      elements: [
        { id: 'e_1', type: 'text', x: 90, y: 165, w: 780, h: 85, text: 'Presentation Title', fontSize: 42, bold: true, color: '#0f172a', align: 'center' },
        { id: 'e_2', type: 'text', x: 160, y: 270, w: 640, h: 55, text: 'OpenDesk Slides · Double-tap any text to edit', fontSize: 22, color: '#475569', align: 'center' }
      ]
    }]
  });
}

export async function mountAndroidDeck(pane, initialBytes, signal, opts = {}) {
  const { fileName = 'Presentation1.pptx', isBlankNew, onDirtyChange, onStatusChange, onOpenTools } = opts;
  let deck;
  try {
    if (!isBlankNew && (!initialBytes || !initialBytes.byteLength)) throw new Error('empty');
    deck = initialBytes && initialBytes.byteLength
      ? await decodePptxBytes(initialBytes, fileName)
      : {
        title: fileName, theme: 'corporate',
        slides: [{
          id: 's_1', background: '#ffffff', transition: 'none', hidden: false, notes: '',
          elements: [
            { id: 'e_1', type: 'text', x: 90, y: 165, w: 780, h: 85, text: 'Presentation Title', fontSize: 42, bold: true, color: '#0f172a', align: 'center' },
            { id: 'e_2', type: 'text', x: 160, y: 270, w: 640, h: 55, text: 'Double-tap to edit text · Drag to move', fontSize: 22, color: '#475569', align: 'center' }
          ]
        }]
      };
  } catch (err) {
    const msg = window.formatOpenDeskError?.('deck', err, fileName) || { title: "OpenDesk Slides couldn't open this presentation.", reason: 'The file appears to be corrupted or damaged.' };
    pane.innerHTML = `<div class="od-ed-ws" style="justify-content:center;padding:24px;"><div class="md-empty-card">${ico('presentation', 28)}<strong>${esc(msg.title)}</strong><p>${esc(msg.reason)}</p><div class="md-empty-btns"><button class="btn btn-p" data-err-open>${ico('folder', 16)} Choose Another File</button><button class="btn" data-err-home>Back to Home</button></div></div></div>`;
    pane.querySelector('[data-err-open]')?.addEventListener('click', () => window.openLocalFileDialog?.());
    pane.querySelector('[data-err-home]')?.addEventListener('click', () => window.activateTab?.(null));
    return null;
  }
  if (signal.aborted) return null;

  let activeIdx = 0;
  let selectedId = null;
  let dirty = false;
  const undoStack = [JSON.stringify(deck)], redoStack = [];
  const getSlide = () => deck.slides[activeIdx] || deck.slides[0];
  const markDirty = v => { dirty = !!v; onDirtyChange?.(dirty); };
  const pushUndo = () => {
    const s = JSON.stringify(deck);
    if (undoStack[undoStack.length - 1] !== s) { undoStack.push(s); if (undoStack.length > 50) undoStack.shift(); redoStack.length = 0; }
    markDirty(true);
  };

  pane.innerHTML = `
    <div class="od-ed-ws od-deck-ws">
      <div class="od-ed-ribbon" data-d-ribbon>
        <button class="od-pill primary" data-dact="present">${ico('play', 15)}<span>Present</span></button>
        <button class="od-pill" data-dact="addSlide">${ico('plus', 15)}<span>Slide</span></button>
        <button class="od-pill" data-dact="addText">${ico('text', 15)}<span>Text</span></button>
        <button class="od-pill" data-dact="addShape">${ico('rect', 15)}<span>Shape</span></button>
        <button class="od-pill" data-dact="addImage">${ico('image', 15)}<span>Image</span></button>
        <button class="od-pill" data-dact="addTable">${ico('table', 15)}<span>Table</span></button>
        <button class="od-pill" data-dact="addChart">${ico('chart', 15)}<span>Chart</span></button>
        <button class="od-pill" data-dact="theme">${ico('palette', 15)}<span>Theme</span></button>
        <button class="od-pill" data-dact="notes">${ico('note', 15)}<span>Notes</span></button>
        <button class="od-pill" data-dact="tools">${ico('sliders', 15)}<span>Tools</span></button>
      </div>
      <div class="od-deck-stage-wrap" data-d-wrap>
        <div class="od-deck-stage" data-d-stage></div>
      </div>
      <div class="pdf-subbar" data-d-elbar hidden></div>
      <div class="od-deck-strip" data-d-strip></div>
      <input type="file" accept="image/*" data-d-imgfile hidden>
    </div>`;

  const wrapEl = pane.querySelector('[data-d-wrap]');
  const stageEl = pane.querySelector('[data-d-stage]');
  const elbarEl = pane.querySelector('[data-d-elbar]');
  const stripEl = pane.querySelector('[data-d-strip]');
  const imgInput = pane.querySelector('[data-d-imgfile]');

  function fitStage() {
    const availW = Math.max(220, wrapEl.clientWidth - 20);
    const availH = Math.max(150, wrapEl.clientHeight - 20);
    const scale = Math.min(availW / SLIDE_W, availH / SLIDE_H);
    stageEl.style.transform = `scale(${scale.toFixed(4)})`;
    stageEl._scale = scale;
  }
  const ro = new ResizeObserver(fitStage);
  ro.observe(wrapEl);
  signal.addEventListener('abort', () => ro.disconnect(), { once: true });

  function renderEl(el, interactive = true) {
    const selCls = interactive && el.id === selectedId ? ' selected' : '';
    const base = `left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;`;
    const handle = interactive && el.id === selectedId ? `<div class="od-deck-handle" data-resize="${el.id}"></div>` : '';
    if (el.type === 'shape') {
      const rad = el.shape === 'ellipse' ? '50%' : '12px';
      return `<div class="od-deck-el${selCls}" data-el-id="${el.id}" style="${base}background:${el.fill || '#e8f0fe'};border:2.5px solid ${el.stroke || '#1d4ed8'};border-radius:${rad};padding:12px;display:flex;align-items:center;justify-content:center;color:${el.color || '#0f172a'};font-size:${el.fontSize || 18}px;font-weight:${el.bold ? 700 : 500};text-align:${el.align || 'center'};white-space:pre-wrap;">${esc(el.text || '')}${handle}</div>`;
    }
    if (el.type === 'image') {
      return `<div class="od-deck-el${selCls}" data-el-id="${el.id}" style="${base}"><img src="${el.src}" alt="" style="width:100%;height:100%;object-fit:contain;pointer-events:none;">${handle}</div>`;
    }
    if (el.type === 'table') {
      const trs = (el.rows || []).map((r, ri) => `<tr>${r.map(c => `<${ri === 0 ? 'th' : 'td'} style="border:1px solid #cbd5e1;padding:6px 8px;background:${ri === 0 ? '#eef2ff' : '#fff'};color:#0f172a;">${esc(c)}</${ri === 0 ? 'th' : 'td'}>`).join('')}</tr>`).join('');
      return `<div class="od-deck-el${selCls}" data-el-id="${el.id}" style="${base}overflow:hidden;"><table style="width:100%;height:100%;border-collapse:collapse;font-size:15px;">${trs}</table>${handle}</div>`;
    }
    if (el.type === 'chart') {
      const labels = el.labels || ['Q1', 'Q2', 'Q3', 'Q4'], vals = (el.values || [24, 42, 36, 58]).map(Number);
      const maxV = Math.max(1, ...vals);
      const bars = labels.map((l, i) => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:4px;"><span style="font-size:13px;color:#334155;">${vals[i]}</span><div style="width:52%;height:${Math.max(8, Math.round(vals[i] / maxV * 100))}%;background:${el.color || '#1d4ed8'};border-radius:5px 5px 0 0;"></div><span style="font-size:13px;color:#475569;">${esc(l)}</span></div>`).join('');
      return `<div class="od-deck-el${selCls}" data-el-id="${el.id}" style="${base}background:#fff;border:1.5px solid #cbd5e1;border-radius:10px;padding:12px;display:flex;flex-direction:column;"><div style="font-weight:700;font-size:17px;color:#0f172a;margin-bottom:6px;">${esc(el.title || 'Chart')}</div><div style="flex:1;display:flex;align-items:flex-end;gap:12px;">${bars}</div>${handle}</div>`;
    }
    return `<div class="od-deck-el${selCls}" data-el-id="${el.id}" ${interactive ? 'contenteditable="true"' : ''} style="${base}padding:6px;color:${el.color || '#0f172a'};font-size:${el.fontSize || 24}px;font-weight:${el.bold ? 700 : 400};font-style:${el.italic ? 'italic' : 'normal'};text-align:${el.align || 'left'};white-space:pre-wrap;outline:${interactive && el.id === selectedId ? '2.5px solid #c94a1e' : '1px dashed rgba(100,116,139,.25)'};">${esc(el.text || '')}${handle}</div>`;
  }

  function render() {
    const slide = getSlide();
    stageEl.style.background = slide.background || '#ffffff';
    stageEl.innerHTML = (slide.elements || []).map(el => renderEl(el, true)).join('');
    stripEl.innerHTML = deck.slides.map((s, idx) => `
      <div class="od-deck-thumb ${idx === activeIdx ? 'active' : ''}" data-slide-idx="${idx}">
        <div class="od-deck-thumb-mini" style="background:${s.background || '#fff'};">
          <div style="transform:scale(0.1);transform-origin:top left;width:960px;height:540px;pointer-events:none;">
            ${(s.elements || []).map(el => renderEl(el, false)).join('')}
          </div>
        </div>
        <div style="font-size:11px;font-weight:700;text-align:center;margin-top:3px;color:var(--text2);">Slide ${idx + 1}</div>
      </div>`).join('') + `<button class="od-pill" data-dact="addSlide">${ico('plus', 15)}</button>`;
    fitStage();
    const selEl = (slide.elements || []).find(e => e.id === selectedId);
    if (!selEl || !elbarEl) {
      if (elbarEl) elbarEl.hidden = true;
    } else {
      elbarEl.hidden = false;
      elbarEl.innerHTML = `
        <span style="font-size:11.5px;font-weight:700;color:var(--text2);text-transform:uppercase;flex-shrink:0;">${esc(selEl.type)}</span>
        ${selEl.type === 'text' || selEl.type === 'shape' ? `
          <button class="pdf-sub-pill ${selEl.bold ? 'active' : ''}" data-delact="bold">${ico('bold', 14)}</button>
          <button class="pdf-sub-pill" data-delact="fontDown">A−</button>
          <button class="pdf-sub-pill" data-delact="fontUp">A+</button>
        ` : ''}
        <button class="pdf-sub-pill" data-delact="front">${ico('front', 14)} Front</button>
        <button class="pdf-sub-pill" data-delact="dup">${ico('copy', 14)} Copy</button>
        <button class="pdf-sub-pill" data-delact="del" style="color:var(--err);">${ico('trash', 14)} Delete</button>`;
      elbarEl.querySelectorAll('[data-delact]').forEach(b => b.onclick = () => {
        const act = b.dataset.delact;
        if (act === 'bold') selEl.bold = !selEl.bold;
        else if (act === 'fontUp') selEl.fontSize = Math.min(72, (selEl.fontSize || 22) + 4);
        else if (act === 'fontDown') selEl.fontSize = Math.max(10, (selEl.fontSize || 22) - 4);
        else if (act === 'front') { slide.elements = [...slide.elements.filter(x => x.id !== selEl.id), selEl]; }
        else if (act === 'dup') {
          const cp = structuredClone(selEl); cp.id = 'e_' + Date.now(); cp.x += 24; cp.y += 24;
          slide.elements.push(cp); selectedId = cp.id;
        } else if (act === 'del') {
          slide.elements = slide.elements.filter(x => x.id !== selEl.id); selectedId = null;
        }
        pushUndo(); render();
      });
    }
    onStatusChange?.(`Slide ${activeIdx + 1} / ${deck.slides.length}`);
  }

  let drag = null;
  stageEl.addEventListener('pointerdown', e => {
    const resizer = e.target.closest('[data-resize]');
    if (resizer) {
      e.preventDefault(); e.stopPropagation();
      const el = getSlide().elements.find(x => x.id === resizer.dataset.resize);
      if (!el) return;
      stageEl.setPointerCapture?.(e.pointerId);
      drag = { mode: 'resize', el, sx: e.clientX, sy: e.clientY, ow: el.w, oh: el.h };
      return;
    }
    const elNode = e.target.closest('[data-el-id]');
    if (!elNode) { selectedId = null; render(); return; }
    selectedId = elNode.dataset.elId;
    const el = getSlide().elements.find(x => x.id === selectedId);
    if (!el) return;
    if (el.type !== 'text') e.preventDefault();
    drag = { mode: 'move', el, sx: e.clientX, sy: e.clientY, ox: el.x, oy: el.y, moved: false };
    stageEl.setPointerCapture?.(e.pointerId);
    render();
  });

  stageEl.addEventListener('pointermove', e => {
    if (!drag) return;
    const sc = stageEl._scale || 1;
    const dx = (e.clientX - drag.sx) / sc, dy = (e.clientY - drag.sy) / sc;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    if (!drag.moved) return;
    if (drag.mode === 'move') {
      drag.el.x = Math.max(0, Math.min(SLIDE_W - 40, Math.round(drag.ox + dx)));
      drag.el.y = Math.max(0, Math.min(SLIDE_H - 30, Math.round(drag.oy + dy)));
    } else {
      drag.el.w = Math.max(60, Math.round(drag.ow + dx));
      drag.el.h = Math.max(40, Math.round(drag.oh + dy));
    }
    const node = stageEl.querySelector(`[data-el-id="${drag.el.id}"]`);
    if (node) { node.style.left = drag.el.x + 'px'; node.style.top = drag.el.y + 'px'; node.style.width = drag.el.w + 'px'; node.style.height = drag.el.h + 'px'; }
  });
  stageEl.addEventListener('pointerup', () => {
    if (drag?.moved) { pushUndo(); render(); }
    drag = null;
  });

  stageEl.addEventListener('input', e => {
    const n = e.target.closest('[data-el-id]');
    const el = n && getSlide().elements.find(x => x.id === n.dataset.elId);
    if (el) { el.text = n.innerText; markDirty(true); }
  });

  stripEl.addEventListener('click', e => {
    const th = e.target.closest('[data-slide-idx]');
    if (th) { activeIdx = Number(th.dataset.slideIdx); selectedId = null; render(); }
  });

  imgInput.onchange = () => {
    const file = imgInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      getSlide().elements.push({ id: 'e_' + Date.now(), type: 'image', x: 240, y: 120, w: 420, h: 280, src: reader.result });
      selectedId = getSlide().elements.at(-1).id;
      pushUndo(); render();
    };
    reader.readAsDataURL(file);
    imgInput.value = '';
  };

  function startPresent() {
    let idx = activeIdx;
    let showNotes = false;
    const ov = document.createElement('div');
    ov.className = 'od-deck-present';
    const paintShow = () => {
      const s = deck.slides[idx];
      const sc = Math.min((window.innerWidth - 16) / SLIDE_W, (window.innerHeight - 90) / SLIDE_H);
      ov.innerHTML = `
        <div class="od-deck-stage" style="background:${s.background || '#fff'};transform:scale(${sc.toFixed(4)});pointer-events:none;">
          ${(s.elements || []).map(el => renderEl(el, false)).join('')}
        </div>
        ${showNotes && s.notes ? `<div style="position:fixed;bottom:76px;max-width:90vw;padding:8px 14px;border-radius:12px;background:rgba(15,23,42,.88);color:#f8fafc;font-size:13px;">${esc(s.notes)}</div>` : ''}
        <div style="position:fixed;bottom:14px;display:flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;background:rgba(20,25,35,.88);color:#fff;">
          <button class="od-pill" data-p="prev">${ico('chevLeft', 15)}</button>
          <span style="font-size:12.5px;font-weight:700;">${idx + 1} / ${deck.slides.length}</span>
          <button class="od-pill" data-p="next">${ico('chevRight', 15)}</button>
          <button class="od-pill" data-p="notes">${ico('note', 15)}</button>
          <button class="od-pill primary" data-p="exit">${ico('close', 15)}<span>Exit</span></button>
        </div>`;
    };
    const laser = document.createElement('div');
    laser.className = 'od-deck-laser';
    laser.hidden = true;
    ov.appendChild(laser);
    let sx = null;
    ov.addEventListener('pointerdown', e => { if (!e.target.closest('button')) { sx = e.clientX; laser.hidden = false; laser.style.left = e.clientX + 'px'; laser.style.top = e.clientY + 'px'; } });
    ov.addEventListener('pointermove', e => { if (!laser.hidden) { laser.style.left = e.clientX + 'px'; laser.style.top = e.clientY + 'px'; } });
    ov.addEventListener('pointerup', e => {
      laser.hidden = true;
      if (sx != null && Math.abs(e.clientX - sx) > 54) {
        if (e.clientX < sx && idx < deck.slides.length - 1) { idx++; paintShow(); }
        else if (e.clientX > sx && idx > 0) { idx--; paintShow(); }
      }
      sx = null;
    });
    ov.addEventListener('click', e => {
      const a = e.target.closest('[data-p]')?.dataset.p;
      if (a === 'exit') ov.remove();
      else if (a === 'next' && idx < deck.slides.length - 1) { idx++; paintShow(); }
      else if (a === 'prev' && idx > 0) { idx--; paintShow(); }
      else if (a === 'notes') { showNotes = !showNotes; paintShow(); }
    });
    document.body.appendChild(ov);
    paintShow();
  }

  function runCommand(cmd) {
    const s = getSlide();
    const t = THEMES[deck.theme] || THEMES.corporate;
    if (cmd === 'present') { startPresent(); return; }
    if (cmd === 'addSlide') {
      deck.slides.splice(activeIdx + 1, 0, {
        id: 's_' + Date.now(), background: t.bg, transition: 'fade', notes: '',
        elements: [
          { id: 'e_' + Date.now() + 'a', type: 'text', x: 64, y: 44, w: 832, h: 64, text: 'Slide Title', fontSize: 34, bold: true, color: t.text, align: 'left' },
          { id: 'e_' + Date.now() + 'b', type: 'text', x: 64, y: 128, w: 832, h: 320, text: '• Point one\n• Point two', fontSize: 22, color: t.text, align: 'left' }
        ]
      });
      activeIdx++; selectedId = null; pushUndo(); render(); return;
    }
    if (cmd === 'dupSlide') {
      const copy = structuredClone(s); copy.id = 's_' + Date.now();
      deck.slides.splice(activeIdx + 1, 0, copy);
      activeIdx++; pushUndo(); render(); return;
    }
    if (cmd === 'delSlide') {
      if (deck.slides.length <= 1) return window.toast?.('Presentation must keep at least 1 slide', 'info');
      deck.slides.splice(activeIdx, 1);
      activeIdx = Math.max(0, activeIdx - 1); selectedId = null; pushUndo(); render(); return;
    }
    if (cmd === 'addText') {
      const el = { id: 'e_' + Date.now(), type: 'text', x: 140, y: 180, w: 500, h: 80, text: 'New text box', fontSize: 24, color: t.text, align: 'left' };
      s.elements.push(el); selectedId = el.id; pushUndo(); render(); return;
    }
    if (cmd === 'addShape') {
      const el = { id: 'e_' + Date.now(), type: 'shape', shape: 'rect', x: 240, y: 170, w: 280, h: 140, fill: t.fill, stroke: t.accent, color: t.text, text: 'Shape', fontSize: 20, bold: true };
      s.elements.push(el); selectedId = el.id; pushUndo(); render(); return;
    }
    if (cmd === 'addImage') { imgInput.click(); return; }
    if (cmd === 'addTable') {
      const el = { id: 'e_' + Date.now(), type: 'table', x: 140, y: 140, w: 660, h: 220, rows: [['Metric', 'Q1', 'Q2'], ['Growth', '24%', '38%'], ['Users', '12K', '19K']] };
      s.elements.push(el); selectedId = el.id; pushUndo(); render(); return;
    }
    if (cmd === 'addChart') {
      const el = { id: 'e_' + Date.now(), type: 'chart', x: 160, y: 120, w: 620, h: 300, title: 'Quarterly Progress', labels: ['Q1', 'Q2', 'Q3', 'Q4'], values: [28, 46, 62, 85], color: t.accent };
      s.elements.push(el); selectedId = el.id; pushUndo(); render(); return;
    }
    if (cmd === 'theme') {
      const keys = Object.keys(THEMES);
      deck.theme = keys[(keys.indexOf(deck.theme) + 1) % keys.length];
      const nt = THEMES[deck.theme];
      s.background = nt.bg;
      s.elements.forEach(el => { if (el.type === 'text') el.color = nt.text; });
      pushUndo(); render();
      window.toast?.(`Theme: ${nt.name}`);
      return;
    }
    if (cmd === 'notes') {
      const txt = window.prompt('Speaker notes for Slide ' + (activeIdx + 1) + ':', s.notes || '');
      if (txt !== null) { s.notes = txt; pushUndo(); render(); }
      return;
    }
    if (cmd === 'delEl') {
      if (!selectedId) return window.toast?.('Tap an element first', 'info');
      s.elements = s.elements.filter(x => x.id !== selectedId);
      selectedId = null; pushUndo(); render(); return;
    }
    if (cmd === 'tools') onOpenTools?.();
  }

  pane.addEventListener('click', e => {
    const btn = e.target.closest('[data-dact]');
    if (btn) runCommand(btn.dataset.dact);
  });

  const controller = {
    runCommand,
    undo() {
      if (undoStack.length <= 1) return false;
      redoStack.push(undoStack.pop());
      deck = JSON.parse(undoStack[undoStack.length - 1]);
      activeIdx = Math.min(activeIdx, deck.slides.length - 1);
      markDirty(undoStack.length > 1); render(); return true;
    },
    redo() {
      if (!redoStack.length) return false;
      const next = redoStack.pop();
      undoStack.push(next);
      deck = JSON.parse(next);
      markDirty(true); render(); return true;
    },
    async exportBytes() {
      const bytes = await encodePptxBytes(deck);
      markDirty(false);
      return bytes;
    },
    exportCurrentSvg() {
      const s = getSlide();
      const body = (s.elements || []).map(el =>
        `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" fill="${escXml(el.fill || 'none')}" stroke="${escXml(el.stroke || 'none')}"/><text x="${el.x + 12}" y="${el.y + 32}" font-size="${el.fontSize || 20}" fill="${escXml(el.color || '#0f172a')}">${escXml(el.text || el.title || '')}</text>`
      ).join('');
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SLIDE_W} ${SLIDE_H}"><rect width="${SLIDE_W}" height="${SLIDE_H}" fill="${escXml(s.background || '#ffffff')}"/>${body}</svg>`;
    },
    getSummary: () => ({
      slide: activeIdx + 1,
      slides: deck.slides.length,
      theme: deck.theme,
      dirty,
      undoCount: Math.max(0, undoStack.length - 1),
      redoCount: redoStack.length
    })
  };
  pane._editorController = controller;
  render();
  return controller;
}
