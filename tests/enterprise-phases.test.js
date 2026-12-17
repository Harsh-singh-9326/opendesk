import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createEnterpriseServer } from '../apps/enterprise-server/server.js';
import { generateTotpCode } from '../apps/enterprise-server/totp.js';
import { PluginHost, validatePluginManifest } from '../packages/plugin-sdk/sdk.js';
import { createWordStatsPlugin } from '../packages/plugin-sdk/examples/word-stats-plugin/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

test('Phase 3–4 E2E: Auth, TOTP 2FA, RBAC, Tamper-Evident Audit Chain, Sync Conflicts & WOPI', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'opendesk-ent-test-'));
  const srv = await createEnterpriseServer({ port: 0, host: '127.0.0.1', dataDir: tmpDir });
  const base = `http://127.0.0.1:${srv.port}`;

  try {
    // 1. Register first user -> automatically receives admin role
    const adminReg = await (await fetch(`${base}/api/v1/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@corp.test', password: 'StrongPassword123', displayName: 'Admin One' })
    })).json();
    assert.equal(adminReg.role, 'admin');
    assert.ok(adminReg.token);

    // 2. Enroll & verify RFC 6238 TOTP 2FA, then verify login requires TOTP
    const enroll = await (await fetch(`${base}/api/v1/auth/2fa/enroll`, {
      method: 'POST', headers: { Authorization: `Bearer ${adminReg.token}` }
    })).json();
    assert.ok(enroll.secret && enroll.otpauthUri.startsWith('otpauth://totp/'));

    const validCode = generateTotpCode(enroll.secret);
    const ver2fa = await (await fetch(`${base}/api/v1/auth/2fa/verify`, {
      method: 'POST', headers: { Authorization: `Bearer ${adminReg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: validCode })
    })).json();
    assert.equal(ver2fa.totpEnabled, true);

    // Login without 2FA must fail with 401 totpRequired
    const no2faRes = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@corp.test', password: 'StrongPassword123' })
    });
    assert.equal(no2faRes.status, 401);

    // Login with valid TOTP succeeds
    const okLogin = await (await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@corp.test', password: 'StrongPassword123', totpCode: generateTotpCode(enroll.secret) })
    })).json();
    assert.ok(okLogin.token);
    const adminTok = okLogin.token;

    // 3. RBAC enforcement: viewer cannot access admin endpoints or sync push
    const viewerReg = await (await fetch(`${base}/api/v1/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'viewer@corp.test', password: 'ViewerPassword123', role: 'viewer' })
    })).json();
    assert.equal(viewerReg.role, 'viewer');

    const deniedAdmin = await fetch(`${base}/api/v1/admin/users`, { headers: { Authorization: `Bearer ${viewerReg.token}` } });
    assert.equal(deniedAdmin.status, 403);
    const deniedWrite = await fetch(`${base}/api/v1/sync/push`, {
      method: 'POST', headers: { Authorization: `Bearer ${viewerReg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ docId: 'q1-report', name: 'Q1.docx', baseVersion: 0, contentBase64: Buffer.from('v1').toString('base64') })
    });
    assert.equal(deniedWrite.status, 403);

    // 4. Offline-First Sync + Version History + 3-Way Conflict Resolution (HTTP 409)
    const push1 = await (await fetch(`${base}/api/v1/sync/push`, {
      method: 'POST', headers: { Authorization: `Bearer ${adminTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ docId: 'q1-report', name: 'Q1.docx', baseVersion: 0, contentBase64: Buffer.from('Draft V1').toString('base64') })
    })).json();
    assert.equal(push1.version, 1);

    const push2 = await (await fetch(`${base}/api/v1/sync/push`, {
      method: 'POST', headers: { Authorization: `Bearer ${adminTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ docId: 'q1-report', name: 'Q1.docx', baseVersion: 1, contentBase64: Buffer.from('Draft V2').toString('base64') })
    })).json();
    assert.equal(push2.version, 2);

    // Stale offline client pushes with baseVersion: 1 -> must get 409 Conflict
    const conflictRes = await fetch(`${base}/api/v1/sync/push`, {
      method: 'POST', headers: { Authorization: `Bearer ${adminTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ docId: 'q1-report', name: 'Q1.docx', baseVersion: 1, contentBase64: Buffer.from('Offline Edit').toString('base64') })
    });
    assert.equal(conflictRes.status, 409);
    const conflictBody = await conflictRes.json();
    assert.equal(conflictBody.conflict, true);
    assert.equal(conflictBody.serverVersion, 2);

    // Resolve via branch_copy & keep_mine
    const resBranch = await (await fetch(`${base}/api/v1/sync/resolve`, {
      method: 'POST', headers: { Authorization: `Bearer ${adminTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ docId: 'q1-report', strategy: 'branch_copy', contentBase64: Buffer.from('Offline Edit').toString('base64') })
    })).json();
    assert.equal(resBranch.resolved, true);

    const hist = await (await fetch(`${base}/api/v1/sync/history/q1-report`, {
      headers: { Authorization: `Bearer ${adminTok}` }
    })).json();
    assert.equal(hist.history.length, 2);

    // 5. WOPI Host CheckFileInfo + GetFile + PutFile
    const wopiInfo = await (await fetch(`${base}/wopi/files/q1-report?access_token=${adminTok}`)).json();
    assert.equal(wopiInfo.BaseFileName, 'Q1.docx');
    assert.equal(wopiInfo.UserCanWrite, true);
    const wopiGet = Buffer.from(await (await fetch(`${base}/wopi/files/q1-report/contents?access_token=${adminTok}`)).arrayBuffer());
    assert.equal(wopiGet.toString('utf8'), 'Draft V2');
    const wopiPut = await (await fetch(`${base}/wopi/files/q1-report/contents?access_token=${adminTok}`, {
      method: 'POST', body: Buffer.from('Co-edited V3')
    })).json();
    assert.equal(wopiPut.ItemVersion, '3');

    // 6. SAML 2.0 Metadata XML, OpenAPI 3.1 Spec & Prometheus Metrics
    const samlXml = await (await fetch(`${base}/api/v1/sso/saml/metadata`)).text();
    assert.ok(samlXml.includes('<EntityDescriptor'));
    const openapi = await (await fetch(`${base}/api/v1/openapi.yaml`)).text();
    assert.ok(openapi.includes('openapi: 3.1.0'));
    const metrics = await (await fetch(`${base}/metrics`)).text();
    assert.ok(metrics.includes('opendesk_audit_chain_valid 1'));

    // 7. Tamper-Evident Audit Hash Chain verification + tamper detection test
    const chainOk = await (await fetch(`${base}/api/v1/audit/verify`, { headers: { Authorization: `Bearer ${adminTok}` } })).json();
    assert.equal(chainOk.valid, true);
    assert.ok(chainOk.entries >= 6);

    // Intentionally tamper with audit.jsonl and verify detection catches it!
    const auditFile = path.join(tmpDir, 'audit.jsonl');
    const rawAudit = await fs.readFile(auditFile, 'utf8');
    await fs.writeFile(auditFile, rawAudit.replace('auth.register', 'auth.TAMPERED'), 'utf8');
    const chainBad = await (await fetch(`${base}/api/v1/audit/verify`, { headers: { Authorization: `Bearer ${adminTok}` } })).json();
    assert.equal(chainBad.valid, false);
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 5: Plugin SDK manifest validation, permission sandbox, and Word Stats plugin', async () => {
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'packages/plugin-sdk/examples/word-stats-plugin/manifest.json'), 'utf8'));
  assert.equal(validatePluginManifest(manifest).valid, true);
  assert.equal(validatePluginManifest({ id: 'bad id', permissions: ['root:shell'] }).valid, false);

  const host = new PluginHost();
  host.register(manifest, createWordStatsPlugin);
  const stats = host.executeCommand('opendesk.word-stats:analyze', {
    text: 'OpenDesk is fast and private. All documents stay local on your computer.'
  });
  assert.equal(stats.words, 12);
  assert.equal(stats.sentences, 2);
  assert.ok(stats.fleschScore >= 0 && stats.fleschScore <= 100);

  // Verify least-privilege sandbox denies undeclared permissions
  assert.throws(() => {
    host.register({
      id: 'test.unpriv', name: 'Unpriv', version: '1.0.0', apiVersion: '1.0', entry: 'index.js', permissions: ['ui:toolbar']
    }, (api) => ({
      activate() { api.readDocumentText({ text: 'secret' }); }
    }));
  }, /missing permission 'document:read'/);
});

