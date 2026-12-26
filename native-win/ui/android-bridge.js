// OpenDesk Android / Tauri Local Bridge
// Activates ONLY inside Tauri/Android WebView (never on Windows 127.0.0.1:47290).
// Provides offline-first persistence (localStorage + IndexedDB), native file open/save,
// and local backup snapshots so the full OpenDesk Suite UI works natively on Android.
(function () {
  window.__OD_ANDROID__ = true;
  document.documentElement.classList.add('app-storage');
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
    ignoreUpdatePopup: false,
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
    const stored = readJson(LS_SETTINGS, {});
    const merged = Object.assign({}, DEFAULT_SETTINGS, stored);
    // One-time migration: v4.6.0 persisted ignoreUpdatePopup=true by default; re-enable startup update notifications on upgrade.
    if (!stored.updatePopupMigratedV462) {
      merged.ignoreUpdatePopup = false;
      merged.updatePopupMigratedV462 = true;
      if (Object.keys(stored).length > 0) writeJson(LS_SETTINGS, merged);
    }
    return merged;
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
  function newId() {
    return Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
  }

  async function idbPut(key, uint8) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(FILE_STORE, 'readwrite');
      const store = tx.objectStore(FILE_STORE);
      store.put(uint8, key);
      if (key.startsWith('android://')) {
        store.put({ size: uint8.length, modified: new Date().toISOString().slice(0, 16).replace('T', ' ') }, 'info://' + key);
      }
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
      db.close();
    });
  }
  async function idbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(FILE_STORE, 'readonly');
      const r = tx.objectStore(FILE_STORE).get(key);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => reject(r.error);
      db.close();
    });
  }
  async function idbDelete(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(FILE_STORE, 'readwrite');
      const store = tx.objectStore(FILE_STORE);
      store.delete(key);
      if (key.startsWith('android://')) store.delete('info://' + key);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      db.close();
    });
  }

  // Recent is a capped history. Browse must also find older and unpinned
  // documents, without loading every document body into WebView memory.
  async function listDocuments(showAll) {
    const db = await openDb();
    const recent = new Map(readJson(LS_RECENT, []).map(item => [item.path, item]));
    return new Promise((resolve, reject) => {
      const tx = db.transaction(FILE_STORE, 'readonly');
      const store = tx.objectStore(FILE_STORE);
      const request = store.getAllKeys();
      const entries = [];
      request.onsuccess = () => {
        for (const path of request.result) {
          if (typeof path !== 'string' || !path.startsWith('android://')) continue;
          const name = path.split('/').pop();
          const appKey = detectAppKey(name);
          if (!showAll && !appKey) continue;
          const info = store.get('info://' + path);
          info.onsuccess = () => {
            const meta = info.result || recent.get(path);
            entries.push({ isDir: false, name, path, size: meta?.size || 0, modified: meta?.modified || '',
              appKey: appKey || '', isCloudOnly: false });
          };
        }
      };
      tx.oncomplete = () => resolve(entries.sort((a,b) => a.name.localeCompare(b.name)));
      tx.onabort = () => reject(tx.error);
      db.close();
    });
  }

  function recordRecent(path, name, size) {
    const items = readJson(LS_RECENT, []);
    const pinned = items.find(r => r.path === path)?.pinned || false;
    const item = { pinned, appKey: detectAppKey(name) || '', name, dir: 'OpenDesk Storage', path, size,
      modified: new Date().toISOString().slice(0, 16).replace('T', ' '), exists: true };
    const updated = [item, ...items.filter(r => r.path !== path)];
    writeJson(LS_RECENT, updated.filter((r,i) => r.pinned || i < 50));
  }

  async function deleteSnapshots(snapshots) {
    const keys = snapshots.map(s => s.backupPath).filter(key => key?.startsWith('backup://'));
    if (!keys.length) return;
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(FILE_STORE, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      for (const key of keys) tx.objectStore(FILE_STORE).delete(key);
      db.close();
    });
  }

  async function snapshot(origPath, name, raw) {
    const retention = getSettings().backupRetention;
    const limit = [25, 50, 100, 150].includes(retention) ? retention : 100;
    const id = 'bk_' + newId();
    const backupPath = 'backup://' + id;
    await idbPut(backupPath, raw);
    const snapshots = readJson(LS_BACKUPS, []);
    snapshots.unshift({ id, timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
      appKey: detectAppKey(name), name, size: raw.length, sha256: 'android-local', origPath, backupPath });
    try {
      localStorage.setItem(LS_BACKUPS, JSON.stringify(snapshots.slice(0, limit)));
    } catch (error) {
      await deleteSnapshots([{ backupPath }]);
      throw error;
    }
    await deleteSnapshots(snapshots.slice(limit));
  }

  function detectAppKey(name) {
    return window.detectAppFromPath(name);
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
        key, name, version: '4.6.2', installedVersion: bundled ? '4.6.2' : '',
        outdated: false, desc, sizeMB, installed: bundled, bundled,
        phase: bundled ? 'installed' : 'idle', percent: bundled ? 100 : 0,
        downloadedMB: bundled ? sizeMB : 0, totalMB: sizeMB, speedMBs: 0,
        message: bundled ? 'Ready Offline (Full Rust Engine)' : 'Bundled in Android APK'
      };
    }));

    return {
      version: '4.6.2',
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

  // The system picker owns the destination. Send one bounded block per native
  // acknowledgement so a large export never becomes one giant WebView message.
  let devicePort = null;
  let pendingCopy = null;
  window.addEventListener('message', event => {
    if (event.data !== 'opendesk:device-copy' || event.source || !event.ports?.[0]) return;
    devicePort?.close();
    devicePort = event.ports[0];
    devicePort.onmessage = ({ data }) => {
      if (!pendingCopy) return;
      if (data === 'next') {
        const { bytes, offset } = pendingCopy;
        const chunk = bytes.subarray(offset, offset + 24576);
        pendingCopy.offset += chunk.length;
        devicePort.postMessage(chunk.length ? btoa(String.fromCharCode(...chunk)) : 'end');
        return;
      }
      pendingCopy = null;
      window.toast(data === 'done' ? 'Copy saved to the selected location.'
        : data === 'cancel' ? 'Copy cancelled. Your local file is unchanged.'
        : 'Could not finish writing the copy. Your local file is unchanged.');
    };
  });

  window.saveDeviceCopy = async path => {
    if (pendingCopy) return window.toast('Finish the current copy first.');
    pendingCopy = { offset: 0 };
    try {
      const bytes = await idbGet(path);
      if (!bytes?.length) throw new Error('No saved content available.');
      const name = path.split('/').pop();
      if (devicePort) {
        pendingCopy.bytes = bytes;
        devicePort.postMessage(JSON.stringify({ name, size: bytes.length }));
        return;
      }
      if (/Android/i.test(navigator.userAgent)) throw new Error('Device picker is unavailable. Reopen OpenDesk and try again.');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
      window.toast('Download requested. Check your downloads for the copy.');
    } catch (error) {
      window.toast(error.message);
    }
    pendingCopy = null;
  };
  window.__odCopyReady = true;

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
      return jsonResp({ ok: true, version: '4.6.2', hasPending: false });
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
        ignoreUpdatePopup: mapBool('ignoreUpdatePopup'),
        skipUpdateVersion: body.skipUpdateVersion !== undefined ? String(body.skipUpdateVersion) : (cur.skipUpdateVersion || ''),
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
      // A dedicated input avoids firing the shell's in-memory fallback too.
      const source = document.getElementById('od-fallback-file-input');
      if (!source) return jsonResp({ cancelled: true });
      const inp = source.cloneNode(false);
      inp.removeAttribute('id');
      document.body.appendChild(inp);
      try {
        const f = await new Promise(resolve => {
          inp.oncancel = () => resolve(null);
          inp.onchange = () => resolve(inp.files?.[0]);
          inp.click();
        });
        if (!f) return jsonResp({ cancelled: true });
        const appKey = detectAppKey(f.name);
        if (!appKey) return jsonResp({ error: 'Unsupported document format: ' + f.name });
        const buf = new Uint8Array(await f.arrayBuffer());
        // Android providers can return distinct files with the same basename.
        const vPath = 'android://documents/' + newId() + '/' + f.name;
        await idbPut(vPath, buf);
        recordRecent(vPath, f.name, buf.length);
        return jsonResp({ cancelled: false, path: vPath, name: f.name, appKey, size: buf.length });
      } catch (error) {
        return jsonResp({ error: 'Could not import document: ' + error.message });
      } finally {
        inp.remove();
      }
    }
    if (p === '/api/dialog/save') {
      const name = body.suggestedName || 'Document.docx';
      return jsonResp({ cancelled: false, path: 'android://documents/' + newId() + '/' + name, name });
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
      recordRecent(targetPath, name, raw.length);
      const result = { saved: true, path: targetPath, name, size: raw.length, backedUp: false };
      if (getSettings().autoBackupOnSave) {
        try {
          await snapshot(targetPath, name, raw);
          result.backedUp = true;
        } catch (error) {
          // A backup failure must not invalidate a committed document.
          result.backupError = error.message;
        }
      }
      return jsonResp(result);
    }
    if (p === '/api/file/rename') {
      const oldPath = body.path || '';
      const rawName = String(body.newName || '').replace(/[\\/:*?"<>|]/g, '').trim();
      if (!oldPath || !rawName) return jsonResp({ renamed: false, error: 'Enter a valid filename.' });
      const data = await idbGet(oldPath);
      if (!data) return jsonResp({ renamed: false, error: 'Document not found in storage.' }, 404);
      const parts = oldPath.split('/');
      parts[parts.length - 1] = rawName;
      const newPath = parts.join('/');
      await idbPut(newPath, data);
      if (newPath !== oldPath) await idbDelete(oldPath);
      const items = readJson(LS_RECENT, []).map(it => it.path === oldPath ? { ...it, path: newPath, name: rawName, appKey: detectAppKey(rawName) || it.appKey } : it);
      writeJson(LS_RECENT, items);
      return jsonResp({ renamed: true, path: newPath, name: rawName });
    }
    if (p === '/api/file/duplicate') {
      const srcPath = body.path || '';
      const data = await idbGet(srcPath);
      if (!data) return jsonResp({ duplicated: false, error: 'Source document not found.' }, 404);
      const origName = srcPath.split('/').pop() || 'Document';
      const dot = origName.lastIndexOf('.');
      const copyName = dot > 0 ? `${origName.slice(0, dot)} (Copy)${origName.slice(dot)}` : `${origName} (Copy)`;
      const copyPath = 'android://documents/' + newId() + '/' + copyName;
      await idbPut(copyPath, data);
      recordRecent(copyPath, copyName, data.length);
      return jsonResp({ duplicated: true, path: copyPath, name: copyName });
    }
    if (p === '/api/file/delete') {
      const targetPath = body.path || '';
      if (!targetPath) return jsonResp({ ok: false, deleted: false, error: 'No file path provided.' }, 400);
      await idbDelete(targetPath);
      const items = readJson(LS_RECENT, []).filter(it => it.path !== targetPath);
      writeJson(LS_RECENT, items);
      return jsonResp({ ok: true, deleted: true });
    }
    if (p === '/api/backups/run') {
      const paths = body.path ? [body.path] : readJson(LS_RECENT, []).map(item => item.path);
      let backedUp = 0;
      for (const path of new Set(paths)) {
        if (!path.startsWith('android://')) continue;
        const bytes = await idbGet(path);
        if (!bytes) continue;
        await snapshot(path, path.split('/').pop(), bytes);
        backedUp++;
      }
      return jsonResp({ backedUp });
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
      const name = body.chooseDestination ? 'Restored - ' + found.name : found.name;
      const path = body.chooseDestination ? 'android://documents/' + newId() + '/' + name : found.origPath;
      await idbPut(path, data);
      recordRecent(path, name, data.length);
      return jsonResp({ restored: true, path, name });
    }
    if (p === '/api/backups/delete') {
      await deleteSnapshots(readJson(LS_BACKUPS, []).filter(s => s.id === body.id));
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
      return jsonResp({ path: 'android://documents', parent: '', entries: await listDocuments(body.showAll) });
    }
    if (p === '/api/self-update/check') {
      const curVer = '4.6.2';
      const st = getSettings();
      if (st.offlineMode || navigator.onLine === false) {
        return jsonResp({ reachable: false, currentVersion: curVer, availableVersion: curVer, updateAvailable: false });
      }
      const cmp = (a, b) => {
        const pa = String(a).split('.').map(n => parseInt(n, 10) || 0);
        const pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
        for (let i = 0; i < 3; i++) {
          if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
        }
        return 0;
      };
      const latestReleasePage = 'https://github.com/Harsh-singh-9326/opendesk/releases/latest';
      const latestApkDirect = 'https://github.com/Harsh-singh-9326/opendesk/releases/latest/download/OpenDesk-Android.apk';
      try {
        const ac = new AbortController();
        const tm = setTimeout(() => ac.abort(), 5000);
        const r = await origFetch('https://api.github.com/repos/Harsh-singh-9326/opendesk/releases/latest', {
          headers: { Accept: 'application/vnd.github+json' },
          signal: ac.signal
        });
        clearTimeout(tm);
        if (r.ok) {
          const rel = await r.json();
          const latest = String(rel.tag_name || '').replace(/^v/i, '').trim() || curVer;
          const apkAsset = (rel.assets || []).find(a => /opendesk.*android.*\.apk$/i.test(a.name || ''))
            || (rel.assets || []).find(a => /\.apk$/i.test(a.name || ''));
          return jsonResp({
            reachable: true,
            currentVersion: curVer,
            availableVersion: latest,
            updateAvailable: cmp(latest, curVer) > 0,
            releaseUrl: rel.html_url || latestReleasePage,
            downloadUrl: apkAsset?.browser_download_url || latestApkDirect
          });
        }
      } catch {}
      // Fallback when GitHub API is rate-limited on shared mobile carrier IPs (CORS-enabled raw file)
      try {
        const ac2 = new AbortController();
        const tm2 = setTimeout(() => ac2.abort(), 5000);
        const r2 = await origFetch('https://raw.githubusercontent.com/Harsh-singh-9326/opendesk/main/apps/desktop-tauri/src-tauri/tauri.conf.json', { signal: ac2.signal });
        clearTimeout(tm2);
        if (r2.ok) {
          const cfg = await r2.json();
          const latest = String(cfg.version || '').replace(/^v/i, '').trim() || curVer;
          return jsonResp({
            reachable: true,
            currentVersion: curVer,
            availableVersion: latest,
            updateAvailable: cmp(latest, curVer) > 0,
            releaseUrl: latestReleasePage,
            downloadUrl: latestApkDirect
          });
        }
      } catch {}
      return jsonResp({ reachable: false, currentVersion: curVer, availableVersion: curVer, updateAvailable: false });
    }
    if (p === '/api/app/exit') return jsonResp({ ok: true });
    if (p === '/api/app/dirty') return jsonResp({ ok: true });
    return jsonResp({ ok: false, error: 'This action is unavailable on this device.' }, 501);
  };

  // Android OS "Open with -> OpenDesk" intent receiver called by MainActivity.kt
  window.__opendeskOpenAndroidIntent = function (fileName, base64Data) {
    try {
      if (typeof window.openAppTab !== 'function') return 'pending';
      const name = String(fileName || '');
      const appKey = detectAppKey(name);
      if (!appKey) {
        window.toast('Unsupported document format: ' + name);
        return 'unsupported';
      }
      const binStr = atob(String(base64Data || ''));
      const raw = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) raw[i] = binStr.charCodeAt(i);
      const memPath = 'android://' + newId() + '/' + name;

      idbPut(memPath, raw).then(() => {
        recordRecent(memPath, name, raw.length);
        window.openAppTab(appKey, { filePath: memPath, forceNew: true });
      }).catch(error => window.toast('Could not import document: ' + error.message));
      return 'ok';
    } catch {
      return 'error';
    }
  };
})();

