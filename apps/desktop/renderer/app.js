// ArtOffice Unified Desktop Application Shell
// Lazy-loads WordCraft, GridCraft, DeckCraft, and PDFCraft modules on demand.
// Provides unified Home screen, Recent/Pinned/Frequent docs, Templates, Drag-and-Drop opening,
// Autosave + Crash Recovery, Version History, Local Backup, Settings, and Help.

import { ICONS } from '/packages/design-system/icons.js';

const TOKEN = window.__ARTOFFICE_TOKEN__;

const api = {
  async get(url) {
    const r = await fetch(url, { headers: { 'x-artoffice-token': TOKEN } });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    return data;
  },
  async post(url, body = {}) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-artoffice-token': TOKEN },
      body: JSON.stringify(body)
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    return data;
  },
  triggerBase64Download(base64, fileName, mime) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  async downloadExport(endpoint, payload, fileName) {
    try {
      const res = await this.post(endpoint, payload);
      this.triggerBase64Download(res.base64, fileName, res.mime);
      notify(`Exported ${fileName}`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  }
};

const appState = {
  boot: null,
  homeSection: 'home', // home | recent | pinned | templates | word | grid | deck | pdf | backup | settings | help
  homeFilter: 'all',
  homeSearch: '',
  tabs: [], // { id, moduleType, title, filePath, sha256, dirty, doc, mountEl, instance, statusText }
  activeTabId: null // null = Home screen
};

// DOM References
const mainEl = document.getElementById('ao-main');
const tabsEl = document.getElementById('doc-tabs');
const btnHome = document.getElementById('btn-home');
const btnOpen = document.getElementById('btn-open-file');
const btnSave = document.getElementById('btn-save-file');
const btnSaveAs = document.getElementById('btn-save-as');
const btnVersions = document.getElementById('btn-versions');
const btnTheme = document.getElementById('btn-theme');
const statusSave = document.getElementById('status-save');
const statusDetail = document.getElementById('status-detail');
const statusEngine = document.getElementById('status-engine');
const toastsEl = document.getElementById('ao-toasts');
const hiddenOpenInput = document.getElementById('hidden-open-input');

document.getElementById('brand-logo').innerHTML = ICONS.logo;

function notify(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `ao-toast ${type}`;
  el.innerHTML = `<span>${String(message).replace(/</g, '&lt;')}</span><button class="ao-btn-icon" style="width:20px;height:20px;">✕</button>`;
  el.querySelector('button').onclick = () => el.remove();
  toastsEl.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function openModal({ title, bodyHtml, confirmLabel = 'OK', onConfirm = null }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'ao-modal-backdrop';
  backdrop.innerHTML = `
    <div class="ao-modal" role="dialog" aria-modal="true">
      <div class="ao-modal-header">
        <span>${title}</span>
        <button class="ao-btn-icon" data-close>✕</button>
      </div>
      <div class="ao-modal-body">${bodyHtml}</div>
      <div class="ao-modal-footer">
        <button class="ao-btn" data-close>Cancel</button>
        ${onConfirm ? `<button class="ao-btn ao-btn-primary" data-ok>${confirmLabel}</button>` : ''}
      </div>
    </div>
  `;
  const close = () => backdrop.remove();
  backdrop.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
  const okBtn = backdrop.querySelector('[data-ok]');
  if (okBtn && onConfirm) {
    okBtn.addEventListener('click', async () => {
      await onConfirm(backdrop);
      close();
    });
  }
  document.body.appendChild(backdrop);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  btnTheme.innerHTML = theme === 'dark' ? ICONS.sun : ICONS.moon;
}

function moduleAccent(mod) {
  return { word: 'var(--ao-accent-word)', grid: 'var(--ao-accent-grid)', deck: 'var(--ao-accent-deck)', pdf: 'var(--ao-accent-pdf)' }[mod] || 'var(--ao-accent-brand)';
}

function moduleSoftBg(mod) {
  return { word: 'var(--ao-accent-word-soft)', grid: 'var(--ao-accent-grid-soft)', deck: 'var(--ao-accent-deck-soft)', pdf: 'var(--ao-accent-pdf-soft)' }[mod] || 'var(--ao-accent-brand-soft)';
}

function moduleIcon(mod) {
  return ICONS[mod] || ICONS.word;
}

function moduleName(mod) {
  return { word: 'WordCraft', grid: 'GridCraft', deck: 'DeckCraft', pdf: 'PDFCraft' }[mod] || 'Document';
}

function defaultExt(mod) {
  return { word: '.docx', grid: '.xlsx', deck: '.pptx', pdf: '.pdf' }[mod] || '.docx';
}

function updateSaveIndicator(tab) {
  if (!tab) {
    statusSave.innerHTML = `<span class="ao-dot saved"></span><span>Local-first · Ready</span>`;
    statusDetail.textContent = 'Full Rust Craft Engines Ready · Offline capable · Zero ads';
    btnSave.style.display = 'none';
    btnSaveAs.style.display = 'none';
    btnVersions.style.display = 'none';
    return;
  }
  if (tab.isCraftWasm) {
    btnSave.style.display = 'none';
    btnSaveAs.style.display = 'none';
    btnVersions.style.display = 'none';
    statusSave.innerHTML = `<span class="ao-dot saved"></span><span>Full ${moduleName(tab.moduleType)} Engine</span>`;
    statusDetail.textContent = tab.statusText || 'Use File menu inside the application to Open / Save / Export';
    return;
  }
  btnSave.style.display = 'inline-flex';
  btnSaveAs.style.display = 'inline-flex';
  btnVersions.style.display = tab.filePath ? 'inline-flex' : 'none';
  if (tab.dirty) {
    statusSave.innerHTML = `<span class="ao-dot dirty"></span><span>Unsaved changes</span>`;
  } else {
    statusSave.innerHTML = `<span class="ao-dot saved"></span><span>Saved${tab.filePath ? ` · ${tab.filePath.split(/[\\/]/).pop()}` : ''}</span>`;
  }
  if (tab.statusText) statusDetail.textContent = tab.statusText;
}

function renderTabs() {
  btnHome.classList.toggle('active', appState.activeTabId === null);
  tabsEl.innerHTML = appState.tabs.map(t => `
    <div class="ao-tab ${t.id === appState.activeTabId ? 'active' : ''}" data-tab-id="${t.id}" role="tab">
      <span style="color:${moduleAccent(t.moduleType)};display:inline-flex;">${moduleIcon(t.moduleType)}</span>
      <span class="ao-tab-title">${t.title.replace(/</g, '&lt;')}</span>
      ${t.dirty ? '<span class="ao-tab-dirty" title="Unsaved changes"></span>' : ''}
      <button class="ao-tab-close" data-close-tab="${t.id}" title="Close tab">${ICONS.close}</button>
    </div>
  `).join('');
}

async function loadEditorModule(moduleType) {
  // True lazy-loading: editor code is only fetched & parsed when the user opens that document type.
  if (moduleType === 'word') return (await import('/packages/editor-word/index.js')).mountWordEditor;
  if (moduleType === 'grid') return (await import('/packages/editor-grid/index.js')).mountGridEditor;
  if (moduleType === 'deck') return (await import('/packages/editor-deck/index.js')).mountDeckEditor;
  if (moduleType === 'pdf') return (await import('/packages/editor-pdf/index.js')).mountPdfEditor;
  throw new Error(`Unknown editor module: ${moduleType}`);
}

async function openTab({ moduleType, title, doc, filePath = null, sha256 = null, dirty = false, preferCraftEngine = true }) {
  // If native Rust Craft binary is installed locally on Windows/Linux and user opens a file or new app, launch it directly!
  const nativeAvail = appState.boot?.engines?.[moduleType]?.nativeDesktopAvailable;
  if (preferCraftEngine && nativeAvail) {
    try {
      await api.post('/api/craft/launch', { moduleType, filePath });
      notify(`Launched native Rust ${moduleName(moduleType)} engine.`, 'success');
      return null;
    } catch (err) {
      notify(`Native launch failed (${err.message}); falling back to embedded engine.`, 'warning');
    }
  }

  const id = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const mountEl = document.createElement('div');
  mountEl.style.cssText = 'flex:1;display:none;min-height:0;min-width:0;width:100%;height:100%;';

  const craftWebReady = Boolean(appState.boot?.craftWebAvailable?.[moduleType]);
  // On desktop when neither native binary nor WASM bundle is downloaded yet, open the In-App Downloader & start downloading!
  if (preferCraftEngine && !nativeAvail && !craftWebReady) {
    appState.homeSection = 'updates';
    activateTab(null);
    startEngineDownload([moduleType]);
    notify(`Downloading ${moduleName(moduleType)} engine — it will launch once ready.`, 'info');
    return null;
  }

  const tab = {
    id, moduleType,
    title: title || `${moduleName(moduleType)}`,
    filePath, sha256, dirty, doc, mountEl,
    instance: null,
    isCraftWasm: preferCraftEngine && craftWebReady && !filePath,
    statusText: ''
  };
  appState.tabs.push(tab);
  mainEl.appendChild(mountEl);

  if (tab.isCraftWasm) {
    // Mount the REAL full compiled Rust Craft WebAssembly application (egui + WebGPU/WebGL2) inside an isolated tab!
    const iframe = document.createElement('iframe');
    iframe.src = `/craft-apps/${moduleType}/index.html`;
    iframe.title = moduleName(moduleType);
    iframe.style.cssText = 'border:none;width:100%;height:100%;display:block;background:#e6e9ef;';
    iframe.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen');
    mountEl.appendChild(iframe);
    tab.statusText = `${moduleName(moduleType)} — Full Native Rust/WASM Engine Active`;
    tab.instance = {
      getDocument: () => null,
      destroy: () => { iframe.src = 'about:blank'; }
    };
    activateTab(id);
    return tab;
  }

  try {
    const mountFn = await loadEditorModule(moduleType);
    tab.instance = mountFn(mountEl, {
      doc,
      api,
      notify,
      openModal,
      onDirty: () => {
        tab.editVersion = (tab.editVersion || 0) + 1;
        tab.dirty = true;
        renderTabs();
        if (appState.activeTabId === tab.id) updateSaveIndicator(tab);
      },
      onStatus: (text) => {
        tab.statusText = text;
        if (appState.activeTabId === tab.id) statusDetail.textContent = text;
      }
    });
  } catch (err) {
    mountEl.innerHTML = `<div class="ao-empty" style="margin:40px;"><div class="ao-empty-title">Editor failed to load safely</div><p>${err.message}</p></div>`;
    notify(`Could not load ${moduleName(moduleType)}: ${err.message}`, 'error');
  }

  activateTab(id);
  return tab;
}

function activateTab(tabId) {
  appState.activeTabId = tabId;
  const homeNode = mainEl.querySelector('[data-ao-home]');
  if (homeNode) homeNode.style.display = tabId === null ? 'flex' : 'none';
  for (const t of appState.tabs) {
    t.mountEl.style.display = t.id === tabId ? 'flex' : 'none';
  }
  renderTabs();
  const active = appState.tabs.find(t => t.id === tabId) || null;
  updateSaveIndicator(active);
  if (tabId === null) renderHome();
}

async function closeTab(tabId) {
  const idx = appState.tabs.findIndex(t => t.id === tabId);
  if (idx < 0) return;
  const tab = appState.tabs[idx];
  const doClose = async () => {
    try { tab.instance?.destroy?.(); } catch { /* ignore */ }
    tab.mountEl.remove();
    appState.tabs.splice(idx, 1);
    await api.post('/api/recovery/clear', { docId: tab.id }).catch(() => {});
    const nextTab = appState.tabs[Math.max(0, idx - 1)];
    activateTab(nextTab ? nextTab.id : null);
  };

  if (tab.dirty) {
    openModal({
      title: 'Unsaved Changes',
      bodyHtml: `<p><strong>${tab.title}</strong> has unsaved changes. Save before closing?</p>`,
      confirmLabel: 'Discard & Close',
      onConfirm: doClose
    });
  } else {
    await doClose();
  }
}

async function saveActiveTab(forceSaveAs = false) {
  const tab = appState.tabs.find(t => t.id === appState.activeTabId);
  if (!tab || !tab.instance) return;
  if (tab.isCraftWasm || tab.saving) return;
  if (/\.(md|rtf|deckcraft)$/i.test(tab.filePath || '')) forceSaveAs = true;

  let targetPath = forceSaveAs ? null : tab.filePath;
  if (!targetPath) {
    if (window.artofficeNative?.saveFileDialog) {
      targetPath = await window.artofficeNative.saveFileDialog({
        defaultName: tab.title.replace(/\.[^.]+$/, '') + defaultExt(tab.moduleType),
        extension: defaultExt(tab.moduleType)
      });
      if (!targetPath) return;
    } else {
      const suggested = `${appState.boot.defaultDocumentsDir}/${tab.title.replace(/\.[^.]+$/, '')}${defaultExt(tab.moduleType)}`;
      return openModal({
        title: 'Save Document Locally',
        bodyHtml: `
          <div class="ao-field">
            <label>Local File Path</label>
            <input class="ao-input ao-input-lg" id="ao-save-path" value="${suggested.replace(/"/g, '&quot;')}">
          </div>
          <div style="font-size:12px;color:var(--ao-text-muted);">Files are written atomically to disk with local version history enabled.</div>`,
        confirmLabel: 'Save File',
        onConfirm: async (m) => {
          const p = m.querySelector('#ao-save-path').value.trim();
          if (!p) return;
          await performSave(tab, p);
        }
      });
    }
  }
  await performSave(tab, targetPath);
}

async function performSave(tab, targetPath) {
  if (tab.saving) return;
  const version = tab.editVersion;
  tab.saving = true;
  try {
    const res = await api.post('/api/file/save', {
      filePath: targetPath,
      moduleType: tab.moduleType,
      doc: tab.instance.getDocument(),
      expectedSha256: targetPath === tab.filePath ? tab.sha256 : null
    });
    if (res.conflict) {
      notify(res.message, 'warning');
      return;
    }
    if (!res.saved) throw new Error(res.error || 'Write failed');
    const name = targetPath.split(/[\\/]/).pop();
    if (tab.moduleType !== 'pdf' && /\.pdf$/i.test(name)) {
      notify(`Exported "${name}".`, 'success');
      return;
    }
    tab.filePath = targetPath;
    tab.title = name;
    tab.dirty = tab.editVersion !== version;
    tab.sha256 = res.sha256;
    if (!tab.dirty) await api.post('/api/recovery/clear', { docId: tab.id }).catch(() => {});
    renderTabs();
    if (appState.activeTabId === tab.id) updateSaveIndicator(tab);
    notify(`Saved "${name}".`, 'success');
    appState.boot = await api.get('/api/bootstrap').catch(() => appState.boot);
  } catch (err) {
    notify(`Save failed: ${err.message}`, 'error');
  } finally {
    tab.saving = false;
  }
}

async function createFromTemplate(templateId) {
  const tpl = appState.boot.templates.find(t => t.id === templateId);
  if (!tpl) return;
  // Always launch the REAL Rust Craft engine (native desktop binary or compiled Rust WASM)
  await openTab({
    moduleType: tpl.moduleType,
    title: moduleName(tpl.moduleType),
    doc: structuredClone(tpl.payload),
    dirty: false,
    preferCraftEngine: true
  });
}

async function createNewPdf(includeSampleForm = false) {
  try {
    const res = await api.post('/api/pdf/new', {
      title: includeSampleForm ? 'Interactive Form.pdf' : 'New Document.pdf',
      includeSampleForm,
      text: includeSampleForm ? 'Complete the fields below and click Apply Form Values.' : 'Created locally with ArtOffice PDFCraft.'
    });
    await openTab({
      moduleType: 'pdf',
      title: includeSampleForm ? 'Interactive Form.pdf' : 'New Document.pdf',
      doc: res,
      dirty: false
    });
  } catch (err) {
    notify(err.message, 'error');
  }
}

async function openLocalPath(filePath) {
  try {
    // If a native Rust Craft engine is installed locally for this file type, open directly in the native Rust app!
    const ext = (filePath.match(/\.[^.\\/]+$/) || [''])[0].toLowerCase();
    const modByExt = {
      '.docx': 'word', '.odt': 'word', '.rtf': 'word', '.txt': 'word', '.md': 'word', '.html': 'word',
      '.xlsx': 'grid', '.xls': 'grid', '.xlsb': 'grid', '.csv': 'grid', '.tsv': 'grid', '.ods': 'grid',
      '.pptx': 'deck', '.ppt': 'deck', '.deckcraft': 'deck',
      '.pdf': 'pdf'
    }[ext];
    if (modByExt && appState.boot?.engines?.[modByExt]?.nativeDesktopAvailable) {
      await api.post('/api/craft/launch', { moduleType: modByExt, filePath });
      notify(`Opened "${filePath.split(/[\\/]/).pop()}" in native Rust ${moduleName(modByExt)}.`, 'success');
      return;
    }

    const opened = await api.post('/api/file/open-path', { filePath });
    appState.boot = await api.get('/api/bootstrap');
    await openTab({ ...opened, preferCraftEngine: false });
  } catch (err) {
    const msg = String(err?.message || '');
    if (/Failed to fetch/i.test(msg)) {
      notify('Local ArtOffice service restarted — reloading window to reconnect...', 'warning');
      setTimeout(() => window.location.reload(), 900);
    } else {
      notify(`Could not open file: ${msg}`, 'error');
    }
  }
}

async function openUploadedFile(file) {
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const b64 = String(reader.result).split(',')[1];
      const opened = await api.post('/api/file/open-upload', { fileName: file.name, base64: b64 });
      await openTab(opened);
    } catch (err) {
      notify(err.message, 'error');
    }
  };
  reader.readAsDataURL(file);
}