test('Phase 5–6: Docker, Kubernetes Helm Chart, Backup Scripts & Tauri v2 Cross-Platform Config exist', () => {
  const required = [
    'deploy/docker/Dockerfile',
    'deploy/docker/docker-compose.yml',
    'deploy/docker/prometheus.yml',
    'deploy/docker/backup-server.sh',
    'deploy/docker/restore-server.sh',
    'deploy/helm/opendesk/Chart.yaml',
    'deploy/helm/opendesk/values.yaml',
    'deploy/helm/opendesk/templates/deployment.yaml',
    'deploy/helm/opendesk/templates/service.yaml',
    'apps/desktop-tauri/src-tauri/Cargo.toml',
    'apps/desktop-tauri/src-tauri/tauri.conf.json',
    'apps/desktop-tauri/src-tauri/src/lib.rs',
    '.github/workflows/release-cross-platform.yml',
    'docs/openapi.yaml'
  ];
  for (const rel of required) {
    const full = path.join(root, rel);
    assert.equal(fsSync.existsSync(full), true, `Missing deliverable: ${rel}`);
  }
  const tauriConf = JSON.parse(fsSync.readFileSync(path.join(root, 'apps/desktop-tauri/src-tauri/tauri.conf.json'), 'utf8'));
  assert.equal(tauriConf.identifier, 'org.opendesk.suite');
  assert.equal(tauriConf.bundle.fileAssociations.length, 4);
});
