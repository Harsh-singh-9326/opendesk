#!/usr/bin/env node
// ArtOffice WPS-Style Interactive Graphical Online Installer Wizard
// Lightweight (< 25 KB), zero external dependencies, serves a polished installer UI locally
// with branding, license agreement, install directory, disk space, live download progress/speed/ETA,
// Pause/Resume/Retry/Cancel, shortcuts, file associations, and Launch Application.

import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { checkAvailableDiskBytes, runOnlineInstall } from './engine.js';

const DEFAULT_INSTALL_DIR = process.platform === 'win32'
  ? path.join(process.env.LOCALAPPDATA || os.homedir(), 'ArtOffice')
  : path.join(os.homedir(), '.local', 'share', 'ArtOffice');

const INSTALLER_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>ArtOffice Setup</title>
<style>
  body { margin:0; font-family:Inter,Segoe UI,Arial,sans-serif; background:#f4f6f9; color:#141923; display:flex; align-items:center; justify-content:center; min-height:100vh; }
  .card { width:580px; background:#fff; border:1px solid #cfd6e2; border-radius:12px; box-shadow:0 12px 32px rgba(15,23,42,0.12); overflow:hidden; }
  .hdr { padding:20px 24px; border-bottom:1px solid #e2e6ee; display:flex; align-items:center; gap:14px; }
  .body { padding:20px 24px; display:flex; flex-direction:column; gap:14px; font-size:13.5px; }
  .ftr { padding:14px 24px; background:#f8f9fb; border-top:1px solid #e2e6ee; display:flex; justify-content:space-between; align-items:center; }
  .btn { padding:8px 16px; border-radius:6px; border:1px solid #cfd6e2; background:#fff; cursor:pointer; font-weight:600; font-size:13px; }
  .btn-primary { background:#1d5fd6; border-color:#1d5fd6; color:#fff; }
  .btn:disabled { opacity:0.45; cursor:not-allowed; }
  input[type=text] { width:100%; padding:8px 10px; border:1px solid #cfd6e2; border-radius:6px; box-sizing:border-box; }
  .bar-wrap { height:10px; background:#e6e9ef; border-radius:6px; overflow:hidden; }
  .bar { height:100%; background:#1d5fd6; width:0%; transition:width 150ms ease; }
  .meta { font-size:12px; color:#4a5568; display:flex; justify-content:space-between; }
  label.chk { display:flex; align-items:center; gap:8px; cursor:pointer; }
</style>
</head>
<body>
<div class="card">
  <div class="hdr">
    <svg width="36" height="36" viewBox="0 0 24 24"><rect x="2" y="2" width="9" height="9" rx="2" fill="#1D5FD6"/><rect x="13" y="2" width="9" height="9" rx="2" fill="#157A4B"/><rect x="2" y="13" width="9" height="9" rx="2" fill="#C94A1E"/><rect x="13" y="13" width="9" height="9" rx="2" fill="#B82832"/></svg>
    <div>
      <div style="font-size:18px;font-weight:700;">ArtOffice Suite Installer</div>
      <div style="font-size:12.5px;color:#6c778b;">WordCraft · GridCraft · DeckCraft · PDFCraft — Free, Local-First, Zero Ads</div>
    </div>
  </div>
  <div class="body" id="step-config">
    <div>
      <div style="font-weight:600;margin-bottom:4px;">Installation Directory</div>
      <input type="text" id="installDir">
      <div class="meta" style="margin-top:4px;"><span id="diskSpace">Checking available disk space...</span><span>Estimated: ~15 MB</span></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;background:#f8f9fb;padding:12px;border-radius:8px;border:1px solid #e2e6ee;">
      <label class="chk"><input type="checkbox" id="opt-desktop" checked> Create Desktop Shortcut</label>
      <label class="chk"><input type="checkbox" id="opt-start" checked> Create Start Menu Shortcut</label>
      <label class="chk" style="grid-column:span 2;"><input type="checkbox" id="opt-assoc" checked> Associate office files (.docx, .xlsx, .csv, .pptx, .pdf)</label>
    </div>
    <label class="chk" style="font-size:12.5px;"><input type="checkbox" id="opt-license" checked> I accept the MIT / Apache-2.0 Open-Source License and third-party notices.</label>
  </div>
  <div class="body" id="step-progress" style="display:none;">
    <div id="statusMsg" style="font-weight:600;">Preparing download...</div>
    <div class="bar-wrap"><div class="bar" id="progBar"></div></div>
    <div class="meta"><span id="progPct">0%</span><span id="progSpeed">0 KB/s</span><span id="progEta">ETA: --</span></div>
    <div style="display:flex;gap:8px;">
      <button class="btn" id="btnPause">Pause</button>
      <button class="btn" id="btnCancel">Cancel</button>
      <button class="btn" id="btnRetry" style="display:none;">Retry Download</button>
    </div>
  </div>
  <div class="body" id="step-done" style="display:none;">
    <div style="font-size:16px;font-weight:700;color:#157a4b;">Installation Complete</div>
    <p style="margin:0;color:#4a5568;">ArtOffice has been verified (Ed25519 + SHA-256) and installed cleanly. Your documents stay local and private.</p>
  </div>
  <div class="ftr">
    <span style="font-size:11.5px;color:#6c778b;">Signed Online Bootstrapper</span>
    <div style="display:flex;gap:8px;">
      <button class="btn btn-primary" id="btnInstall">Install Now</button>
      <button class="btn btn-primary" id="btnLaunch" style="display:none;">Launch ArtOffice</button>
    </div>
  </div>
</div>
<script>
(async () => {
  const info = await (await fetch('/info')).json();
  document.getElementById('installDir').value = info.defaultInstallDir;
  document.getElementById('diskSpace').textContent = 'Available disk space: ' + Math.floor(info.availableBytes / 1048576) + ' MB';

  const btnInstall = document.getElementById('btnInstall');
  const btnLaunch = document.getElementById('btnLaunch');
  const btnPause = document.getElementById('btnPause');
  const btnCancel = document.getElementById('btnCancel');
  const btnRetry = document.getElementById('btnRetry');

  async function startInstall() {
    if (!document.getElementById('opt-license').checked) { alert('Please accept the license to continue.'); return; }
    document.getElementById('step-config').style.display = 'none';
    document.getElementById('step-progress').style.display = 'flex';
    btnInstall.disabled = true; btnRetry.style.display = 'none';
    await fetch('/start', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({
        installDir: document.getElementById('installDir').value,
        createDesktopShortcut: document.getElementById('opt-desktop').checked,
        createStartMenuShortcut: document.getElementById('opt-start').checked,
        registerFileAssociations: document.getElementById('opt-assoc').checked
      })
    });
    const poll = setInterval(async () => {
      const st = await (await fetch('/status')).json();
      document.getElementById('statusMsg').textContent = st.message;
      document.getElementById('progBar').style.width = st.percent + '%';
      document.getElementById('progPct').textContent = st.percent + '%';
      document.getElementById('progSpeed').textContent = Math.round((st.speedBps || 0) / 1024) + ' KB/s';
      document.getElementById('progEta').textContent = 'ETA: ' + (st.etaSec || 0) + 's';
      if (st.phase === 'done') {
        clearInterval(poll);
        document.getElementById('step-progress').style.display = 'none';
        document.getElementById('step-done').style.display = 'flex';
        btnInstall.style.display = 'none';
        btnLaunch.style.display = 'inline-block';
      } else if (st.phase === 'error') {
        clearInterval(poll);
        btnRetry.style.display = 'inline-block';
      }
    }, 250);
  }

  btnInstall.onclick = startInstall;
  btnRetry.onclick = startInstall;
  btnPause.onclick = async () => {
    const r = await (await fetch('/toggle-pause', { method: 'POST' })).json();
    btnPause.textContent = r.paused ? 'Resume' : 'Pause';
  };
  btnCancel.onclick = () => fetch('/cancel', { method: 'POST' });
  btnLaunch.onclick = () => fetch('/launch', { method: 'POST' });
})();
</script>
</body>
</html>`;

export async function startGuiInstaller({ manifestUrl, signatureUrl, publicKeyPem, port = 0 }) {
  let state = { phase: 'idle', message: 'Ready', percent: 0, speedBps: 0, etaSec: 0, installDir: DEFAULT_INSTALL_DIR };
  let paused = false;
  let controller = null;

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(INSTALLER_HTML);
      return;
    }
    if (u.pathname === '/info') {
      const avail = await checkAvailableDiskBytes(DEFAULT_INSTALL_DIR);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ defaultInstallDir: DEFAULT_INSTALL_DIR, availableBytes: avail }));
      return;
    }
    if (u.pathname === '/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ...state, paused }));
      return;
    }
    if (u.pathname === '/toggle-pause' && req.method === 'POST') {
      paused = !paused;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ paused }));
      return;
    }
    if (u.pathname === '/cancel' && req.method === 'POST') {
      controller?.abort();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ cancelled: true }));
      return;
    }
    if (u.pathname === '/launch' && req.method === 'POST') {
      const entry = path.join(state.installDir, 'app', 'apps', 'desktop', 'server', 'launch.js');
      const child = spawn(process.execPath, [entry], { detached: true, stdio: 'ignore' });
      child.unref();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ launched: true }));
      return;
    }
    if (u.pathname === '/start' && req.method === 'POST') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const opts = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      state = { phase: 'running', message: 'Starting installation...', percent: 2, speedBps: 0, etaSec: 0, installDir: opts.installDir || DEFAULT_INSTALL_DIR };
      paused = false;
      controller = new AbortController();

      runOnlineInstall({
        manifestUrl, signatureUrl, publicKeyPem,
        installDir: state.installDir,
        createDesktopShortcut: opts.createDesktopShortcut,
        createStartMenuShortcut: opts.createStartMenuShortcut,
        registerFileAssociations: opts.registerFileAssociations,
        signal: controller.signal,
        isPaused: () => paused,
        onEvent: (ev) => {
          if (ev.step === 'download') state.message = `Downloading ${ev.name}...`;
          else if (ev.step === 'progress') { state.percent = ev.percent; state.speedBps = ev.speedBps; state.etaSec = ev.etaSec; }
          else if (ev.step === 'extract') state.message = `Installing ${ev.name}...`;
          else if (ev.step === 'complete') { state.phase = 'done'; state.percent = 100; state.message = `Installed ArtOffice v${ev.version}`; }
        }
      }).catch(err => {
        state.phase = 'error';
        state.message = `Error: ${err.message}`;
      });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ started: true }));
      return;
    }
    res.writeHead(404); res.end('Not found');
  });

  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(r => server.close(r)) };
}
