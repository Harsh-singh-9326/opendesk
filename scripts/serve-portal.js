#!/usr/bin/env node
// ArtOffice Release Portal, Component Distribution Server, Optional Encrypted Cloud Backup API & Live Preview
// Serves:
//   - Port 8080:
//       * /                                  -> Official Download Page (Lightweight Online Setup + Full Offline Setup)
//       * /downloads/ArtOffice-Setup.exe     -> Lightweight WPS-Style Online Installer (~500 KB)
//       * /downloads/ArtOffice-Offline-Setup.exe -> Full 4-App Offline Installer (74 MB)
//       * /packages/{word,grid,deck,pdf}.zip -> Rebranded, zero-Discord offline app modules (SHA-256 verified)
//       * /native/version.json               -> Self-updater metadata (v2.6.0)
//       * /native/ArtOffice.exe              -> Native 64-bit C++ host binary
//       * /native/ui/index.html              -> WPS-grade unified desktop UI
//       * /api/cloud/*                       -> Optional Encrypted Cloud Backup Account & Vault API (500 MB quota)
//   - Port 8081: Sandboxed Live Interactive ArtOffice Preview

import http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDesktopServer } from '../apps/desktop/server/index.js';
import { createEnterpriseServer } from '../apps/enterprise-server/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const packagesDir = path.join(distDir, 'packages');
const PORTAL_PORT = Number(process.env.PORTAL_PORT || 8080);
const APP_PORT = Number(process.env.APP_PORT || 8081);
const ENTERPRISE_PORT = Number(process.env.OPENDESK_ENTERPRISE_PORT || 8082);

// Start Sandboxed Live ArtOffice Preview Server
const sandboxDir = path.join(os.tmpdir(), 'artoffice-live-sandbox');
await fs.mkdir(sandboxDir, { recursive: true });
await createDesktopServer({
  port: APP_PORT,
  host: '0.0.0.0',
  dataDir: path.join(sandboxDir, '.data'),
  sandboxRoot: path.join(sandboxDir, 'documents')
});

// Start Self-Hosted OpenDesk Enterprise Server (Auth, 2FA, SSO/SAML, RBAC, Audit, Sync, WOPI, Admin Dashboard, Prometheus)
await createEnterpriseServer({
  port: ENTERPRISE_PORT,
  host: '0.0.0.0'
});

// === Optional Encrypted Cloud Backup Vault Store (Local-First: Never Required, 500 MB Per-User Quota) ===
const QUOTA_BYTES = 500 * 1024 * 1024;
const cloudDir = path.join(os.tmpdir(), 'artoffice-cloud-vault');
await fs.mkdir(cloudDir, { recursive: true });
const usersFile = path.join(cloudDir, 'users.json');

async function loadUsers() {
  try { return JSON.parse(await fs.readFile(usersFile, 'utf8')); } catch { return {}; }
}
async function saveUsers(u) {
  const tmp = `${usersFile}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(u, null, 2), { mode: 0o600 });
  await fs.rename(tmp, usersFile);
}
function hashPassword(pass, salt) {
  return crypto.scryptSync(pass, salt, 32).toString('hex');
}
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a, 'utf8'), bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
const cloudRateBuckets = new Map();
function allowCloudAuth(ip) {
  const now = Date.now();
  const arr = (cloudRateBuckets.get(ip) || []).filter(ts => now - ts < 60000);
  if (arr.length >= 20) { cloudRateBuckets.set(ip, arr); return false; }
  arr.push(now);
  cloudRateBuckets.set(ip, arr);
  return true;
}
async function readReqBody(req, maxBytes = 64 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const ch of req) {
    total += ch.length;
    if (total > maxBytes) throw new Error('Payload too large');
    chunks.push(ch);
  }
  return Buffer.concat(chunks);
}
async function authUser(req) {
  const hdr = req.headers.authorization || '';
  const m = hdr.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const tok = m[1].trim();
  const users = await loadUsers();
  for (const [email, rec] of Object.entries(users)) {
    if (rec.token && safeEqual(rec.token, tok)) return { email, rec, users };
  }
  return null;
}

function formatBytes(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1048576).toFixed(2)} MB`;
}