// Keep the original PDF open in Studio. Only change its view, never its bytes.
async function withPdfApi(tab, fn) {
  const frame = tab?.iframe;
  if (!frame?.isConnected) return null;
  const win = frame.contentWindow;
  const api = win?.pdfcraft;
  if (!api?.docInspect) return null;
  const wake = () => {
    const canvas = win.document?.querySelector('canvas');
    if (canvas) canvas.dispatchEvent(new win.KeyboardEvent('keyup', { key: 'Shift', code: 'ShiftLeft', bubbles: true }));
  };
  const run = async pr => { wake(); return await pr; };
  return await fn(win, api, run, wake);
}

function syncPdfTabSnapshot(tab, view) {
  if (!tab || !view?.active) return;
  tab.pdfTool = view.quick_tool || tab.pdfTool || 'hand';
  tab.pdfInfo = {
    page: view.active.page || 1,
    pages: view.documents?.[0]?.pages || 1,
    continuous: !!view.active.continuous,
    zoom: view.active.zoom_percent || 100,
    toolsOpen: !!view.side_panels?.tools_open,
    sideOpen: !!view.side_panels?.side_open,
    hiddenUi: !!view.hidden_interface?.window_ui
  };
  window.updateMobileDocHeader?.();
}

window.pdfStudioExec = async function (tab, commandId, params = {}) {
  try {
    return await withPdfApi(tab, async (_win, api, run) => {
      const pause = ms => new Promise(r => setTimeout(r, ms));
      let d = await run(api.docInspect());
      if (!d?.active) return null;
      if (commandId === 'panel.tools' || commandId === 'panel.side') {
        const panel = commandId === 'panel.tools' ? 'tools' : 'side';
        const currentlyOpen = panel === 'tools' ? !!d.side_panels?.tools_open : !!d.side_panels?.side_open;
        if (d.hidden_interface?.window_ui) {
          await run(api.execute('view.toggle_interface', {}));
          await pause(40);
        }
        await run(api.request('ui.panel', { panel, open: !currentlyOpen }));
      } else if (commandId === 'page.goto') {
        await run(api.request('ui.set', { key: 'page', value: String(params.page || 1) }));
      } else {
        await run(api.execute(commandId, params));
      }
      await pause(60);
      d = await run(api.docInspect());
      syncPdfTabSnapshot(tab, d);
      return d;
    });
  } catch (error) {
    console.warn('PDF command failed:', commandId, error);
    return null;
  }
};

