import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEnterpriseServer } from '../apps/enterprise-server/server.js';
import { createDesktopServer } from '../apps/desktop/server/index.js';
import { createZip, readZip } from '../packages/formats/zip.js';
import { exportSheetToCsv } from '../packages/formats/xlsx.js';
import { sanitizeHtml } from '../packages/core/file-safety.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

test('Security: Enterprise Server enforces rate limiting, token logout, tenant isolation, SAML XML escaping & security headers', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendesk-sec-'));
  const srv = await createEnterpriseServer({ port: 0, host: '127.0.0.1', dataDir, rateLimitMax: 4, rateLimitWindowMs: 60000 });
  const base = `http://127.0.0.1:${srv.port}`;

  try {
    // 1. Security headers on Admin UI & API
    const admRes = await fetch(`${base}/admin`);
    assert.equal(admRes.status, 200);
    assert.equal(admRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(admRes.headers.get('x-frame-options'), 'DENY');
    assert.ok((admRes.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'"));

    // 2. SAML metadata sanitizes hostile raw Host header (no XML injection)
    const samlXml = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port: srv.port, path: '/api/v1/sso/saml/metadata', method: 'GET',
        headers: { Host: 'evil.com"><script>alert(1)</script>' }
      }, (res) => {
        let d = ''; res.on('data', c => d += c); res.on('end', () => resolve(d));
      });
      req.on('error', reject); req.end();
    });
    assert.ok(!samlXml.includes('<script>'), 'Host header injected raw XML into SAML metadata');
    assert.ok(samlXml.includes('https://localhost:8082/api/v1/sso/saml/acs'));

    // 3. Register two users in different organizations (org-alpha vs org-beta)
    const r1 = await fetch(`${base}/api/v1/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@alpha.test', password: 'StrongPassword123!', orgId: 'org-alpha' })
    });
    const u1 = await r1.json();
    assert.equal(r1.status, 200);

    // Promote second user as editor in org-beta
    const r2 = await fetch(`${base}/api/v1/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@beta.test', password: 'StrongPassword123!', orgId: 'org-beta' })
    });
    const u2 = await r2.json();
    assert.equal(r2.status, 200);
    assert.equal(u2.role, 'editor');

    // Alice pushes a document in org-alpha
    const pushRes = await fetch(`${base}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${u1.token}` },
      body: JSON.stringify({ docId: 'alpha-doc', name: 'Secret.docx', baseVersion: 0, contentBase64: Buffer.from('alpha').toString('base64') })
    });
    assert.equal(pushRes.status, 200);

    // Bob (org-beta editor) MUST be blocked with 403 on cross-tenant history, overwrite & resolve (IDOR)
    const bobHist = await fetch(`${base}/api/v1/sync/history/alpha-doc`, {
      headers: { Authorization: `Bearer ${u2.token}` }
    });
    assert.equal(bobHist.status, 403, 'Cross-tenant history read should be forbidden');

    const bobPush = await fetch(`${base}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${u2.token}` },
      body: JSON.stringify({ docId: 'alpha-doc', name: 'Hijack.docx', baseVersion: 1, contentBase64: Buffer.from('evil').toString('base64') })
    });
    assert.equal(bobPush.status, 403, 'Cross-tenant document overwrite should be forbidden');

    const bobResolve = await fetch(`${base}/api/v1/sync/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${u2.token}` },
      body: JSON.stringify({ docId: 'alpha-doc', strategy: 'keep_server' })
    });
    assert.equal(bobResolve.status, 403, 'Cross-tenant sync/resolve IDOR must be forbidden');

    // Unauthenticated self-registration cannot escalate to auditor
    const auditorReg = await fetch(`${base}/api/v1/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'spy@beta.test', password: 'StrongPassword123!', orgId: 'org-beta', role: 'auditor' })
    });
    const spyUser = await auditorReg.json();
    assert.notEqual(spyUser.role, 'auditor', 'Self-registration must not grant auditor role');

    // 4. Logout revokes token immediately
    const lo = await fetch(`${base}/api/v1/auth/logout`, {
      method: 'POST', headers: { Authorization: `Bearer ${u2.token}` }
    });
    assert.equal(lo.status, 200);
    const afterLo = await fetch(`${base}/api/v1/sync/history/alpha-doc`, {
      headers: { Authorization: `Bearer ${u2.token}` }
    });
    assert.equal(afterLo.status, 401, 'Logged-out token must be rejected');

    // 5. Auth rate limiting returns 429 after exceeding max attempts (already used 2 reg calls above)
    let got429 = false;
    for (let i = 0; i < 6; i++) {
      const lr = await fetch(`${base}/api/v1/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'alice@alpha.test', password: 'WrongPassword!' })
      });
      if (lr.status === 429) { got429 = true; break; }
    }
    assert.equal(got429, true, 'Auth endpoint must enforce 429 rate limiting');
  } finally {
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Security & Shortcuts: Native C++ host hardens loopback CSRF/DNS-rebinding/exec and supports --app= shortcuts', () => {
  const cpp = fs.readFileSync(path.join(root, 'native-win/ArtOfficeServer.cpp'), 'utf8');
  assert.ok(cpp.includes('IsBlockedExecutablePath'), 'Missing executable extension blocklist');
  assert.ok(cpp.includes('Cross-origin API request blocked'), 'Missing Origin CSRF guard');
  assert.ok(cpp.includes('Cross-site API request blocked'), 'Missing Sec-Fetch-Site CSRF guard');
  assert.ok(cpp.includes('Invalid Host header'), 'Missing DNS-rebinding Host validation');
  assert.ok(cpp.includes('CLSID_FileOpenDialog'), 'Missing modern COM IFileOpenDialog');
  assert.ok(cpp.includes('FocusExistingOpenDeskWindow'), 'Missing single-window taskbar reuse');
  assert.ok(cpp.includes('L"--app="'), 'Missing --app= Start Menu shortcut handler');
});

