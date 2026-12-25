#!/usr/bin/env node
// OpenDesk Self-Hosted Enterprise Server (v3.1.0)
// Features:
//  - Auth (scrypt) + RFC 6238 TOTP 2FA
//  - SSO (OIDC / SAML 2.0 Metadata XML) & LDAP/AD Identity Provider Config
//  - RBAC (admin, editor, viewer, auditor)
//  - SHA-256 Hash-Chained Tamper-Evident Audit Logs + Chain Integrity Verifier
//  - Offline-First Sync, Version History & 3-Way Conflict Resolution (HTTP 409)
//  - Optional Collabora Online WOPI Host Bridge (/wopi/files/:id)
//  - Plugin Registry API, OpenAPI 3.1 Spec, Admin Dashboard (/admin) & Prometheus (/metrics)

import http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { AuditLog } from './audit.js';
import { ROLES, hasPermission, isValidRole } from './rbac.js';
import { generateBase32Secret, verifyTotpCode, verifyTotpCodeWithStep, buildOtpAuthUri } from './totp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

function hashPass(pass, salt) {
  return crypto.scryptSync(pass, salt, 32).toString('hex');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function escapeXmlAttr(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/'/g, '&apos;');
}

function sanitizeHostHeader(h) {
  const s = String(h || 'localhost:8082').trim();
  return /^[a-zA-Z0-9._-]+(?::\d{1,5})?$/.test(s) ? s : 'localhost:8082';
}

async function readBody(req, maxBytes = 64 * 1024 * 1024) {
  const chunks = [];
  let len = 0;
  for await (const c of req) {
    len += c.length;
    if (len > maxBytes) throw new Error('Payload too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

export async function createEnterpriseServer(opts = {}) {
  const port = opts.port ?? Number(process.env.OPENDESK_ENTERPRISE_PORT || 8082);
  const host = opts.host || '0.0.0.0';
  const dataDir = opts.dataDir || path.join(os.tmpdir(), 'opendesk-enterprise-data');
  const docsDir = path.join(dataDir, 'documents');
  await fs.mkdir(docsDir, { recursive: true });

  const stateFile = path.join(dataDir, 'state.json');
  const audit = new AuditLog(path.join(dataDir, 'audit.jsonl'));
  const startedAt = Date.now();
  const tokenTtlMs = opts.tokenTtlMs ?? 24 * 60 * 60 * 1000; // 24 hours
  const rateLimitMax = opts.rateLimitMax ?? 20;
  const rateLimitWindowMs = opts.rateLimitWindowMs ?? 60 * 1000;
  const authBuckets = new Map();
  let totalHttpRequests = 0;

  function checkAuthRateLimit(ip) {
    const now = Date.now();
    if (authBuckets.size > 1000) {
      for (const [k, v] of authBuckets) {
        if (!v.some(ts => now - ts < rateLimitWindowMs)) authBuckets.delete(k);
      }
    }
    const arr = (authBuckets.get(ip) || []).filter(ts => now - ts < rateLimitWindowMs);
    if (arr.length >= rateLimitMax) {
      authBuckets.set(ip, arr);
      return false;
    }
    arr.push(now);
    authBuckets.set(ip, arr);
    return true;
  }

  let stateLock = Promise.resolve();
  function withStateLock(fn) {
    const run = stateLock.then(fn, fn);
    stateLock = run.then(() => {}, () => {});
    return run;
  }

  function isPlainObject(v) {
    return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  }

  function isValidDocId(id) {
    return typeof id === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(id);
  }

  function decodeStrictBase64(b64) {
    if (typeof b64 !== 'string' || b64.length === 0 || b64.length % 4 !== 0) return null;
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
    const buf = Buffer.from(b64, 'base64');
    return buf.length > 0 ? buf : null;
  }

  async function loadState() {
    if (!fsSync.existsSync(stateFile)) {
      return {
        users: {},
        idp: { oidcIssuer: '', samlEntityId: 'urn:opendesk:enterprise', ldapUrl: '' },
        docs: {},
        plugins: [
          {
            id: 'opendesk.word-stats',
            name: 'Readability & Word Stats',
            version: '1.0.0',
            enabled: true,
            permissions: ['document:read', 'ui:toolbar'],
            description: 'Computes word count, reading time, and Flesch readability score locally.'
          }
        ]
      };
    }
    let parsed;
    try {
      parsed = JSON.parse(await fs.readFile(stateFile, 'utf8'));
    } catch {
      throw new Error('Enterprise state file is unreadable or corrupt JSON.');
    }
    if (!isPlainObject(parsed) || !isPlainObject(parsed.users) || !isPlainObject(parsed.docs) || !isPlainObject(parsed.idp)) {
      throw new Error('Enterprise state file is incomplete or corrupt.');
    }
    return parsed;
  }
  async function saveState(st) {
    const tmp = `${stateFile}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(st, null, 2), { mode: 0o600 });
    await fs.rename(tmp, stateFile);
  }

  function json(res, code, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Access-Control-Allow-Origin': process.env.OPENDESK_CORS_ORIGIN || '*',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'
    });
    res.end(body);
  }

  async function requireAuth(req, res, perm = null) {
    const hdr = req.headers.authorization || '';
    const m = hdr.match(/^Bearer\s+(.+)$/i);
    if (!m) { json(res, 401, { error: 'Authentication required' }); return null; }
    const tok = m[1].trim();
    const st = await loadState();
    for (const [email, user] of Object.entries(st.users)) {
      if (user.token && safeEqual(user.token, tok)) {
        if (user.tokenExpiresAt && Date.now() > user.tokenExpiresAt) {
          json(res, 401, { error: 'Session token expired. Please sign in again.' });
          return null;
        }
        if (perm && !hasPermission(user.role, perm)) {
          await audit.append({ actor: email, role: user.role, action: 'rbac.denied', resource: req.url, status: 'denied', details: { required: perm } });
          json(res, 403, { error: `Forbidden: role '${user.role}' lacks '${perm}' permission` });
          return null;
        }
        return { email, user, st };
      }
    }
    json(res, 401, { error: 'Invalid or expired token' });
    return null;
  }

  const server = http.createServer(async (req, res) => {
    totalHttpRequests++;
    if (req.method === 'OPTIONS') { json(res, 204, {}); return; }

    try {
      const u = new URL(req.url, 'http://127.0.0.1');
      const p = decodeURIComponent(u.pathname);
      const ip = req.socket.remoteAddress || '';

      // Health & Prometheus Monitoring
      if (p === '/health' || p === '/api/v1/health') {
        json(res, 200, { ok: true, service: 'opendesk-enterprise-server', version: '3.6.0', uptimeSec: Math.floor((Date.now() - startedAt) / 1000) });
        return;
      }
      if (p === '/metrics') {
        const metricsTok = process.env.OPENDESK_METRICS_TOKEN;
        if (metricsTok) {
          const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
          if (!safeEqual(got, metricsTok)) { json(res, 401, { error: 'Metrics token required' }); return; }
        }
        const st = await loadState();
        const auditVerify = await audit.verifyChain();
        const mem = process.memoryUsage();
        const text = [
          '# HELP opendesk_http_requests_total Total HTTP requests handled',
          '# TYPE opendesk_http_requests_total counter',
          `opendesk_http_requests_total ${totalHttpRequests}`,
          '# HELP opendesk_users_total Total registered enterprise users',
          '# TYPE opendesk_users_total gauge',
          `opendesk_users_total ${Object.keys(st.users).length}`,
          '# HELP opendesk_sync_documents_total Total synchronized documents',
          '# TYPE opendesk_sync_documents_total gauge',
          `opendesk_sync_documents_total ${Object.keys(st.docs).length}`,
          '# HELP opendesk_audit_entries_total Total tamper-evident audit log entries',
          '# TYPE opendesk_audit_entries_total counter',
          `opendesk_audit_entries_total ${auditVerify.entries}`,
          '# HELP opendesk_audit_chain_valid Audit hash chain integrity (1=valid, 0=tampered)',
          '# TYPE opendesk_audit_chain_valid gauge',
          `opendesk_audit_chain_valid ${auditVerify.valid ? 1 : 0}`,
          '# HELP opendesk_process_resident_memory_bytes Process RSS in bytes',
          '# TYPE opendesk_process_resident_memory_bytes gauge',
          `opendesk_process_resident_memory_bytes ${mem.rss}`,
          ''
        ].join('\n');
        res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' });
        res.end(text);
        return;
      }

      // Admin Console UI
      if (p === '/' || p === '/admin') {
        const html = await fs.readFile(path.join(__dirname, 'admin-ui.html'), 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"
        });
        res.end(html);
        return;
      }

      // OpenAPI 3.1 Specification
      if (p === '/api/v1/openapi.yaml') {
        const specPath = path.join(rootDir, 'docs', 'openapi.yaml');
        if (fsSync.existsSync(specPath)) {
          res.writeHead(200, { 'Content-Type': 'application/yaml; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
          res.end(await fs.readFile(specPath, 'utf8'));
          return;
        }
      }

      // SAML 2.0 Service Provider Metadata XML (strictly XML-escaped + Host validated)
      if (p === '/api/v1/sso/saml/metadata') {
        const st = await loadState();
        const entityId = escapeXmlAttr(st.idp.samlEntityId || 'urn:opendesk:enterprise');
        const safeHost = escapeXmlAttr(sanitizeHostHeader(req.headers.host));
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<EntityDescriptor xmlns="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${entityId}">
  <SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</NameIDFormat>
    <AssertionConsumerService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="https://${safeHost}/api/v1/sso/saml/acs" index="1"/>
  </SPSSODescriptor>
</EntityDescriptor>`;
        res.writeHead(200, { 'Content-Type': 'application/samlmetadata+xml; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
        res.end(xml);
        return;
      }

      // === Authentication & TOTP 2FA ===
      if (p === '/api/v1/auth/register' && req.method === 'POST') {
        if (!checkAuthRateLimit(ip)) { json(res, 429, { error: 'Too many authentication attempts. Try again later.' }); return; }
        const body = JSON.parse((await readBody(req, 65536)).toString('utf8') || '{}');
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const displayName = String(body.displayName || '').trim() || email.split('@')[0];
        const orgId = String(body.orgId || 'default').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64) || 'default';
        if (!email.includes('@') || password.length < 8) {
          json(res, 400, { error: 'Valid email and password (min 8 chars) required.' });
          return;
        }
        const st = await loadState();
        if (st.users[email]) { json(res, 409, { error: 'Email already registered.' }); return; }
        const isFirst = Object.keys(st.users).length === 0;
        // Self-registration only permits standard editor/viewer roles; admin/auditor require admin assignment
        const role = isFirst ? 'admin' : (body.role === 'viewer' ? 'viewer' : 'editor');
        const salt = crypto.randomBytes(16).toString('hex');
        const token = crypto.randomBytes(32).toString('hex');
        const tokenExpiresAt = Date.now() + tokenTtlMs;
        st.users[email] = { email, displayName, orgId, role, salt, passHash: hashPass(password, salt), token, tokenExpiresAt, totpEnabled: false, totpSecret: null };
        await saveState(st);
        await audit.append({ actor: email, role, action: 'auth.register', resource: email, ip });
        json(res, 200, { token, email, displayName, orgId, role, permissions: ROLES[role] });
        return;
      }

      if (p === '/api/v1/auth/login' && req.method === 'POST') {
        if (!checkAuthRateLimit(ip)) { json(res, 429, { error: 'Too many login attempts. Please wait a minute.' }); return; }
        const body = JSON.parse((await readBody(req, 65536)).toString('utf8') || '{}');
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const st = await loadState();
        const user = st.users[email];
        if (!user || !safeEqual(hashPass(password, user.salt), user.passHash)) {
          await audit.append({ actor: email, role: 'none', action: 'auth.login_failed', resource: email, status: 'failed', ip });
          json(res, 401, { error: 'Invalid credentials.' });
          return;
        }
        if (user.totpEnabled) {
          const check = verifyTotpCodeWithStep(user.totpSecret, body.totpCode);
          if (!body.totpCode || !check.valid || (user.lastLoginTotpStep != null && check.step <= user.lastLoginTotpStep)) {
            await audit.append({ actor: email, role: user.role, action: 'auth.2fa_required', resource: email, status: 'failed', ip });
            json(res, 401, { error: 'Valid non-replayed 6-digit TOTP 2FA code required.', totpRequired: true });
            return;
          }
          user.lastLoginTotpStep = check.step;
        }
        user.token = crypto.randomBytes(32).toString('hex');
        user.tokenExpiresAt = Date.now() + tokenTtlMs;
        await saveState(st);
        await audit.append({ actor: email, role: user.role, action: 'auth.login', resource: email, ip });
        json(res, 200, { token: user.token, email, displayName: user.displayName, orgId: user.orgId || 'default', role: user.role, totpEnabled: user.totpEnabled, permissions: ROLES[user.role] });
        return;
      }

      if (p === '/api/v1/auth/logout' && req.method === 'POST') {
        const ctx = await requireAuth(req, res);
        if (!ctx) return;
        ctx.user.token = null;
        ctx.user.tokenExpiresAt = 0;
        await saveState(ctx.st);
        await audit.append({ actor: ctx.email, role: ctx.user.role, action: 'auth.logout', resource: ctx.email, ip });
        json(res, 200, { loggedOut: true });
        return;
      }

      if (p === '/api/v1/auth/2fa/enroll' && req.method === 'POST') {
        const ctx = await requireAuth(req, res);
        if (!ctx) return;
        const secret = ctx.user.totpSecret || generateBase32Secret();
        ctx.user.totpSecret = secret;
        await saveState(ctx.st);
        await audit.append({ actor: ctx.email, role: ctx.user.role, action: 'auth.2fa_enroll', resource: ctx.email, ip });
        json(res, 200, { secret, otpauthUri: buildOtpAuthUri(ctx.email, secret, 'OpenDesk') });
        return;
      }

      if (p === '/api/v1/auth/2fa/verify' && req.method === 'POST') {
        if (!checkAuthRateLimit(ip)) { json(res, 429, { error: 'Too many 2FA attempts.' }); return; }
        const ctx = await requireAuth(req, res);
        if (!ctx) return;
        const body = JSON.parse((await readBody(req, 8192)).toString('utf8') || '{}');
        if (!ctx.user.totpSecret || !verifyTotpCode(ctx.user.totpSecret, body.code)) {
          json(res, 400, { error: 'Invalid 6-digit TOTP verification code.' });
          return;
        }
        ctx.user.totpEnabled = true;
        await saveState(ctx.st);
        await audit.append({ actor: ctx.email, role: ctx.user.role, action: 'auth.2fa_enabled', resource: ctx.email, ip });
        json(res, 200, { totpEnabled: true });
        return;
      }

      // === Admin & RBAC ===
      if (p === '/api/v1/admin/overview' && req.method === 'GET') {
        const ctx = await requireAuth(req, res, 'users:manage');
        if (!ctx) return;
        const chain = await audit.verifyChain();
        json(res, 200, {
          usersCount: Object.keys(ctx.st.users).length,
          docsCount: Object.keys(ctx.st.docs).length,
          auditCount: chain.entries,
          auditValid: chain.valid,
          pluginsCount: (ctx.st.plugins || []).length,
          idp: ctx.st.idp
        });
        return;
      }

      if (p === '/api/v1/admin/users' && req.method === 'GET') {
        const ctx = await requireAuth(req, res, 'users:manage');
        if (!ctx) return;
        const users = Object.values(ctx.st.users).map(({ email, displayName, role, totpEnabled }) => ({ email, displayName, role, totpEnabled }));
        json(res, 200, { users, roles: ROLES });
        return;
      }

      if (p === '/api/v1/admin/users/role' && req.method === 'POST') {
        const ctx = await requireAuth(req, res, 'users:manage');
        if (!ctx) return;
        const body = JSON.parse((await readBody(req, 8192)).toString('utf8') || '{}');
        const target = ctx.st.users[String(body.email || '').toLowerCase()];
        if (!target || !isValidRole(body.role)) { json(res, 400, { error: 'Invalid user or role.' }); return; }
        const oldRole = target.role;
        target.role = body.role;
        await saveState(ctx.st);
        await audit.append({ actor: ctx.email, role: ctx.user.role, action: 'rbac.role_changed', resource: target.email, ip, details: { from: oldRole, to: body.role } });
        json(res, 200, { updated: true, email: target.email, role: target.role });
        return;
      }

      if (p === '/api/v1/admin/identity-providers' && req.method === 'POST') {
        const ctx = await requireAuth(req, res, 'sso:manage');
        if (!ctx) return;
        const body = JSON.parse((await readBody(req, 16384)).toString('utf8') || '{}');
        ctx.st.idp = {
          oidcIssuer: String(body.oidcIssuer || '').trim(),
          samlEntityId: String(body.samlEntityId || 'urn:opendesk:enterprise').trim(),
          ldapUrl: String(body.ldapUrl || '').trim()
        };
        await saveState(ctx.st);
        await audit.append({ actor: ctx.email, role: ctx.user.role, action: 'sso.config_updated', resource: 'idp', ip, details: ctx.st.idp });
        json(res, 200, { saved: true, idp: ctx.st.idp });
        return;
      }

      // === Audit Logs ===
      if (p === '/api/v1/audit/logs' && req.method === 'GET') {
        const ctx = await requireAuth(req, res, 'audit:read');
        if (!ctx) return;
        const limit = Math.min(500, Number(u.searchParams.get('limit') || 50));
        json(res, 200, { entries: await audit.list(limit) });
        return;
      }

      if (p === '/api/v1/audit/verify' && req.method === 'GET') {
        const ctx = await requireAuth(req, res, 'audit:read');
        if (!ctx) return;
        json(res, 200, await audit.verifyChain());
        return;
      }

      // === Offline-First Document Sync, Version History & 3-Way Conflict Resolution ===
      if (p === '/api/v1/sync/push' && req.method === 'POST') {
        const ctx = await requireAuth(req, res, 'documents:write');
        if (!ctx) return;
        const body = JSON.parse((await readBody(req, 32 * 1024 * 1024)).toString('utf8') || '{}');
        if (!isPlainObject(body)) { json(res, 400, { error: 'JSON object body required.' }); return; }
        if (!isValidDocId(body.docId)) { json(res, 400, { error: 'Valid docId (1-128 chars: a-zA-Z0-9._-) required.' }); return; }
        if (body.baseVersion !== undefined && (typeof body.baseVersion !== 'number' || !Number.isInteger(body.baseVersion) || body.baseVersion < 0)) {
          json(res, 400, { error: 'baseVersion must be a non-negative integer.' });
          return;
        }
        const buf = decodeStrictBase64(body.contentBase64);
        if (!buf) { json(res, 400, { error: 'Valid non-empty base64 contentBase64 required.' }); return; }

        const docId = body.docId;
        const name = String(body.name || 'Document.docx');
        const baseVersion = body.baseVersion ?? 0;
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

        const outcome = await withStateLock(async () => {
          const st = await loadState();
          const existing = st.docs[docId];
          const userOrg = ctx.user.orgId || 'default';
          if (existing && (existing.orgId || 'default') !== userOrg && ctx.user.role !== 'admin') {
            return { code: 403, audit: { actor: ctx.email, role: ctx.user.role, action: 'tenant.denied', resource: docId, status: 'denied', ip }, payload: { error: 'Forbidden: document belongs to another organization tenant.' } };
          }
          const currentVersion = existing ? existing.version : 0;
          if (existing && baseVersion !== currentVersion) {
            return {
              code: 409,
              audit: { actor: ctx.email, role: ctx.user.role, action: 'sync.conflict', resource: docId, status: 'conflict', ip, details: { baseVersion, currentVersion } },
              payload: {
                conflict: true,
                docId,
                serverVersion: currentVersion,
                serverSha256: existing.sha256,
                serverUpdatedBy: existing.updatedBy,
                serverUpdatedAt: existing.updatedAt,
                clientBaseVersion: baseVersion,
                resolutions: ['keep_mine', 'keep_server', 'branch_copy']
              }
            };
          }
          const nextVersion = currentVersion + 1;
          const relFile = `${docId}_v${nextVersion}.bin`;
          const verFile = path.join(docsDir, relFile);
          await fs.writeFile(verFile, buf);
          const meta = { version: nextVersion, sha256, size: buf.length, updatedBy: ctx.email, updatedAt: new Date().toISOString(), file: relFile };
          st.docs[docId] = {
            docId, name, orgId: existing?.orgId || userOrg, version: nextVersion, sha256, size: buf.length,
            updatedBy: ctx.email, updatedAt: meta.updatedAt,
            history: [meta, ...(existing?.history || [])].slice(0, 50)
          };
          await saveState(st);
          return {
            code: 200,
            audit: { actor: ctx.email, role: ctx.user.role, action: 'sync.push', resource: docId, ip, details: { version: nextVersion, sha256: sha256.slice(0, 16) } },
            payload: { status: 'synced', docId, version: nextVersion, sha256 }
          };
        });
        await audit.append(outcome.audit);
        json(res, outcome.code, outcome.payload);
        return;
      }

      if (p === '/api/v1/sync/resolve' && req.method === 'POST') {
        const ctx = await requireAuth(req, res, 'documents:resolve');
        if (!ctx) return;
        const body = JSON.parse((await readBody(req, 32 * 1024 * 1024)).toString('utf8') || '{}');
        if (!isPlainObject(body)) { json(res, 400, { error: 'JSON object body required.' }); return; }
        if (!isValidDocId(body.docId)) { json(res, 400, { error: 'Valid docId (1-128 chars: a-zA-Z0-9._-) required.' }); return; }
        const strategy = body.strategy === undefined ? 'branch_copy' : body.strategy;
        if (strategy !== 'keep_server' && strategy !== 'keep_mine' && strategy !== 'branch_copy') {
          json(res, 400, { error: 'strategy must be keep_server, keep_mine, or branch_copy.' });
          return;
        }
        const docId = body.docId;
        let clientBuf = null;
        if (strategy !== 'keep_server') {
          clientBuf = decodeStrictBase64(body.contentBase64);
          if (!clientBuf) { json(res, 400, { error: 'Valid non-empty base64 contentBase64 required.' }); return; }
        }

        const outcome = await withStateLock(async () => {
          const st = await loadState();
          const existing = st.docs[docId];
          if (!existing) return { code: 404, payload: { error: 'Document not found' } };
          const userOrg = ctx.user.orgId || 'default';
          if ((existing.orgId || 'default') !== userOrg && ctx.user.role !== 'admin') {
            return { code: 403, audit: { actor: ctx.email, role: ctx.user.role, action: 'tenant.denied', resource: docId, status: 'denied', ip }, payload: { error: 'Forbidden: document belongs to another organization tenant.' } };
          }

          if (strategy === 'keep_server') {
            const headMeta = existing.history && existing.history[0];
            if (!headMeta) return { code: 500, payload: { error: 'Document version history is missing.' } };
            const fileName = path.basename(headMeta.file || `${docId}_v${headMeta.version}.bin`);
            const verPath = path.join(docsDir, fileName);
            const buf = await fs.readFile(verPath);
            const actualSha = crypto.createHash('sha256').update(buf).digest('hex');
            if (headMeta.sha256 && actualSha !== headMeta.sha256) {
              return { code: 500, payload: { error: 'Stored document bytes failed SHA-256 integrity verification.' } };
            }
            return {
              code: 200,
              audit: { actor: ctx.email, role: ctx.user.role, action: 'sync.resolve_keep_server', resource: docId, ip },
              payload: { resolved: true, strategy, docId, version: existing.version, contentBase64: buf.toString('base64') }
            };
          }

          const sha256 = crypto.createHash('sha256').update(clientBuf).digest('hex');
          if (strategy === 'branch_copy') {
            const copyId = `${docId}_conflict_${Date.now()}`;
            const relFile = `${copyId}_v1.bin`;
            const verFile = path.join(docsDir, relFile);
            await fs.writeFile(verFile, clientBuf);
            const meta = { version: 1, sha256, size: clientBuf.length, updatedBy: ctx.email, updatedAt: new Date().toISOString(), file: relFile };
            st.docs[copyId] = { docId: copyId, name: `Conflict Copy - ${existing.name}`, orgId: existing.orgId || userOrg, version: 1, sha256, size: clientBuf.length, updatedBy: ctx.email, updatedAt: meta.updatedAt, history: [meta] };
            await saveState(st);
            return {
              code: 200,
              audit: { actor: ctx.email, role: ctx.user.role, action: 'sync.resolve_branch_copy', resource: docId, ip, details: { copyId } },
              payload: { resolved: true, strategy, docId: copyId, version: 1 }
            };
          }

          // keep_mine: advance server version cleanly while preserving previous server version in history
          const nextVersion = existing.version + 1;
          const relFile = `${docId}_v${nextVersion}.bin`;
          const verFile = path.join(docsDir, relFile);
          await fs.writeFile(verFile, clientBuf);
          const meta = { version: nextVersion, sha256, size: clientBuf.length, updatedBy: ctx.email, updatedAt: new Date().toISOString(), file: relFile };
          existing.version = nextVersion;
          existing.sha256 = sha256;
          existing.size = clientBuf.length;
          existing.updatedBy = ctx.email;
          existing.updatedAt = meta.updatedAt;
          existing.history.unshift(meta);
          await saveState(st);
          return {
            code: 200,
            audit: { actor: ctx.email, role: ctx.user.role, action: 'sync.resolve_keep_mine', resource: docId, ip, details: { version: nextVersion } },
            payload: { resolved: true, strategy, docId, version: nextVersion }
          };
        });
        if (outcome.audit) await audit.append(outcome.audit);
        json(res, outcome.code, outcome.payload);
        return;
      }

      if (p.startsWith('/api/v1/sync/history/') && req.method === 'GET') {
        const ctx = await requireAuth(req, res, 'documents:read');
        if (!ctx) return;
        const docId = p.replace('/api/v1/sync/history/', '').replace(/[^a-zA-Z0-9._-]/g, '');
        const doc = ctx.st.docs[docId];
        if (!doc) { json(res, 404, { error: 'Document not found' }); return; }
        if ((doc.orgId || 'default') !== (ctx.user.orgId || 'default') && ctx.user.role !== 'admin') {
          json(res, 403, { error: 'Forbidden: cross-tenant document access denied.' });
          return;
        }
        json(res, 200, {
          docId, name: doc.name, version: doc.version,
          history: doc.history.map(({ version, sha256, size, updatedBy, updatedAt }) => ({ version, sha256, size, updatedBy, updatedAt }))
        });
        return;
      }

      // === Optional Collabora Online WOPI Host Endpoints ===
      const wopiMatch = p.match(/^\/wopi\/files\/([a-zA-Z0-9._-]+)(\/contents)?$/);
      if (wopiMatch) {
        const accessTok = u.searchParams.get('access_token') || '';
        const st = await loadState();
        const wopiUser = Object.values(st.users).find(x => x.token && safeEqual(x.token, accessTok) && (!x.tokenExpiresAt || Date.now() <= x.tokenExpiresAt));
        if (!wopiUser) { json(res, 401, { error: 'Invalid or expired WOPI access_token' }); return; }
        const docId = wopiMatch[1];
        const isContents = !!wopiMatch[2];
        const doc = st.docs[docId];
        if (!doc) { json(res, 404, { error: 'WOPI file not found' }); return; }
        if ((doc.orgId || 'default') !== (wopiUser.orgId || 'default') && wopiUser.role !== 'admin') {
          json(res, 403, { error: 'Forbidden: cross-tenant WOPI access denied' });
          return;
        }

        if (!isContents && req.method === 'GET') {
          json(res, 200, {
            BaseFileName: doc.name,
            OwnerId: doc.updatedBy,
            Size: doc.size,
            UserId: wopiUser.email,
            UserFriendlyName: wopiUser.displayName,
            Version: String(doc.version),
            UserCanWrite: hasPermission(wopiUser.role, 'documents:write'),
            SupportsUpdate: true,
            SupportsLocks: false
          });
          return;
        }
        if (isContents && req.method === 'GET') {
          const headMeta = doc.history[0];
          const verPath = path.join(docsDir, path.basename(headMeta.file || `${docId}_v${headMeta.version}.bin`));
          const buf = await fs.readFile(verPath);
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length });
          res.end(buf);
          return;
        }
        if (isContents && req.method === 'POST') {
          if (!hasPermission(wopiUser.role, 'documents:write')) { json(res, 403, { error: 'Read-only WOPI session' }); return; }
          const buf = await readBody(req, 32 * 1024 * 1024);
          const nextV = await withStateLock(async () => {
            const fresh = await loadState();
            const freshDoc = fresh.docs[docId];
            const v = freshDoc.version + 1;
            const relFile = `${docId}_v${v}.bin`;
            const verFile = path.join(docsDir, relFile);
            await fs.writeFile(verFile, buf);
            const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
            const meta = { version: v, sha256, size: buf.length, updatedBy: wopiUser.email, updatedAt: new Date().toISOString(), file: relFile };
            freshDoc.version = v; freshDoc.sha256 = sha256; freshDoc.size = buf.length; freshDoc.updatedBy = wopiUser.email; freshDoc.updatedAt = meta.updatedAt;
            freshDoc.history.unshift(meta);
            await saveState(fresh);
            return v;
          });
          await audit.append({ actor: wopiUser.email, role: wopiUser.role, action: 'wopi.put_file', resource: docId, ip, details: { version: nextV } });
          json(res, 200, { ItemVersion: String(nextV) });
          return;
        }
      }

      // === Plugin Registry API ===
      if (p === '/api/v1/plugins' && req.method === 'GET') {
        const st = await loadState();
        json(res, 200, { plugins: st.plugins || [] });
        return;
      }

      json(res, 404, { error: 'Endpoint not found' });
    } catch (err) {
      const status = err && err.message === 'Payload too large' ? 413 : (err instanceof SyntaxError ? 400 : 500);
      json(res, status, { error: status === 413 ? 'Payload too large' : (status === 400 ? 'Invalid JSON request body' : 'Internal server error') });
    }
  });

  await new Promise(resolve => server.listen(port, host, resolve));
  const actualPort = server.address().port;
  return { server, port: actualPort, audit, dataDir, close: () => new Promise(r => server.close(r)) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const srv = await createEnterpriseServer();
  console.log(`[OpenDesk Enterprise Server] Running on http://0.0.0.0:${srv.port}/admin (Metrics: /metrics, OpenAPI: /api/v1/openapi.yaml)`);
}