// === Home Screen Renderer ===
function renderHome() {
  let homeEl = mainEl.querySelector('[data-ao-home]');
  if (!homeEl) {
    homeEl = document.createElement('div');
    homeEl.dataset.aoHome = 'true';
    homeEl.style.cssText = 'display:flex;flex:1;min-height:0;width:100%;';
    mainEl.prepend(homeEl);
  }
  homeEl.style.display = appState.activeTabId === null ? 'flex' : 'none';
  if (appState.activeTabId !== null) return;

  const { recent = [], templates = [], recoverySnapshots = [], backups = [], settings, engines, engineManager = { engines: {} }, craftWebAvailable = {} } = appState.boot;
  const pinnedCount = recent.filter(r => r.pinned).length;
  const engList = Object.values(engineManager.engines || {});
  const missingNativeCount = engList.filter(e => !engines?.[e.id]?.nativeDesktopAvailable && !craftWebAvailable?.[e.id]).length;
  const updatesAvailCount = engList.filter(e => e.updateAvailable).length;
  const activeDownloads = engList.filter(e => ['downloading', 'verifying', 'extracting'].includes(e.task?.phase));
  const nav = (id, icon, label, badge = '') => `
    <button class="ao-nav-item ${appState.homeSection === id ? 'active' : ''}" data-nav="${id}">
      ${icon}<span>${label}</span>${badge ? `<span class="ao-nav-badge">${badge}</span>` : ''}
    </button>
  `;

  let bodyContent = '';
  const engineSetupBanner = (missingNativeCount > 0 || activeDownloads.length > 0 || updatesAvailCount > 0) ? `
    <div class="ao-card" style="margin-bottom:16px;border-left:4px solid var(--ao-accent-brand);display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;">
      <div>
        <strong style="font-size:14px;">${activeDownloads.length > 0 ? `Downloading & Installing Office Engines (${activeDownloads.length} active)...` : (updatesAvailCount > 0 ? `${updatesAvailCount} App Update(s) Ready` : 'Download Full Native Rust Office Apps')}</strong>
        <div style="font-size:12.5px;color:var(--ao-text-secondary);margin-top:2px;">
          ${activeDownloads.length > 0 ? activeDownloads.map(a => `${a.name}: ${a.task.percent}% (${Math.round((a.task.speedBps || 0) / 104857.6) / 10} MB/s)`).join(' · ') : 'Install or update WordCraft, GridCraft, DeckCraft & PDFCraft directly inside ArtOffice with SHA-256 verification and automatic in-place upgrades.'}
        </div>
      </div>
      <div class="ao-row">
        <button class="ao-btn ao-btn-primary" data-dl-all>⬇ ${updatesAvailCount > 0 ? 'Update All Now' : 'Download & Install All'}</button>
        <button class="ao-btn" data-nav="updates">Open App Manager</button>
      </div>
    </div>
  ` : '';
  const recoveryBanner = engineSetupBanner + (recoverySnapshots.length > 0 ? `
    <div class="ao-banner">
      <div><strong>Crash Recovery Available:</strong> ${recoverySnapshots.length} unsaved document snapshot(s) were preserved safely.</div>
      <div class="ao-row">
        <button class="ao-btn ao-btn-primary" data-recover-id="${recoverySnapshots[0].docId}">Restore "${recoverySnapshots[0].title}"</button>
        <button class="ao-btn" data-discard-rec="${recoverySnapshots[0].docId}">Discard</button>
      </div>
    </div>
  ` : '');

  if (['home', 'recent', 'pinned', 'word', 'grid', 'deck', 'pdf'].includes(appState.homeSection)) {
    const filterMod = ['word', 'grid', 'deck', 'pdf'].includes(appState.homeSection) ? appState.homeSection : appState.homeFilter;
    const q = appState.homeSearch.trim().toLowerCase();
    let list = [...recent];
    if (appState.homeSection === 'pinned') list = list.filter(r => r.pinned);
    if (filterMod !== 'all') list = list.filter(r => r.moduleType === filterMod);
    if (q) list = list.filter(r => r.title.toLowerCase().includes(q) || r.filePath.toLowerCase().includes(q));

    const frequent = [...recent].sort((a, b) => (b.openCount || 1) - (a.openCount || 1)).slice(0, 3);

    bodyContent = `
      ${recoveryBanner}
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;gap:12px;">
        <div>
          <h1 style="margin:0;font-size:20px;font-weight:700;">${appState.homeSection === 'home' ? 'Welcome to ArtOffice' : (appState.homeSection === 'pinned' ? 'Pinned Documents' : (appState.homeSection === 'recent' ? 'Recent Documents' : moduleName(appState.homeSection)))}</h1>
          <div style="font-size:12.5px;color:var(--ao-text-muted);">Create or open documents locally. Everything works offline with zero ads or accounts.</div>
        </div>
        <div class="ao-row">
          <input class="ao-input ao-input-lg" id="home-search" placeholder="Search recent documents..." value="${appState.homeSearch.replace(/"/g, '&quot;')}" style="width:240px;">
        </div>
      </div>

      <div class="ao-quick-grid">
        <button class="ao-quick-card" data-quick="craft-word">
          <div class="ao-quick-icon" style="background:var(--ao-accent-word-soft);color:var(--ao-accent-word);">${ICONS.word}</div>
          <div><div class="ao-quick-title">WordCraft</div><div class="ao-quick-sub">Full Rust Word Processor · 683 commands · DOCX/ODT/PDF</div></div>
        </button>
        <button class="ao-quick-card" data-quick="craft-grid">
          <div class="ao-quick-icon" style="background:var(--ao-accent-grid-soft);color:var(--ao-accent-grid);">${ICONS.grid}</div>
          <div><div class="ao-quick-title">GridCraft</div><div class="ao-quick-sub">Full Rust Spreadsheets · 507 functions · Pivots · Solver</div></div>
        </button>
        <button class="ao-quick-card" data-quick="craft-deck">
          <div class="ao-quick-icon" style="background:var(--ao-accent-deck-soft);color:var(--ao-accent-deck);">${ICONS.deck}</div>
          <div><div class="ao-quick-title">DeckCraft</div><div class="ao-quick-sub">Full Rust Presentations · 180 shapes · 48 transitions</div></div>
        </button>
        <button class="ao-quick-card" data-quick="craft-pdf">
          <div class="ao-quick-icon" style="background:var(--ao-accent-pdf-soft);color:var(--ao-accent-pdf);">${ICONS.pdf}</div>
          <div><div class="ao-quick-title">PDFCraft</div><div class="ao-quick-sub">Full Rust PDF Suite · OCR · Redact · Forms · Sign</div></div>
        </button>
        <button class="ao-quick-card" data-quick="open-file">
          <div class="ao-quick-icon" style="background:var(--ao-bg-subtle);color:var(--ao-text-primary);">${ICONS.folder}</div>
          <div><div class="ao-quick-title">Open Local File</div><div class="ao-quick-sub">DOCX, XLSX, PPTX, PDF, CSV</div></div>
        </button>
      </div>

      ${appState.homeSection === 'home' && frequent.length > 0 ? `
        <div style="margin-bottom:20px;">
          <div style="font-size:12px;font-weight:600;color:var(--ao-text-muted);text-transform:uppercase;margin-bottom:8px;">Frequently Used</div>
          <div class="ao-row" style="flex-wrap:wrap;">
            ${frequent.map(f => `<button class="ao-btn" data-open-path="${f.filePath.replace(/"/g, '&quot;')}"><span style="color:${moduleAccent(f.moduleType)};display:inline-flex;">${moduleIcon(f.moduleType)}</span>${f.title} <span style="color:var(--ao-text-muted);">(${f.openCount}×)</span></button>`).join('')}
          </div>
        </div>
      ` : ''}

      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
        <strong style="font-size:14px;">Documents</strong>
        ${!['word', 'grid', 'deck', 'pdf'].includes(appState.homeSection) ? `
          <div class="ao-pills">
            ${['all', 'word', 'grid', 'deck', 'pdf'].map(f => `<button class="ao-pill ${appState.homeFilter === f ? 'active' : ''}" data-filter="${f}">${f === 'all' ? 'All Types' : moduleName(f)}</button>`).join('')}
          </div>
        ` : ''}
      </div>

      ${list.length === 0 ? `
        <div class="ao-empty">
          <div class="ao-empty-title">No matching documents yet</div>
          <p style="margin:0 0 14px;">Create a new document above, try a built-in template, or drag and drop any DOCX, XLSX, CSV, PPTX, or PDF file into this window.</p>
          <button class="ao-btn ao-btn-primary" data-nav="templates">Browse Built-in Templates</button>
        </div>
      ` : `
        <table class="ao-table">
          <thead><tr><th>Name</th><th>App</th><th>Location</th><th>Last Opened</th><th style="width:90px;">Pin</th></tr></thead>
          <tbody>
            ${list.map(r => `
              <tr data-open-path="${r.filePath.replace(/"/g, '&quot;')}">
                <td><div class="ao-row" style="gap:8px;"><span style="color:${moduleAccent(r.moduleType)};display:inline-flex;">${moduleIcon(r.moduleType)}</span><strong>${r.title.replace(/</g, '&lt;')}</strong></div></td>
                <td>${moduleName(r.moduleType)}</td>
                <td style="color:var(--ao-text-muted);font-size:12px;">${r.filePath.replace(/</g, '&lt;')}</td>
                <td style="color:var(--ao-text-muted);font-size:12px;">${new Date(r.lastOpenedAt).toLocaleString()}</td>
                <td><button class="ao-btn ${r.pinned ? 'ao-btn-primary' : ''}" data-pin-path="${r.filePath.replace(/"/g, '&quot;')}" style="height:24px;font-size:11.5px;">${r.pinned ? 'Pinned' : 'Pin'}</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `}
    `;
  } else if (appState.homeSection === 'templates') {
    bodyContent = `
      <h1 style="margin:0 0 6px;font-size:20px;">Offline Templates</h1>
      <p style="margin:0 0 18px;color:var(--ao-text-muted);">Bundled locally — no internet connection or account required.</p>
      <div class="ao-quick-grid" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr));">
        ${templates.map(t => `
          <button class="ao-quick-card" data-quick="${t.id}" style="flex-direction:column;align-items:flex-start;gap:8px;">
            <div class="ao-row"><div class="ao-quick-icon" style="background:${moduleSoftBg(t.moduleType)};color:${moduleAccent(t.moduleType)};">${moduleIcon(t.moduleType)}</div><div><div class="ao-quick-title">${t.name}</div><div class="ao-quick-sub">${moduleName(t.moduleType)} · ${t.category}</div></div></div>
            <div style="font-size:12px;color:var(--ao-text-secondary);">${t.description}</div>
          </button>
        `).join('')}
        <button class="ao-quick-card" data-quick="pdf-form" style="flex-direction:column;align-items:flex-start;gap:8px;">
          <div class="ao-row"><div class="ao-quick-icon" style="background:var(--ao-accent-pdf-soft);color:var(--ao-accent-pdf);">${ICONS.pdf}</div><div><div class="ao-quick-title">Fillable PDF Form</div><div class="ao-quick-sub">PDFCraft · Interactive AcroForm</div></div></div>
          <div style="font-size:12px;color:var(--ao-text-secondary);">Sample PDF with interactive text fields and approval checkbox.</div>
        </button>
      </div>
    `;
  } else if (appState.homeSection === 'updates') {
    bodyContent = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;gap:12px;flex-wrap:wrap;">
        <div>
          <h1 style="margin:0;font-size:20px;">App Manager &amp; In-App Auto-Updater</h1>
          <div style="font-size:12.5px;color:var(--ao-text-muted);">Download, verify (SHA-256), and upgrade the real native Rust engines right inside ArtOffice — no uninstall or reinstall needed.</div>
        </div>
        <div class="ao-row">
          <button class="ao-btn" id="btn-check-updates">Check for Updates</button>
          <button class="ao-btn ao-btn-primary" data-dl-all>⬇ Download / Update All</button>
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${engList.map(e => {
          const t = e.task || {};
          const busy = ['downloading', 'verifying', 'extracting'].includes(t.phase);
          const isNativeReady = Boolean(engines?.[e.id]?.nativeDesktopAvailable || e.installed);
          const pct = busy ? (t.percent || 0) : (isNativeReady ? 100 : 0);
          const speedMB = t.speedBps ? (t.speedBps / 1048576).toFixed(1) + ' MB/s' : '';
          return `
            <div class="ao-card" style="display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
                <div class="ao-row" style="gap:12px;">
                  <div class="ao-quick-icon" style="background:${moduleSoftBg(e.id)};color:${moduleAccent(e.id)};">${moduleIcon(e.id)}</div>
                  <div>
                    <strong style="font-size:14.5px;">${e.name}</strong>
                    <span style="font-size:12px;color:var(--ao-text-muted);margin-left:6px;">Latest: v${e.latestVersion} · ~${e.sizeMB} MB</span>
                    <div style="font-size:12.5px;color:var(--ao-text-secondary);">${e.description}</div>
                  </div>
                </div>
                <div class="ao-row">
                  ${isNativeReady && !busy ? `<button class="ao-btn" data-quick="craft-${e.id}">Open ${e.name}</button>` : ''}
                  ${busy
                    ? `<span style="font-size:12px;font-weight:600;color:var(--ao-accent-brand);">${pct}% ${speedMB}</span>`
                    : `<button class="ao-btn ${!isNativeReady || e.updateAvailable ? 'ao-btn-primary' : ''}" data-dl-one="${e.id}">${t.phase === 'error' ? 'Retry Download' : (e.updateAvailable ? `Upgrade to v${e.latestVersion}` : (isNativeReady ? 'Reinstall / Repair' : `Download & Install`))}</button>`
                  }
                </div>
              </div>
              ${busy || t.phase === 'error' ? `
                <div style="height:8px;background:var(--ao-bg-subtle);border-radius:6px;overflow:hidden;">
                  <div style="height:100%;width:${pct}%;background:${t.phase === 'error' ? 'var(--ao-status-danger)' : moduleAccent(e.id)};transition:width 200ms ease;"></div>
                </div>
                <div style="font-size:12px;color:${t.phase === 'error' ? 'var(--ao-status-danger)' : 'var(--ao-text-muted)'};display:flex;justify-content:space-between;">
                  <span>${t.message || ''}</span>
                  <span>${t.etaSec ? `ETA ~${t.etaSec}s` : ''}</span>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
  } else if (appState.homeSection === 'backup') {
    bodyContent = `
      <h1 style="margin:0 0 6px;font-size:20px;">Backup &amp; Recovery</h1>
      <p style="margin:0 0 18px;color:var(--ao-text-muted);">Documents stay on your device. Local backups and crash recovery run automatically; optional encrypted cloud backup is disabled by default.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
        <div class="ao-card">
          <h3 style="margin:0 0 8px;">Local Backup Snapshot</h3>
          <p style="font-size:12.5px;color:var(--ao-text-secondary);">Create a verified local backup of your recent documents with optional AES-256-GCM encryption.</p>
          <div class="ao-field" style="margin-bottom:10px;"><label>Optional Encryption Passphrase (min 8 chars, leave blank for plain local backup)</label><input type="password" class="ao-input" id="bk-pass" placeholder="Optional passphrase"></div>
          <button class="ao-btn ao-btn-primary" id="btn-create-backup">Create Local Backup Now</button>
          <div style="margin-top:14px;font-size:12px;color:var(--ao-text-muted);">
            <strong>Saved Local Backups (${backups.length}):</strong>
            ${backups.slice(0, 5).map(b => `<div style="margin-top:4px;">• ${b.backupId} — ${b.fileCount} file(s) · ${b.encrypted ? 'Encrypted' : 'Plain'} · ${new Date(b.createdAt).toLocaleString()}</div>`).join('') || '<div>None created yet.</div>'}
          </div>
        </div>
        <div class="ao-card">
          <h3 style="margin:0 0 8px;">Optional Cloud Backup (Opt-In Only)</h3>
          <p style="font-size:12.5px;color:var(--ao-text-secondary);">Status: <strong>${settings.cloudBackup.enabled ? 'Enabled (User Opt-In)' : 'Disabled (Local-Only Mode)'}</strong>. Client-side AES-256-GCM encryption is enforced prior to any upload. Never uploads silently.</p>
          <label class="ao-row" style="margin-bottom:10px;font-size:13px;"><input type="checkbox" id="cb-enable" ${settings.cloudBackup.enabled ? 'checked' : ''}> Explicitly enable optional encrypted cloud backup</label>
          <div class="ao-field" style="margin-bottom:10px;"><label>Self-Hosted Provider Endpoint (WebDAV / Nextcloud / S3-Compatible)</label><input class="ao-input" id="cb-endpoint" value="${settings.cloudBackup.endpoint || ''}" placeholder="https://cloud.yourdomain.org/remote.php/dav"></div>
          <button class="ao-btn" id="btn-save-cloud">Save Backup Policy</button>
        </div>
      </div>
    `;
  } else if (appState.homeSection === 'settings') {
    bodyContent = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
        <div>
          <h1 style="margin:0;font-size:20px;">Settings, Updates &amp; Privacy</h1>
          <div style="font-size:12.5px;color:var(--ao-text-muted);">Configure appearance, document safety, automatic suite updates, and legal policies.</div>
        </div>
        <button class="ao-btn" id="btn-reset-settings">Reset to Defaults</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
        <div class="ao-card" style="display:flex;flex-direction:column;gap:12px;">
          <h3 style="margin:0;">General &amp; Document Safety</h3>
          <div class="ao-field"><label>Appearance Theme</label>
            <select class="ao-select" id="set-theme"><option value="light" ${settings.theme === 'light' ? 'selected' : ''}>Light</option><option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>Dark</option></select>
          </div>
          <label class="ao-row"><input type="checkbox" id="set-autosave" ${settings.autosaveEnabled ? 'checked' : ''}> Enable background autosave &amp; crash recovery</label>
          <div class="ao-field"><label>Autosave Interval (seconds)</label><input type="number" class="ao-input" id="set-interval" value="${settings.autosaveIntervalSec}" min="5" max="300"></div>
          <div class="ao-field"><label>Update Release Channel</label>
            <select class="ao-select" id="set-channel"><option value="stable" ${(settings.updateChannel || 'stable') === 'stable' ? 'selected' : ''}>Stable (Recommended)</option><option value="beta" ${settings.updateChannel === 'beta' ? 'selected' : ''}>Beta</option></select>
          </div>
          <label class="ao-row"><input type="checkbox" id="set-updates" ${settings.autoUpdateCheck ? 'checked' : ''}> Automatically check for signed suite updates</label>
          <button class="ao-btn ao-btn-primary" id="btn-save-settings">Save Settings</button>
        </div>

        <div class="ao-card" style="display:flex;flex-direction:column;gap:12px;">
          <h3 style="margin:0;">ArtOffice Suite Self-Updater</h3>
          <div style="font-size:12.5px;color:var(--ao-text-secondary);">
            Installed Version: <strong>v${appState.boot.product.version}</strong> · Channel: <strong>${settings.updateChannel || 'stable'}</strong><br>
            Updates are cryptographically verified (Ed25519 + SHA-256), applied in place with automatic rollback, and never delete your documents.
          </div>
          <div id="self-update-box" style="font-size:12.5px;padding:10px;border-radius:6px;background:var(--ao-bg-subtle);color:var(--ao-text-secondary);">Click "Check for Suite Updates" to check the release server.</div>
          <div class="ao-row">
            <button class="ao-btn ao-btn-primary" id="btn-check-suite-update">Check for Suite Updates</button>
            <button class="ao-btn" id="btn-apply-suite-update" style="display:none;">Install Update In Place</button>
          </div>
          <hr style="border:none;border-top:1px solid var(--ao-border-subtle);width:100%;margin:4px 0;">
          <h3 style="margin:0;">Privacy &amp; Legal Policies</h3>
          <div style="font-size:12.5px;color:var(--ao-text-secondary);">
            • <strong>Telemetry &amp; Ads:</strong> Permanently Disabled &nbsp;|&nbsp; <strong>Account:</strong> Not Required &nbsp;|&nbsp; <strong>Paid AI APIs:</strong> None
          </div>
          <div class="ao-row" style="flex-wrap:wrap;">
            <button class="ao-btn" data-legal="terms">Terms &amp; Conditions</button>
            <button class="ao-btn" data-legal="privacy">Privacy Policy</button>
            <button class="ao-btn" data-legal="licenses">Open-Source Licenses</button>
          </div>
        </div>
      </div>
    `;
  } else if (appState.homeSection === 'help') {
    bodyContent = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
        <div>
          <h1 style="margin:0;font-size:20px;">Help, Support &amp; System Diagnostics</h1>
          <div style="font-size:12.5px;color:var(--ao-text-muted);">Guides, live health checks, log diagnostics, and legal terms for ArtOffice v${appState.boot.product.version}.</div>
        </div>
        <div class="ao-row">
          <button class="ao-btn" id="btn-test-conn">Test Local Service</button>
          <button class="ao-btn ao-btn-primary" id="btn-view-logs">View Diagnostic Log</button>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px;">
        <div class="ao-card" style="display:flex;flex-direction:column;gap:8px;">
          <h3 style="margin:0;">Quick Start Guide</h3>
          <div style="font-size:12.5px;color:var(--ao-text-secondary);line-height:1.6;">
            <strong>1. Install Full Native Apps:</strong> Go to <strong>Apps &amp; Updates</strong> and click <em>Download &amp; Install All</em> to download the real GPU-accelerated Rust WordCraft, GridCraft, DeckCraft, and PDFCraft apps once.<br>
            <strong>2. Open or Create Files:</strong> Click any app on Home, press <code>Ctrl+O</code>, or drag &amp; drop any <code>.docx</code>, <code>.xlsx</code>, <code>.csv</code>, <code>.pptx</code>, or <code>.pdf</code> onto this window.<br>
            <strong>3. Stay Updated Automatically:</strong> Use <strong>Settings → Check for Suite Updates</strong> to upgrade in place without reinstalling.
          </div>
        </div>

        <div class="ao-card" style="display:flex;flex-direction:column;gap:8px;">
          <h3 style="margin:0;">System Health &amp; Legal</h3>
          <div id="help-diag-summary" style="font-size:12.5px;color:var(--ao-text-secondary);line-height:1.6;">
            • <strong>Suite Version:</strong> ArtOffice v${appState.boot.product.version}<br>
            • <strong>Local Backend:</strong> Connected (${window.location.origin})<br>
            • <strong>Engine Status:</strong> ${Object.values(engines || {}).map(e => `${e.name}: ${e.nativeDesktopAvailable ? 'Native Rust' : (craftWebAvailable?.[e.id] ? 'Rust WASM' : 'Ready to Download')}`).join(' · ')}
          </div>
          <div class="ao-row" style="flex-wrap:wrap;margin-top:4px;">
            <button class="ao-btn" data-legal="terms">Terms &amp; Conditions</button>
            <button class="ao-btn" data-legal="privacy">Privacy Policy</button>
            <button class="ao-btn" data-legal="licenses">Third-Party Licenses</button>
          </div>
        </div>
      </div>

      <div class="ao-card">
        <h3 style="margin:0 0 10px;">Keyboard Shortcuts</h3>
        <table class="ao-table">
          <thead><tr><th>Shortcut</th><th>Action</th></tr></thead>
          <tbody>
            <tr><td><code>Ctrl + O</code></td><td>Open local document (DOCX, XLSX, CSV, PPTX, PDF, TXT, MD)</td></tr>
            <tr><td><code>Ctrl + S</code></td><td>Atomic local save + record version history</td></tr>
            <tr><td><code>Ctrl + F</code></td><td>Find &amp; Replace / Search text</td></tr>
            <tr><td><code>Ctrl + Shift + T</code></td><td>Toggle Slide Thumbnail Pane (DeckCraft)</td></tr>
            <tr><td><code>Drag &amp; Drop</code></td><td>Drop any supported document onto the window to open immediately</td></tr>
          </tbody>
        </table>
      </div>
    `;
  }

  homeEl.innerHTML = `
    <aside class="ao-home-sidebar">
      ${nav('home', ICONS.home, 'Home')}
      ${nav('recent', ICONS.clock, 'Recent', recent.length ? String(recent.length) : '')}
      ${nav('pinned', ICONS.pin, 'Pinned', pinnedCount ? String(pinnedCount) : '')}
      ${nav('templates', ICONS.template, 'Templates')}
      <div class="ao-nav-section-label">Applications</div>
      ${nav('word', ICONS.word, 'WordCraft')}
      ${nav('grid', ICONS.grid, 'GridCraft')}
      ${nav('deck', ICONS.deck, 'DeckCraft')}
      ${nav('pdf', ICONS.pdf, 'PDFCraft')}
      <div class="ao-nav-section-label">System</div>
      ${nav('updates', ICONS.download, 'Apps & Updates', (activeDownloads.length || updatesAvailCount || missingNativeCount) ? String(activeDownloads.length || updatesAvailCount || missingNativeCount) : '')}
      ${nav('backup', ICONS.shield, 'Backup & Recovery', recoverySnapshots.length ? String(recoverySnapshots.length) : '')}
      ${nav('settings', ICONS.settings, 'Settings')}
      ${nav('help', ICONS.help, 'Help & Support')}
    </aside>
    <section class="ao-home-content">${bodyContent}</section>
  `;

  // Bind home screen events
  homeEl.querySelectorAll('[data-dl-all]').forEach(el => {
    el.addEventListener('click', () => startEngineDownload(['word', 'grid', 'deck', 'pdf']));
  });
  homeEl.querySelectorAll('[data-dl-one]').forEach(el => {
    el.addEventListener('click', () => startEngineDownload([el.dataset.dlOne]));
  });
  const btnCheckUpd = homeEl.querySelector('#btn-check-updates');
  if (btnCheckUpd) {
    btnCheckUpd.addEventListener('click', async () => {
      notify('Checking official releases for updates...', 'info');
      try {
        appState.boot.engineManager = await api.post('/api/engines/check-updates', {});
        renderHome();
        notify('Update check complete.', 'success');
      } catch (err) {
        notify(err.message, 'error');
      }
    });
  }

  homeEl.querySelectorAll('[data-nav]').forEach(el => {
    el.addEventListener('click', () => {
      const target = el.dataset.nav;
      if (['word', 'grid', 'deck', 'pdf'].includes(target)) {
        openTab({ moduleType: target, title: moduleName(target), doc: {}, preferCraftEngine: true });
        return;
      }
      appState.homeSection = target;
      renderHome();
    });
  });
  homeEl.querySelectorAll('[data-filter]').forEach(el => {
    el.addEventListener('click', () => { appState.homeFilter = el.dataset.filter; renderHome(); });
  });
  const searchInp = homeEl.querySelector('#home-search');
  if (searchInp) {
    searchInp.addEventListener('input', (e) => { appState.homeSearch = e.target.value; renderHome(); });
  }
  homeEl.querySelectorAll('[data-quick]').forEach(el => {
    el.addEventListener('click', () => {
      const q = el.dataset.quick;
      if (q === 'open-file') triggerOpenFile();
      else if (q === 'craft-word') openTab({ moduleType: 'word', title: 'WordCraft', doc: {}, preferCraftEngine: true });
      else if (q === 'craft-grid') openTab({ moduleType: 'grid', title: 'GridCraft', doc: {}, preferCraftEngine: true });
      else if (q === 'craft-deck') openTab({ moduleType: 'deck', title: 'DeckCraft', doc: {}, preferCraftEngine: true });
      else if (q === 'craft-pdf') openTab({ moduleType: 'pdf', title: 'PDFCraft', doc: {}, preferCraftEngine: true });
      else if (q === 'pdf-new') createNewPdf(false);
      else if (q === 'pdf-form') createNewPdf(true);
      else createFromTemplate(q);
    });
  });
  homeEl.querySelectorAll('[data-open-path]').forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-pin-path]')) return;
      openLocalPath(el.dataset.openPath);
    });
  });
  homeEl.querySelectorAll('[data-pin-path]').forEach(el => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      await api.post('/api/recent/pin', { filePath: el.dataset.pinPath });
      appState.boot = await api.get('/api/bootstrap');
      renderHome();
    });
  });
  homeEl.querySelectorAll('[data-recover-id]').forEach(el => {
    el.addEventListener('click', async () => {
      const restored = await api.post('/api/recovery/restore', { docId: el.dataset.recoverId });
      await openTab({
        moduleType: restored.meta.moduleType,
        title: `${restored.meta.title} (Recovered)`,
        doc: JSON.parse(restored.content),
        dirty: true
      });
      await api.post('/api/recovery/clear', { docId: el.dataset.recoverId });
      appState.boot = await api.get('/api/bootstrap');
      notify('Recovered unsaved document snapshot.', 'success');
    });
  });
  homeEl.querySelectorAll('[data-discard-rec]').forEach(el => {
    el.addEventListener('click', async () => {
      await api.post('/api/recovery/clear', { docId: el.dataset.discardRec });
      appState.boot = await api.get('/api/bootstrap');
      renderHome();
    });
  });

  const btnSaveSet = homeEl.querySelector('#btn-save-settings');
  if (btnSaveSet) {
    btnSaveSet.addEventListener('click', async () => {
      const updated = await api.post('/api/settings', {
        theme: homeEl.querySelector('#set-theme').value,
        autosaveEnabled: homeEl.querySelector('#set-autosave').checked,
        autosaveIntervalSec: Number(homeEl.querySelector('#set-interval').value) || 15,
        updateChannel: homeEl.querySelector('#set-channel')?.value || 'stable',
        autoUpdateCheck: homeEl.querySelector('#set-updates').checked
      });
      appState.boot.settings = updated;
      applyTheme(updated.theme);
      notify('Settings saved locally.', 'success');
    });
  }

  const btnResetSet = homeEl.querySelector('#btn-reset-settings');
  if (btnResetSet) {
    btnResetSet.addEventListener('click', async () => {
      const updated = await api.post('/api/settings', {
        theme: 'light', autosaveEnabled: true, autosaveIntervalSec: 15, updateChannel: 'stable', autoUpdateCheck: true
      });
      appState.boot.settings = updated;
      applyTheme(updated.theme);
      renderHome();
      notify('Settings restored to defaults.', 'success');
    });
  }

  const btnCheckSuite = homeEl.querySelector('#btn-check-suite-update');
  const btnApplySuite = homeEl.querySelector('#btn-apply-suite-update');
  const suiteBox = homeEl.querySelector('#self-update-box');
  if (btnCheckSuite) {
    btnCheckSuite.addEventListener('click', async () => {
      suiteBox.textContent = 'Checking signed release manifest...';
      try {
        const res = await api.post('/api/self-update/check', {});
        if (res.updateAvailable) {
          suiteBox.innerHTML = `<strong>Update Available: v${res.availableVersion}</strong> (installed: v${res.currentVersion})<br>${res.releaseNotes || ''}`;
          btnApplySuite.style.display = 'inline-flex';
          notify(`ArtOffice v${res.availableVersion} is available!`, 'success');
        } else {
          suiteBox.innerHTML = `<strong>Up to date!</strong> You are running the latest version (v${res.currentVersion}).`;
          btnApplySuite.style.display = 'none';
          notify('ArtOffice is already up to date.', 'info');
        }
      } catch (err) {
        suiteBox.textContent = `Could not reach update server: ${err.message}`;
        notify(err.message, 'error');
      }
    });
  }
  if (btnApplySuite) {
    btnApplySuite.addEventListener('click', async () => {
      suiteBox.textContent = 'Downloading & verifying signed update packages...';
      btnApplySuite.disabled = true;
      try {
        const res = await api.post('/api/self-update/apply', {});
        if (res.updated) {
          suiteBox.innerHTML = `<strong>Updated cleanly to v${res.version}!</strong> Reloading ArtOffice...`;
          notify(`Updated ArtOffice to v${res.version}. Restart ArtOffice to activate all changes.`, 'success');
        } else if (res.rolledBack) {
          suiteBox.innerHTML = `Update health check failed — safely rolled back to v${res.restoredVersion}.`;
          notify('Update rolled back safely.', 'warning');
        } else {
          suiteBox.textContent = res.message || 'Already up to date.';
        }
      } catch (err) {
        suiteBox.textContent = `Update failed: ${err.message}`;
        notify(err.message, 'error');
      } finally {
        btnApplySuite.disabled = false;
      }
    });
  }

  // Legal Documents modal (Terms & Conditions, Privacy Policy, Open-Source Licenses)
  homeEl.querySelectorAll('[data-legal]').forEach(btn => {
    btn.addEventListener('click', async () => {
      try {
        const legal = await api.get('/api/legal');
        const kind = btn.dataset.legal;
        const titleMap = { terms: 'Terms & Conditions (EULA)', privacy: 'Privacy & Security Policy', licenses: 'Third-Party Open-Source Licenses' };
        openModal({
          title: titleMap[kind] || 'Legal Notice',
          bodyHtml: `<pre style="white-space:pre-wrap;font-family:inherit;font-size:12.5px;line-height:1.55;margin:0;color:var(--ao-text-primary);">${String(legal[kind] || '').replace(/</g, '&lt;')}</pre>`
        });
      } catch (err) {
        notify(err.message, 'error');
      }
    });
  });

  // Live Diagnostics & Log Viewer
  const btnTestConn = homeEl.querySelector('#btn-test-conn');
  if (btnTestConn) {
    btnTestConn.addEventListener('click', async () => {
      try {
        const d = await api.get('/api/diagnostics');
        notify(`Healthy! ArtOffice v${d.version} · Node ${d.nodeVersion} · RAM ${d.memoryMB} MB · Uptime ${d.uptimeSec}s`, 'success');
      } catch (err) {
        notify(`Connection check failed: ${err.message}`, 'error');
      }
    });
  }
  const btnViewLogs = homeEl.querySelector('#btn-view-logs');
  if (btnViewLogs) {
    btnViewLogs.addEventListener('click', async () => {
      try {
        const d = await api.get('/api/diagnostics');
        openModal({
          title: `ArtOffice Diagnostics — v${d.version}`,
          bodyHtml: `
            <div style="font-size:12.5px;color:var(--ao-text-secondary);">
              <strong>Platform:</strong> ${d.platform} · <strong>Node:</strong> ${d.nodeVersion} · <strong>RAM:</strong> ${d.memoryMB} MB<br>
              <strong>Data Directory:</strong> <code>${d.dataDir}</code><br>
              <strong>Engines Directory:</strong> <code>${d.enginesDir}</code>
            </div>
            <pre style="background:var(--ao-bg-subtle);padding:10px;border-radius:6px;font-size:11.5px;max-height:260px;overflow:auto;white-space:pre-wrap;">${String(d.logTail || '').replace(/</g, '&lt;')}</pre>
          `
        });
      } catch (err) {
        notify(err.message, 'error');
      }
    });
  }
  const btnCreateBk = homeEl.querySelector('#btn-create-backup');
  if (btnCreateBk) {
    btnCreateBk.addEventListener('click', async () => {
      try {
        const paths = appState.boot.recent.map(r => r.filePath);
        const pass = homeEl.querySelector('#bk-pass').value;
        const { manifest } = await api.post('/api/backup/create', { filePaths: paths, passphrase: pass || null });
        appState.boot = await api.get('/api/bootstrap');
        renderHome();
        notify(`Backup ${manifest.backupId} created (${manifest.fileCount} files).`, 'success');
      } catch (err) {
        notify(err.message, 'error');
      }
    });
  }
  const btnSaveCloud = homeEl.querySelector('#btn-save-cloud');
  if (btnSaveCloud) {
    btnSaveCloud.addEventListener('click', async () => {
      const updated = await api.post('/api/settings', {
        cloudBackup: {
          enabled: homeEl.querySelector('#cb-enable').checked,
          endpoint: homeEl.querySelector('#cb-endpoint').value.trim(),
          encryptBeforeUpload: true
        }
      });
      appState.boot.settings = updated;
      renderHome();
      notify('Cloud backup preferences saved.', 'success');
    });
  }
}

async function triggerOpenFile() {
  if (window.artofficeNative?.openFileDialog) {
    const filePath = await window.artofficeNative.openFileDialog();
    if (filePath) await openLocalPath(filePath);
  } else {
    hiddenOpenInput.click();
  }
}

// Top-bar event wiring
btnHome.addEventListener('click', () => activateTab(null));
btnOpen.addEventListener('click', triggerOpenFile);
btnSave.addEventListener('click', () => saveActiveTab(false));
btnSaveAs.addEventListener('click', () => saveActiveTab(true));
btnVersions.addEventListener('click', async () => {
  const tab = appState.tabs.find(t => t.id === appState.activeTabId);
  if (!tab?.filePath) return;
  const { versions } = await api.post('/api/file/versions', { filePath: tab.filePath });
  openModal({
    title: `Version History — ${tab.title}`,
    bodyHtml: versions.length === 0
      ? '<p>No saved versions recorded yet.</p>'
      : `<table class="ao-table"><thead><tr><th>Version</th><th>Size</th><th>Timestamp</th></tr></thead><tbody>${versions.map(v => `<tr><td><code>${v.versionId}</code></td><td>${v.bytes} B</td><td>${new Date(v.createdAt).toLocaleString()}</td></tr>`).join('')}</tbody></table>`
  });
});

btnTheme.addEventListener('click', async () => {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  if (appState.boot) {
    appState.boot.settings = await api.post('/api/settings', { theme: next });
  }
});

tabsEl.addEventListener('click', (e) => {
  const closeBtn = e.target.closest('[data-close-tab]');
  if (closeBtn) { closeTab(closeBtn.dataset.closeTab); return; }
  const tabNode = e.target.closest('[data-tab-id]');
  if (tabNode) activateTab(tabNode.dataset.tabId);
});

hiddenOpenInput.addEventListener('change', () => {
  const file = hiddenOpenInput.files?.[0];
  if (file) openUploadedFile(file);
  hiddenOpenInput.value = '';
});

// Drag-and-drop files onto the application window
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  e.preventDefault();
  const file = e.dataTransfer?.files?.[0];
  if (file) openUploadedFile(file);
});

// Unified keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    saveActiveTab(e.shiftKey);
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
    e.preventDefault();
    triggerOpenFile();
    return;
  }
  const active = appState.tabs.find(t => t.id === appState.activeTabId);
  if (active?.instance?.handleShortcut) active.instance.handleShortcut(e);
});

// Periodic Autosave & Crash Recovery Snapshot Timer
setInterval(async () => {
  if (!appState.boot?.settings?.autosaveEnabled) return;
  for (const tab of appState.tabs) {
    if (!tab.dirty || !tab.instance) continue;
    try {
      await api.post('/api/recovery/save', {
        docId: tab.id,
        moduleType: tab.moduleType,
        title: tab.title,
        originalPath: tab.filePath,
        format: 'json',
        content: tab.instance.getDocument()
      });
    } catch { /* retry on next tick */ }
  }
}, 15000);

let enginePollTimer = null;

async function startEngineDownload(ids) {
  try {
    const res = await api.post('/api/engines/install', { ids });
    appState.boot.engineManager = res.status;
    appState.homeSection = 'updates';
    renderHome();
    if (!enginePollTimer) {
      enginePollTimer = setInterval(async () => {
        try {
          const st = await api.get('/api/engines/status');
          appState.boot.engineManager = st;
          if (st.discovered) appState.boot.engines = st.discovered;
          const stillBusy = Object.values(st.engines || {}).some(e =>
            ['downloading', 'verifying', 'extracting'].includes(e.task?.phase)
          );
          if (appState.activeTabId === null) renderHome();
          if (!stillBusy) {
            clearInterval(enginePollTimer);
            enginePollTimer = null;
            notify('Engine installation / update finished!', 'success');
          }
        } catch { /* ignore transient poll hiccup */ }
      }, 600);
    }
  } catch (err) {
    notify(`Could not start download: ${err.message}`, 'error');
  }
}

// Boot application
(async function init() {
  appState.boot = await api.get('/api/bootstrap');
  document.getElementById('brand-name').textContent = appState.boot.product.productName;
  document.title = `${appState.boot.product.productName} — ${appState.boot.product.tagline}`;
  statusEngine.textContent = `${appState.boot.product.productName} v${appState.boot.product.version} · Local-First`;
  applyTheme(appState.boot.settings.theme || 'light');
  renderHome();

  if (appState.boot.initialFile) {
    await openLocalPath(appState.boot.initialFile);
  }
  if (!appState.boot.settings.termsAccepted) {
    try {
      const legal = await api.get('/api/legal');
      openModal({
        title: `Welcome to ${appState.boot.product.productName} v${appState.boot.product.version} — Terms & Privacy`,
        bodyHtml: `<pre style="white-space:pre-wrap;font-family:inherit;font-size:12.5px;line-height:1.55;max-height:300px;overflow:auto;margin:0;">${String(legal.terms || '').replace(/</g, '&lt;')}</pre>`,
        confirmLabel: 'Accept & Continue',
        onConfirm: async () => {
          appState.boot.settings = await api.post('/api/settings', { termsAccepted: true });
          notify('Welcome to ArtOffice!', 'success');
        }
      });
    } catch { /* ignore */ }
  }
  if (window.artofficeNative?.onOpenFileFromOS) {
    window.artofficeNative.onOpenFileFromOS(fp => openLocalPath(fp));
  }
})();