test('Shortcuts & Accessibility: Shell + all 4 Rust modules wire keyboard shortcuts, WCAG modals & Start Menu app shortcuts', () => {
  const ui = fs.readFileSync(path.join(root, 'native-win/ui/index.html'), 'utf8');
  for (const token of [
    "e.data.type === 'opendesk:shortcut'",
    "action === 'closeTab'",
    "action === 'nextTab'",
    "e.key === 'Escape'",
    'role="dialog"',
    'aria-modal="true"',
    'pendingApps'
  ]) {
    assert.ok(ui.includes(token), `Missing UI shortcut/a11y token: ${token}`);
  }

  for (const key of ['word', 'grid', 'deck', 'pdf']) {
    const modPath = path.join(root, 'bundled-modules', key, 'index.html');
    const src = fs.existsSync(modPath)
      ? fs.readFileSync(modPath, 'utf8')
      : fs.readFileSync(path.join(root, 'scripts', `build-rebranded-${key}.py`), 'utf8');
    assert.ok(src.includes('opendesk:shortcut'), `Missing iframe shortcut bridge for ${key}`);
  }

  for (const nsi of ['installer/windows/ArtOfficeOnlineSetup.nsi', 'installer/windows/OpenDeskOfflineSetup.nsi']) {
    const src = fs.readFileSync(path.join(root, nsi), 'utf8');
    for (const sc of ['OpenDesk Word.lnk', 'OpenDesk Excel.lnk', 'OpenDesk Presentation.lnk', 'OpenDesk PDF.lnk']) {
      assert.ok(src.includes(sc), `Missing Start Menu shortcut ${sc} in ${nsi}`);
    }
  }
});

test('Security Regressions: ZIP bomb, HTML/SVG XSS, CSV formula injection & Desktop Host header check', async () => {
  // 1. Crafted ZIP lying about uncompressed size in central directory must still be bounded
  const payload = Buffer.alloc(64 * 1024, 0x41);
  const rawZip = createZip([{ name: 'bomb.txt', data: payload }]);
  const tampered = Buffer.from(rawZip);
  // Overwrite CD uncompressed size field with tiny value (1) at EOCD->cdOffset+24
  const eocdOff = tampered.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const cdOff = tampered.readUInt32LE(eocdOff + 16);
  tampered.writeUInt32LE(1, cdOff + 24);
  assert.throws(() => readZip(tampered, { maxTotalBytes: 8192 }), /exceeds safety limit/i);

  // 2. HTML sanitizer blocks <svg>, unquoted javascript:, and entity-obfuscated URIs
  const xss = '<svg onload="alert(1)"><a href=javascript:alert(2)>a</a><a href="&#106;avascript:alert(3)">b</a><p>Safe</p>';
  const cleaned = sanitizeHtml(xss);
  assert.ok(!cleaned.includes('<svg'));
  assert.ok(!/javascript:/i.test(cleaned));
  assert.ok(cleaned.includes('<p>Safe</p>'));

  // 3. CSV export neutralizes formula injection prefixes
  const csv = exportSheetToCsv({
    sheets: [{ cells: { A1: { v: '=CMD|calc!A0' }, B1: { v: '+1+2' }, C1: { v: 'Normal' } } }]
  });
  assert.ok(csv.includes("'=CMD|calc!A0"));
  assert.ok(csv.includes("'+1+2"));

  // 4. Node Desktop server blocks DNS-rebinding Host header
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendesk-host-'));
  const dSrv = await createDesktopServer({ port: 0, host: '127.0.0.1', dataDir: tmpDir });
  try {
    const port = Number(new URL(dSrv.url).port);
    const status = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port, path: '/health', method: 'GET',
        headers: { Host: 'evil.rebind.test:' + port }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject); req.end();
    });
    assert.equal(status, 403);
  } finally {
    await dSrv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
