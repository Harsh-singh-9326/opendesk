// OpenDesk Android / Tauri Local Bridge
// Activates ONLY inside Tauri/Android WebView (never on Windows 127.0.0.1:47290).
// Provides offline-first persistence (localStorage + IndexedDB), native file open/save,
// and local backup snapshots so the full OpenDesk Suite UI works natively on Android.
(function () {
  window.__OD_ANDROID__ = true;
  const LS_SETTINGS = 'od_android_settings_v1';
  const LS_RECENT   = 'od_android_recent_v1';
  const LS_BACKUPS  = 'od_android_backups_v1';
  const FILE_STORE  = 'od_android_files_v1';

  const DEFAULT_SETTINGS = {
    theme: 'light',
    lang: 'en',
    highContrast: false,
    reduceMotion: false,
    uiZoom: 100,
    startupMode: 'home',
    gpuMode: 'webgl',
    termsAccepted: false,
    firstSetupDone: true,
    confirmClose: false,
    ignoreUpdatePopup: true,
    skipUpdateVersion: '',
    offlineMode: false,
    backupRetention: 100,
    autoBackupOnSave: true,
    authorName: 'OpenDesk Mobile User'
  };

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  }
  function writeJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  }

  function getSettings() {
    return Object.assign({}, DEFAULT_SETTINGS, readJson(LS_SETTINGS, {}));
  }

  // IndexedDB byte store for local Android documents & backup snapshots
  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('OpenDeskMobileDB', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(FILE_STORE)) {
          req.result.createObjectStore(FILE_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbPut(key, uint8) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(FILE_STORE, 'readwrite');
      tx.objectStore(FILE_STORE).put(uint8, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  async function idbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(FILE_STORE, 'readonly');
      const r = tx.objectStore(FILE_STORE).get(key);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => reject(r.error);
    });
  }

  function detectAppKey(name) {
    const ext = String(name || '').toLowerCase().split('.').pop();
    if (['xlsx','xls','csv','tsv','ods'].includes(ext)) return 'grid';
    if (['pptx','ppt','potx','ppsx','odp'].includes(ext)) return 'deck';
    if (ext === 'pdf') return 'pdf';
    return 'word';
  }

  async function checkModuleBundled(key) {
    try {
      const r = await origFetch(`/modules/${key}/index.html`, { method: 'HEAD' });
      return r.ok;
    } catch { return false; }
  }

  async function buildStatus() {
    const st = getSettings();
    const rec = readJson(LS_RECENT, []);
    const bks = readJson(LS_BACKUPS, []);
    const mods = await Promise.all([
      ['word', 'Word', 42, 'Full Offline Word Processor — 683 commands, Ribbon UI, Track Changes, DOCX/ODT/RTF/PDF'],
      ['grid', 'Excel', 14, 'Full Offline Excel Spreadsheet — 507 functions, PivotTables, Charts, XLSX/XLS/CSV'],
      ['deck', 'Presentation', 14, 'Full Offline Presentation Studio — 180 shapes, 48 transitions, Presenter View, PPTX/PDF'],
      ['pdf',  'PDF', 47, 'Full Offline PDF Studio — High-DPI Viewer, Local OCR, Redaction, Forms, Sign, Merge/Split']
    ].map(async ([key, name, sizeMB, desc]) => {
      const bundled = await checkModuleBundled(key);
      return {
        key, name, version: '4.4.3', installedVersion: bundled ? '4.4.3' : '',
        outdated: false, desc, sizeMB, installed: bundled, bundled,
        phase: bundled ? 'installed' : 'idle', percent: bundled ? 100 : 0,
        downloadedMB: bundled ? sizeMB : 0, totalMB: sizeMB, speedMBs: 0,
        message: bundled ? 'Ready Offline (Full Rust Engine)' : 'Bundled in Android APK'
      };
    }));

    return {
      version: '4.4.3',
      engine: 'OpenDesk Android Shell (Tauri v2 + Full Offline Rust Engines)',
      nativeWindow: true,
      installDir: 'Android App Storage',
      ramGB: 4,
      ...st,
      cloudSignedIn: false, cloudEmail: '', cloudName: '', cloudSyncMode: 'manual', cloudEncrypt: true,
      dataDir: 'Android Internal Storage / OpenDesk',
      backupDir: 'Android Internal Storage / OpenDesk / Backups',
      defaultSaveDir: 'Documents',
      lastBackupAt: bks[0]?.timestamp || '',
      recentCount: rec.length,
      backupCount: bks.length,
      pendingOpens: [],
      pendingApps: [],
      modules: mods
    };
  }

  function jsonResp(obj, status = 200) {
    return new Response(JSON.stringify(obj), {
      status,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const origFetch = window.fetch.bind(window);
  window.fetch = async function (input, init = {}) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const u = new URL(url, location.origin);
    const p = u.pathname;
    if (!p.startsWith('/api/') && p !== '/health') {
      return origFetch(input, init);
    }

    let body = {};
    if (init.body && typeof init.body === 'string') {
      try { body = JSON.parse(init.body); } catch {}
    }

    if (p === '/health' || p === '/api/heartbeat') {
      return jsonResp({ ok: true, version: '4.4.3', hasPending: false });
    }
    if (p === '/api/status') {
      return jsonResp(await buildStatus());
    }
    if (p === '/api/recent') {
      return jsonResp({ items: readJson(LS_RECENT, []) });
    }
    if (p === '/api/recent/pin') {
      const items = readJson(LS_RECENT, []).map(it => it.path === body.path ? { ...it, pinned: !it.pinned } : it);
      writeJson(LS_RECENT, items);
      return jsonResp({ items });
    }
    if (p === '/api/recent/remove') {
      const items = readJson(LS_RECENT, []).filter(it => it.path !== body.path);
      writeJson(LS_RECENT, items);
      return jsonResp({ items });
    }
    if (p === '/api/recent/clear') {
      const items = readJson(LS_RECENT, []).filter(it => it.pinned);
      writeJson(LS_RECENT, items);
      return jsonResp({ items });
    }
    if (p === '/api/settings') {
      const cur = getSettings();
      const mapBool = k => body[k] !== undefined ? (body[k] === '1' || body[k] === true) : cur[k];
      const next = {
        ...cur,
        theme: body.theme || cur.theme,
        lang: body.lang || cur.lang,
        highContrast: mapBool('highContrast'),
        reduceMotion: mapBool('reduceMotion'),
        uiZoom: body.uiZoom ? Number(body.uiZoom) : cur.uiZoom,
        startupMode: body.startupMode || cur.startupMode,
        gpuMode: body.gpuMode || cur.gpuMode,
        termsAccepted: mapBool('termsAccepted'),
        firstSetupDone: mapBool('firstSetupDone'),
        confirmClose: mapBool('confirmClose'),
        ignoreUpdatePopup: mapBool('ignoreUpdatePopup'),
        skipUpdateVersion: body.skipUpdateVersion !== undefined ? body.skipUpdateVersion : cur.skipUpdateVersion,
        offlineMode: mapBool('offlineMode'),
        autoBackupOnSave: mapBool('autoBackupOnSave'),
        backupRetention: body.backupRetention ? Number(body.backupRetention) : cur.backupRetention,
        authorName: body.authorName !== undefined ? body.authorName : cur.authorName
      };
      writeJson(LS_SETTINGS, next);
      return jsonResp(await buildStatus());
    }
    if (p === '/api/settings/reset') {
      writeJson(LS_SETTINGS, DEFAULT_SETTINGS);
      return jsonResp(await buildStatus());
    }
    if (p === '/api/dialog/open') {
      // Trigger native Android file picker via hidden input element
      return new Promise((resolve) => {
        const inp = document.getElementById('od-fallback-file-input');
        if (!inp) { resolve(jsonResp({ cancelled: true })); return; }
        const onChange = async () => {
          inp.removeEventListener('change', onChange);
          const f = inp.files && inp.files[0];
          if (!f) { resolve(jsonResp({ cancelled: true })); return; }
          const buf = new Uint8Array(await f.arrayBuffer());
          const vPath = 'android://documents/' + f.name;
          await idbPut(vPath, buf);
          const appKey = detectAppKey(f.name);
          const rec = readJson(LS_RECENT, []).filter(r => r.path !== vPath);
          rec.unshift({ pinned: false, appKey, name: f.name, dir: 'Android Storage', path: vPath, size: buf.length, modified: new Date().toISOString().slice(0, 16).replace('T', ' '), exists: true });
          writeJson(LS_RECENT, rec.slice(0, 50));
          resolve(jsonResp({ cancelled: false, path: vPath, name: f.name, appKey, size: buf.length }));
        };
        inp.addEventListener('change', onChange, { once: true });
        inp.value = '';
        inp.click();
      });
    }
    if (p === '/api/dialog/save') {
      const name = body.suggestedName || 'Document.docx';
      return jsonResp({ cancelled: false, path: 'android://documents/' + name, name });
    }
    if (p === '/api/file/read') {
      const data = await idbGet(body.path);
      if (!data) return jsonResp({ error: 'File not found in Android storage' }, 404);
      return new Response(data, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
    }
    if (p === '/api/file/write') {
      const targetPath = u.searchParams.get('path') || 'android://documents/Untitled.docx';
      const name = targetPath.split('/').pop();
      const raw = init.body instanceof ArrayBuffer ? new Uint8Array(init.body) : new Uint8Array(await new Response(init.body).arrayBuffer());
      await idbPut(targetPath, raw);
      const appKey = detectAppKey(name);
      const rec = readJson(LS_RECENT, []).filter(r => r.path !== targetPath);
      rec.unshift({ pinned: false, appKey, name, dir: 'Android Storage', path: targetPath, size: raw.length, modified: new Date().toISOString().slice(0, 16).replace('T', ' '), exists: true });
      writeJson(LS_RECENT, rec.slice(0, 50));

      // Also trigger browser/Android download so user gets a copy in Downloads folder
      try {
        const blob = new Blob([raw], { type: 'application/octet-stream' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } catch {}

      // Local backup snapshot
      const bks = readJson(LS_BACKUPS, []);
      const snapId = 'bk_' + Date.now();
      await idbPut('backup://' + snapId, raw);
      bks.unshift({ id: snapId, timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '), appKey, name, size: raw.length, sha256: 'android-local', origPath: targetPath, backupPath: 'backup://' + snapId });
      writeJson(LS_BACKUPS, bks.slice(0, 50));
      return jsonResp({ saved: true, path: targetPath, name, size: raw.length, backedUp: true });
    }
    if (p === '/api/backups') {
      const snaps = readJson(LS_BACKUPS, []);
      const totalBytes = snaps.reduce((a, b) => a + (b.size || 0), 0);
      return jsonResp({ backupDir: 'Android App Storage / Backups', autoBackupOnSave: getSettings().autoBackupOnSave, lastBackupAt: snaps[0]?.timestamp || '', totalBytes, snapshots: snaps });
    }
    if (p === '/api/backups/restore') {
      const snaps = readJson(LS_BACKUPS, []);
      const found = snaps.find(s => s.id === body.id);
      if (!found) return jsonResp({ error: 'Snapshot not found' }, 404);
      const data = await idbGet(found.backupPath);
      if (!data) return jsonResp({ error: 'Snapshot data missing' }, 404);
      await idbPut(found.origPath, data);
      return jsonResp({ restored: true, path: found.origPath, name: found.name });
    }
    if (p === '/api/backups/delete') {
      const snaps = readJson(LS_BACKUPS, []).filter(s => s.id !== body.id);
      writeJson(LS_BACKUPS, snaps);
      return jsonResp({ backupDir: 'Android App Storage / Backups', autoBackupOnSave: getSettings().autoBackupOnSave, lastBackupAt: snaps[0]?.timestamp || '', totalBytes: snaps.reduce((a, b) => a + (b.size || 0), 0), snapshots: snaps });
    }
    if (p === '/api/associations') {
      return jsonResp({ groups: [] });
    }
    if (p === '/api/plugins') {
      const list = readJson('od_android_plugins_v1', []);
      return jsonResp({ pluginsDir: 'Android App Storage / Plugins', plugins: list.map(({ code, ...rest }) => rest) });
    }
    if (p === '/api/plugins/install') {
      const list = readJson('od_android_plugins_v1', []).filter(x => x.id !== body.id);
      list.push({
        id: body.id, name: body.name, version: body.version || '1.0.0',
        author: body.author || 'Developer', description: body.description || '',
        category: body.category || 'Utilities', permissions: body.permissions || 'ui',
        source: body.source || 'marketplace', enabled: true, code: body.code || ''
      });
      writeJson('od_android_plugins_v1', list);
      return jsonResp({ installed: true, id: body.id, name: body.name });
    }
    if (p === '/api/plugins/toggle') {
      const list = readJson('od_android_plugins_v1', []).map(x => x.id === body.id ? { ...x, enabled: !!body.enabled } : x);
      writeJson('od_android_plugins_v1', list);
      return jsonResp({ ok: true });
    }
    if (p === '/api/plugins/uninstall') {
      const list = readJson('od_android_plugins_v1', []).filter(x => x.id !== body.id);
      writeJson('od_android_plugins_v1', list);
      return jsonResp({ ok: true });
    }
    if (p === '/api/plugins/code') {
      const id = u.searchParams.get('id');
      const found = readJson('od_android_plugins_v1', []).find(x => x.id === id);
      return new Response(found ? (found.code || '') : '', { status: 200, headers: { 'Content-Type': 'application/javascript' } });
    }
    if (p === '/api/fs/places') {
      return jsonResp({ places: [{ id: 'android-docs', label: 'Android Documents', path: 'android://documents' }] });
    }
    if (p === '/api/fs/list') {
      const rec = readJson(LS_RECENT, []);
      return jsonResp({
        path: 'android://documents', parent: '',
        entries: rec.map(r => ({ isDir: false, name: r.name, path: r.path, size: r.size || 0, modified: r.modified || '', appKey: r.appKey || 'word', isCloudOnly: false }))
      });
    }
    if (p === '/api/self-update/check') {
      return jsonResp({ reachable: true, currentVersion: '4.4.3', availableVersion: '4.4.3', updateAvailable: false });
    }
    return jsonResp({ ok: true });
  };

  // Android OS "Open with -> OpenDesk" intent receiver called by MainActivity.kt
  window.__opendeskOpenAndroidIntent = function (fileName, base64Data) {
    try {
      if (typeof window.openAppTab !== 'function') return 'pending';
      const name = String(fileName || 'Document.pdf');
      const binStr = atob(String(base64Data || ''));
      const raw = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) raw[i] = binStr.charCodeAt(i);
      const memPath = 'android://' + Date.now() + '/' + name;
      const appKey = detectAppKey(name);

      idbPut(memPath, raw).catch(() => {});
      const rec = readJson(LS_RECENT, []).filter(r => r.name !== name);
      rec.unshift({
        pinned: false, appKey, name, dir: 'Android Open With', path: memPath,
        size: raw.length, modified: new Date().toISOString().slice(0, 16).replace('T', ' '), exists: true
      });
      writeJson(LS_RECENT, rec.slice(0, 50));

      window.openAppTab(appKey, { memoryBytes: raw.buffer, memoryName: name, forceNew: true });
      return 'ok';
    } catch {
      return 'error';
    }
  };
})();