function streamFile(res, fullPath, contentType, downloadName = null) {
  const st = fsSync.statSync(fullPath);
  const headers = {
    'Content-Type': contentType,
    'Content-Length': st.size,
    'Accept-Ranges': 'bytes'
  };
  if (downloadName) headers['Content-Disposition'] = `attachment; filename="${downloadName}"`;
  res.writeHead(200, headers);
  fsSync.createReadStream(fullPath).pipe(res);
}

async function renderDownloadPage(reqHost) {
  const hostOnly = String(reqHost || 'localhost:8080').split(':')[0].replace(/[^a-zA-Z0-9.-]/g, '') || 'localhost';
  const liveUrl = `http://${hostOnly}:${APP_PORT}/`;
  let sumMap = {};
  try {
    const rawSums = JSON.parse(await fs.readFile(path.join(distDir, 'SHA256SUMS.json'), 'utf8'));
    if (Array.isArray(rawSums)) sumMap = Object.fromEntries(rawSums.map(s => [s.file, s]));
    else if (rawSums && rawSums.files) sumMap = rawSums.files;
  } catch { sumMap = {}; }

  const card = (file, title, badge, desc, cmd) => {
    const fullPath = path.join(distDir, file);
    const exists = fsSync.existsSync(fullPath);
    const size = exists ? formatBytes(fsSync.statSync(fullPath).size) : 'Ready';
    const info = sumMap[file];
    const hash = info ? info.sha256.slice(0, 16) + '…' : '';
    return `<div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:8px;flex-wrap:wrap;">
        <strong style="font-size:15.5px;">${title}</strong>
        <span class="badge">${badge}</span>
      </div>
      <p style="margin:0 0 10px;color:#4a5568;font-size:13px;line-height:1.5;">${desc}</p>
      <div style="font-size:11.5px;color:#6c778b;margin-bottom:12px;">File: <code>${file}</code> · Size: <strong>${size}</strong>${hash ? ` · SHA-256: <code>${hash}</code>` : ''}</div>
      ${cmd ? `<pre class="cmd">${cmd}</pre>` : ''}
      <a class="btn btn-primary" href="/downloads/${file}" download>⬇ Download ${file}</a>
    </div>`;
  };

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OpenDesk v4.0.1 — Free &amp; Open-Source Alternative to WPS Office · Made in India</title>
<link rel="icon" type="image/x-icon" href="/favicon.ico">
<link rel="icon" type="image/png" href="/opendesk-logo.png">
<style>
  body { margin:0; font-family:"Segoe UI",Inter,Arial,sans-serif; background:#f3f5f8; color:#161b26; }
  .wrap { max-width:980px; margin:0 auto; padding:32px 20px; }
  .hero { background:#fff; border:1px solid #dfe4ed; border-radius:12px; padding:26px; display:flex; align-items:center; justify-content:space-between; gap:20px; flex-wrap:wrap; margin-bottom:22px; box-shadow:0 4px 14px rgba(16,24,40,0.06); }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(410px,1fr)); gap:16px; }
  .card { background:#fff; border:1px solid #dfe4ed; border-radius:10px; padding:20px; display:flex; flex-direction:column; }
  .badge { font-size:11px; font-weight:600; padding:3px 9px; border-radius:12px; background:#e9f1fe; color:#1b65d8; }
  .btn { display:inline-flex; align-items:center; justify-content:center; gap:8px; padding:10px 16px; border-radius:7px; text-decoration:none; font-weight:600; font-size:13.5px; cursor:pointer; }
  .btn-primary { background:#1b65d8; color:#fff; }
  .btn-primary:hover { background:#1552b3; }
  .btn-green { background:#16794b; color:#fff; }
  .btn-green:hover { background:#11633d; }
  .cmd { background:#161b26; color:#e2e8f0; padding:8px 10px; border-radius:6px; font-size:12px; overflow-x:auto; margin:0 0 12px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <div style="display:flex;align-items:center;gap:14px;">
      <img src="/opendesk-logo.png" alt="OpenDesk" width="56" height="56" style="display:block;flex-shrink:0;filter:drop-shadow(0 6px 14px rgba(27,101,216,.24));">
      <div>
        <h1 style="margin:0;font-size:21px;">OpenDesk Suite v4.0.1 — Free &amp; Open-Source Alternative to WPS Office</h1>
        <p style="margin:4px 0 0;color:#475467;font-size:13px;">Proudly Made in India · Word, Excel, Presentation &amp; PDF (+ Local OCR) · Zero Ads · Zero Subscriptions · Zero Mandatory Paid AI</p>
        <div style="color:#475467;font-size:13px;">Apache-2.0 · Default App Manager · Hindi &amp; Arabic RTL · WCAG 2.2 AA · Self-Hosted Enterprise Server (2FA/SSO/RBAC/Audit/Sync/WOPI)</div>
      </div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <a class="btn btn-primary" href="http://${hostOnly}:${ENTERPRISE_PORT}/admin" target="_blank">Enterprise Admin</a>
      <a class="btn btn-green" href="${liveUrl}" target="_blank">▶ Launch Live Preview</a>
    </div>
  </div>

  <div class="grid">
    ${card('OpenDesk-Setup.exe', 'OpenDesk v4.0.1 Lightweight Online Installer (.exe)', 'Recommended · ~818 KB · Native Win32 + WebView2 + Auto-Update Popup', 'Single-instance Native Win32 + WebView2 window (own taskbar icon, full-screen startup, WM_CLOSE dialog, 100% zero-blink downloads, automatic startup update popup with Ignore checkbox, UI-thread File Open + Drag-and-Drop, 22 Indian & Global languages, serious tabbed Settings)!', '')}
    ${card('OpenDesk-Offline-Setup.exe', 'OpenDesk v4.0.1 Full Offline Installer (.exe)', 'Air-Gapped · All 4 Apps Bundled · v4.0.1', 'Complete standalone offline v4.0.1 installer with Native Win32 + WebView2 window, all 4 Rust engines bundled, 22 Indian & Global languages, zero-blink UI, auto-update popup with Ignore option, and drag-and-drop—zero internet required!', '')}
    ${card('artoffice_1.0.0_amd64.deb', 'Ubuntu / Debian Native Installer (.deb)', 'Linux x86_64 ELF Binary', 'Compiled native Linux launcher (/usr/bin/artoffice) + /opt/artoffice + Applications Menu & MIME integration.', 'sudo dpkg -i artoffice_1.0.0_amd64.deb && artoffice')}
  </div>
</div>
</body>
</html>`;
}

const portal = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = decodeURIComponent(u.pathname);

    if (p === '/' || p === '/index.html') {
      const html = await renderDownloadPage(req.headers.host);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    // === Self-Updater & Native UI ===
    if (p === '/native/version.json') {
      const exePath = path.join(distDir, 'ArtOffice.exe');
      const uiPath = path.join(root, 'native-win', 'ui', 'index.html');
      const dllPath = path.join(root, 'native-win', 'webview2', 'WebView2Loader.dll');
      const hash = fsSync.existsSync(exePath) ? crypto.createHash('sha256').update(await fs.readFile(exePath)).digest('hex') : '';
      const uiHash = fsSync.existsSync(uiPath) ? crypto.createHash('sha256').update(await fs.readFile(uiPath)).digest('hex') : '';
      const dllHash = fsSync.existsSync(dllPath) ? crypto.createHash('sha256').update(await fs.readFile(dllPath)).digest('hex') : '';
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        version: '4.4.6',
        exeUrl: 'http://103.135.121.152:8080/native/ArtOffice.exe',
        sha256: hash,
        uiUrl: 'http://103.135.121.152:8080/native/ui/index.html',
        uiSha256: uiHash,
        webview2DllUrl: 'http://103.135.121.152:8080/native/WebView2Loader.dll',
        webview2DllSha256: dllHash
      }, null, 2));
      return;
    }
    if (p === '/native/ArtOffice.exe') {
      const full = path.join(distDir, 'ArtOffice.exe');
      if (fsSync.existsSync(full)) { streamFile(res, full, 'application/octet-stream'); return; }
    }
    if (p === '/native/WebView2Loader.dll') {
      const full = path.join(root, 'native-win', 'webview2', 'WebView2Loader.dll');
      if (fsSync.existsSync(full)) { streamFile(res, full, 'application/octet-stream'); return; }
    }
    if (p === '/opendesk-logo.png' || p === '/native/ui/opendesk-logo.png') {
      const full = path.join(root, 'native-win', 'ui', 'opendesk-logo.png');
      if (fsSync.existsSync(full)) { streamFile(res, full, 'image/png'); return; }
    }
    if (p === '/favicon.ico' || p === '/native/ui/favicon.ico') {
      const full = path.join(root, 'native-win', 'ui', 'favicon.ico');
      if (fsSync.existsSync(full)) { streamFile(res, full, 'image/x-icon'); return; }
    }
    if (p === '/native/ui/index.html') {
      const full = path.join(root, 'native-win', 'ui', 'index.html');
      if (fsSync.existsSync(full)) {
        const data = await fs.readFile(full);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': data.length, 'Cache-Control': 'no-store' });
        res.end(data);
        return;
      }
    }

    // === Rebranded Offline Component Packages (/packages/*.zip) ===
    if (p.startsWith('/packages/')) {
      const file = path.basename(p.replace('/packages/', ''));
      const full = path.join(packagesDir, file);
      if (fsSync.existsSync(full) && fsSync.statSync(full).isFile()) {
        const ct = file.endsWith('.json') ? 'application/json; charset=utf-8' : 'application/zip';
        streamFile(res, full, ct);
        return;
      }
    }

    // === Installer Downloads ===
    if (p.startsWith('/downloads/')) {
      let file = path.basename(p.replace('/downloads/', ''));
      if ((file === 'ArtOffice-Online-Setup.exe' || file === 'ArtOffice-Setup.exe') && fsSync.existsSync(path.join(distDir, 'OpenDesk-Setup.exe'))) {
        file = 'OpenDesk-Setup.exe';
      }
      if (file === 'ArtOffice-Offline-Setup.exe' && fsSync.existsSync(path.join(distDir, 'OpenDesk-Offline-Setup.exe'))) {
        file = 'OpenDesk-Offline-Setup.exe';
      }
      const full = path.join(distDir, file);
      if (fsSync.existsSync(full) && fsSync.statSync(full).isFile()) {
        streamFile(res, full, 'application/octet-stream', file);
        return;
      }
    }

    // === Optional Encrypted Cloud Backup API (/api/cloud/*) ===
    const ip = req.socket.remoteAddress || '';
    if (p === '/api/cloud/register' && req.method === 'POST') {
      if (!allowCloudAuth(ip)) { res.writeHead(429, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify({ error: 'Too many requests. Please wait.' })); return; }
      const body = JSON.parse((await readReqBody(req, 65536)).toString('utf8') || '{}');
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const displayName = String(body.displayName || '').trim() || email.split('@')[0];
      if (!email.includes('@') || password.length < 8) {
        res.writeHead(400, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' });
        res.end(JSON.stringify({ error: 'Valid email and password (min 8 chars) are required.' }));
        return;
      }
      const users = await loadUsers();
      if (users[email]) {
        res.writeHead(409, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' });
        res.end(JSON.stringify({ error: 'An account with that email already exists. Use Sign In instead.' }));
        return;
      }
      const salt = crypto.randomBytes(16).toString('hex');
      const token = crypto.randomBytes(32).toString('hex');
      const userId = crypto.createHash('sha256').update(email).digest('hex').slice(0, 16);
      users[email] = { userId, displayName, salt, passHash: hashPassword(password, salt), token, items: [] };
      await saveUsers(users);
      res.writeHead(200, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ token, email, displayName, quotaBytes: QUOTA_BYTES }));
      return;
    }

    if (p === '/api/cloud/login' && req.method === 'POST') {
      if (!allowCloudAuth(ip)) { res.writeHead(429, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify({ error: 'Too many login attempts. Please wait.' })); return; }
      const body = JSON.parse((await readReqBody(req, 65536)).toString('utf8') || '{}');
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const users = await loadUsers();
      const rec = users[email];
      if (!rec || !safeEqual(hashPassword(password, rec.salt), rec.passHash)) {
        res.writeHead(401, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' });
        res.end(JSON.stringify({ error: 'Invalid email or password.' }));
        return;
      }
      rec.token = crypto.randomBytes(32).toString('hex');
      await saveUsers(users);
      res.writeHead(200, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ token: rec.token, email, displayName: rec.displayName, quotaBytes: QUOTA_BYTES }));
      return;
    }

    if (p === '/api/cloud/list' && req.method === 'GET') {
      const auth = await authUser(req);
      if (!auth) { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Unauthorized' })); return; }
      const usedBytes = (auth.rec.items || []).reduce((a, x) => a + (x.size || 0), 0);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ signedIn: true, email: auth.email, displayName: auth.rec.displayName, usedBytes, quotaBytes: QUOTA_BYTES, items: auth.rec.items || [] }));
      return;
    }

    if (p === '/api/cloud/upload' && req.method === 'POST') {
      const auth = await authUser(req);
      if (!auth) { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Unauthorized' })); return; }
      const raw = await readReqBody(req, 64 * 1024 * 1024);
      const usedBytes = (auth.rec.items || []).reduce((a, x) => a + (x.size || 0), 0);
      if (usedBytes + raw.length > QUOTA_BYTES) {
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: '500 MB cloud backup quota exceeded. Delete older snapshots to free space.' }));
        return;
      }
      const name = path.basename(u.searchParams.get('name') || 'Document');
      const appKey = u.searchParams.get('appKey') || 'word';
      const encrypted = u.searchParams.get('encrypted') === '1';
      const id = crypto.randomBytes(10).toString('hex');
      const userDir = path.join(cloudDir, auth.rec.userId);
      await fs.mkdir(userDir, { recursive: true });
      await fs.writeFile(path.join(userDir, id + '.bin'), raw);
      const entry = {
        id, name, appKey, encrypted,
        size: raw.length,
        uploadedAt: new Date().toISOString().replace('T', ' ').slice(0, 19)
      };
      auth.rec.items = [entry, ...(auth.rec.items || [])].slice(0, 100);
      await saveUsers(auth.users);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ uploaded: true, item: entry }));
      return;
    }

    if (p === '/api/cloud/download' && req.method === 'GET') {
      const auth = await authUser(req);
      if (!auth) { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Unauthorized' })); return; }
      const id = path.basename(u.searchParams.get('id') || '');
      if (!/^[a-f0-9]{16,32}$/.test(id)) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Invalid backup ID' })); return; }
      const full = path.join(cloudDir, auth.rec.userId, id + '.bin');
      if (!fsSync.existsSync(full)) { res.writeHead(404); res.end('Not found'); return; }
      streamFile(res, full, 'application/octet-stream');
      return;
    }

    if (p === '/api/cloud/delete' && req.method === 'DELETE') {
      const auth = await authUser(req);
      if (!auth) { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Unauthorized' })); return; }
      const id = path.basename(u.searchParams.get('id') || '');
      if (!/^[a-f0-9]{16,32}$/.test(id)) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Invalid backup ID' })); return; }
      try { await fs.unlink(path.join(cloudDir, auth.rec.userId, id + '.bin')); } catch {}
      auth.rec.items = (auth.rec.items || []).filter(it => it.id !== id);
      await saveUsers(auth.users);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ deleted: true }));
      return;
    }

    res.writeHead(404); res.end('Not found');
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});

await new Promise(resolve => portal.listen(PORTAL_PORT, '0.0.0.0', resolve));
console.log(`[ArtOffice Portal] Download Page & Cloud API: http://0.0.0.0:${PORTAL_PORT}/`);
console.log(`[ArtOffice Live]   Interactive Preview:       http://0.0.0.0:${APP_PORT}/`);