window.layoutMobilePdf = async function (tab, panel, pageNumber) {
  const frame = tab.iframe;
  const request = tab.pdfLayoutRequest = (tab.pdfLayoutRequest || 0) + 1;
  const current = () => frame?.isConnected && tab.iframe === frame && tab.pdfLayoutRequest === request;
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  try {
    // The engine posts ready before it installs its UI API or parses the PDF.
    for (let i = 0; i < 30; i++) {
      if (i || pageNumber) await pause(i ? 200 : 80);
      if (!current()) return;
      const win = frame.contentWindow;
      const api = win.pdfcraft;
      if (!api?.docInspect) continue;
      const canvas = win.document.querySelector('canvas');
      // A resting WebGL canvas processes queued view requests on an input frame.
      const wake = () => canvas?.dispatchEvent(new win.KeyboardEvent('keyup', { key: 'Shift', code: 'ShiftLeft', bubbles: true }));
      const run = async promise => {
        wake();
        return await promise;
      };
      const view = await run(api.docInspect());
      if (!current()) return;
      if (!view.active) continue;
      // Mixed-size pages can inherit the previous page's horizontal offset.
      // Let Studio finish the page change, reset its origin, then fit width.
      const centerPage = async () => {
        await pause(60);
        if (!current()) return;
        await run(api.execute('view.fit_one_page', {}));
        await pause(60);
        if (current()) await run(api.execute('view.zoom.fit_width', {}));
      };
      if (panel === 'previous' || panel === 'next') {
        await run(api.execute('view.' + panel + '_page', {}));
        if (!view.active.continuous && view.active.fit === 'Width') await centerPage();
        if (current()) syncPdfTabSnapshot(tab, await run(api.docInspect()));
        return;
      }
      const compact = panel === 'fit' || panel === 'scroll';
      if (compact) {
        // Sequentially close desktop sidebars so Scroll / Fit never leave Create-a-PDF or All Tools open.
        await run(api.request('ui.panel', { panel: 'tools', open: false }));
        await run(api.request('ui.panel', { panel: 'side', open: false }));
        await pause(40);
        const cur = await run(api.docInspect());
        if (!current() || !cur?.active) return;
        if (!cur.hidden_interface?.window_ui) {
          await run(api.execute('view.toggle_interface', {}));
          await pause(40);
        }
        const afterUi = await run(api.docInspect());
        if (current() && afterUi?.hidden_interface?.window_ui && !afterUi.hidden_interface?.menubar) {
          // Enter clean Read Mode only after interface chrome is hidden so floating rails disappear too.
          await run(api.execute('view.read_mode', {}));
          await pause(40);
        }
        await run(api.request('ui.set', { key: 'layout', value: panel === 'scroll' ? 'continuous' : 'single' }));
        await run(api.execute('view.zoom.fit_width', {}));
        if (!tab.pendingPdfTool && (!tab.pdfTool || tab.pdfTool === 'select')) {
          // Default Android PDF Studio to one-finger Hand panning instead of desktop Select.
          await run(api.execute('view.hand_tool', {}));
        }
        if (pageNumber > 1) await run(api.request('ui.set', { key: 'page', value: String(pageNumber) }));
        if (panel === 'fit') await centerPage();
      } else {
        await run(Promise.all(['tools', 'side'].map(name =>
          api.request('ui.panel', { panel: name, open: panel === name }))));
        if (view.hidden_interface?.window_ui) await run(api.execute('view.toggle_interface', {}));
        if (pageNumber > 1) await run(api.request('ui.set', { key: 'page', value: String(pageNumber) }));
      }
      if (tab.pendingPdfTool) {
        const queued = tab.pendingPdfTool;
        tab.pendingPdfTool = null;
        await pause(60);
        if (current()) await run(api.execute(queued.cmd, queued.params || {}));
      }
      if (current()) syncPdfTabSnapshot(tab, await run(api.docInspect()));
      return;
    }
  } catch (error) {
    if (current()) console.warn('PDF layout unavailable', error);
  }
};
