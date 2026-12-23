// ArtOffice Unified Desktop Local Backend Server
// Binds strictly to 127.0.0.1 with per-session cryptographic token.
// Coordinates atomic file I/O, autosave recovery, version history, local & optional encrypted backup,
// real binary OOXML/PDF engines, Craft Rust bridge, and automatic updates.

import http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { atomicWriteFile, safeReadFile, detectExternalConflict, safeResolveWithin } from '../../../packages/core/file-safety.js';
import { RecoveryManager, VersionHistoryManager } from '../../../packages/core/recovery.js';
import { WorkspaceStore, BUILTIN_TEMPLATES } from '../../../packages/core/workspace-store.js';
import { LocalBackupManager, CloudBackupService, LocalFolderCloudProvider } from '../../../packages/core/backup.js';
import { buildDocxBuffer, parseDocxBuffer, parseTextOrMarkdown, exportDocToPlainText, exportDocToPdfBuffer } from '../../../packages/formats/docx.js';
import { buildXlsxBuffer, parseXlsxBuffer, parseCsvToWorkbook, exportSheetToCsv } from '../../../packages/formats/xlsx.js';
import { buildPptxBuffer, parsePptxBuffer, exportSlideToSvg, exportDeckToPdfBuffer } from '../../../packages/formats/pptx.js';
import {
  inspectPdf, createBlankOrFormPdf, mergePdfs, splitPdf, reorderPdfPages,
  deletePdfPages, rotatePdfPages, extractPdfPages, insertPdfPages, compressPdf,
  convertImageToPdf, annotatePdf, fillPdfForm, protectPdfWithPassword, unlockProtectedPdf
} from '../../../packages/formats/pdf.js';
import { CraftBridge } from '../../../packages/craft-bridge/index.js';
import { InAppEngineManager } from '../../../packages/core/engine-installer.js';
import { AutoUpdater } from '../../../updater/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTOFFICE_ROOT = path.resolve(__dirname, '../../..');
const PROJECT_ROOT = path.resolve(ARTOFFICE_ROOT, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.rten': 'application/octet-stream',
  '.onnx': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff2': 'font/woff2'
};

function isPathInside(rootDir, targetPath) {
  const rel = path.relative(path.resolve(rootDir), path.resolve(targetPath));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function findCraftWebRoot(moduleKey) {
  const folderMap = { word: 'wordcraft', grid: 'gridcraft', deck: 'deckcraft', pdf: 'pdfcraft' };
  const base = path.join(ARTOFFICE_ROOT, 'craft-web', folderMap[moduleKey] || '');
  if (!fsSync.existsSync(base)) return null;
  if (fsSync.existsSync(path.join(base, 'index.html'))) return base;
  try {
    for (const ent of fsSync.readdirSync(base, { withFileTypes: true })) {
      if (ent.isDirectory() && fsSync.existsSync(path.join(base, ent.name, 'index.html'))) {
        return path.join(base, ent.name);
      }
    }
  } catch { /* ignore */ }
  return null;
}

export function detectModuleForExt(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (['.docx', '.txt', '.md', '.html', '.htm', '.rtf'].includes(ext)) return 'word';
  if (['.xlsx', '.csv', '.tsv'].includes(ext)) return 'grid';
  if (['.pptx', '.deckcraft'].includes(ext)) return 'deck';
  if (ext === '.pdf') return 'pdf';
  return null;
}

// Select the serializer before opening the destination. An unknown suffix
// must never turn a user's text file into an OOXML archive.
export async function serializeDocument(moduleType, filePath, doc) {
  const ext = path.extname(filePath).toLowerCase();
  if (moduleType === 'word') {
    if (ext === '.docx') return buildDocxBuffer(doc);
    if (ext === '.txt') return Buffer.from(exportDocToPlainText(doc));
    if (ext === '.pdf') return exportDocToPdfBuffer(doc);
    if (ext === '.html' || ext === '.htm') return Buffer.from(doc.html || '');
  } else if (moduleType === 'grid') {
    if (ext === '.xlsx') return buildXlsxBuffer(doc);
    if (ext === '.csv' || ext === '.tsv') {
      if (doc.sheets.length !== 1 || Object.values(doc.sheets[0].cells || {}).some(cell => cell.f)) {
        throw new Error('Save As XLSX to preserve formulas and multiple sheets, or export the active sheet as CSV.');
      }
      return Buffer.from(exportSheetToCsv(doc, 0, ext === '.tsv' ? '\t' : ','));
    }
  } else if (moduleType === 'deck') {
    if (ext === '.pdf') return exportDeckToPdfBuffer(doc);
    if (ext === '.pptx') return buildPptxBuffer(doc);
  } else if (moduleType === 'pdf' && ext === '.pdf' && doc.base64) {
    return Buffer.from(doc.base64, 'base64');
  }
  throw new Error(`Cannot save ${moduleType} as ${ext || 'a file without an extension'}. Use Save As with a supported format.`);
}

async function readJsonBody(req, maxBytes = 64 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const c of req) {
    total += c.length;
    if (total > maxBytes) throw new Error('Request payload exceeds safe size limit.');
    chunks.push(c);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

export async function createDesktopServer({
  port = 0,
  host = '127.0.0.1',
  dataDir = path.join(os.homedir(), '.artoffice'),
  sandboxRoot = null,
  initialFile = null,
  sessionToken = crypto.randomBytes(24).toString('hex')
} = {}) {
  const productConfig = JSON.parse(await fs.readFile(path.join(ARTOFFICE_ROOT, 'config/product.json'), 'utf8'));
  const store = new WorkspaceStore(dataDir);
  const recovery = new RecoveryManager(dataDir);
  const versions = new VersionHistoryManager(dataDir);
  const backupManager = new LocalBackupManager(path.join(dataDir, 'backups'));
  const enginesDir = fsSync.existsSync(path.join(ARTOFFICE_ROOT, '..', 'engines'))
    ? path.join(ARTOFFICE_ROOT, '..', 'engines')
    : path.join(dataDir, 'engines');
  const craftBridge = new CraftBridge({ projectRoot: PROJECT_ROOT, nativeBinDir: enginesDir });
  const engineManager = new InAppEngineManager({
    enginesDir,
    stateFile: path.join(dataDir, 'engine-install-state.json')
  });
  const craftWebRoots = {
    word: findCraftWebRoot('word'),
    grid: findCraftWebRoot('grid'),
    deck: findCraftWebRoot('deck'),
    pdf: findCraftWebRoot('pdf')
  };

  const enforcePathScope = (fp) => {
    if (!sandboxRoot) return fp;
    const base = path.resolve(sandboxRoot);
    const candidate = path.isAbsolute(fp) ? path.resolve(fp) : path.resolve(base, fp);
    const rel = path.relative(base, candidate);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      return safeResolveWithin(base, path.basename(fp));
    }
    return candidate;
  };

  const openDocumentFromDisk = async (filePath) => {
    const scopedPath = enforcePathScope(filePath);
    const read = await safeReadFile(scopedPath);
    const ext = path.extname(read.path).toLowerCase();
    const title = path.basename(read.path);
    const mod = detectModuleForExt(read.path);
    if (!mod) throw new Error(`Unsupported file extension: ${ext}`);

    let payload;
    if (mod === 'word') {
      if (ext === '.docx') payload = parseDocxBuffer(read.buffer, title);
      else if (ext === '.html' || ext === '.htm') payload = { title, pageSize: 'Letter', orientation: 'portrait', margins: { top: 72, right: 72, bottom: 72, left: 72 }, headerText: '', footerText: '', showPageNumbers: false, html: sanitizeHtml(read.buffer.toString('utf8')) };
      else payload = parseTextOrMarkdown(read.buffer.toString('utf8'), title, ext === '.md');
    } else if (mod === 'grid') {
      if (ext === '.xlsx') payload = parseXlsxBuffer(read.buffer, title);
      else payload = parseCsvToWorkbook(read.buffer.toString('utf8'), title);
    } else if (mod === 'deck') {
      payload = parsePptxBuffer(read.buffer, title);
    } else if (mod === 'pdf') {
      const info = await inspectPdf(read.buffer);
      payload = { title, base64: read.buffer.toString('base64'), ...info };
    }

    await store.recordRecentFile({ filePath: read.path, title, moduleType: mod, bytes: read.bytes });
    return {
      moduleType: mod,
      filePath: read.path,
      title,
      sha256: read.sha256,
      bytes: read.bytes,
      doc: payload
    };
  };

  const saveDocumentToDisk = async ({ filePath, moduleType, doc, expectedSha256 = null }) => {
    const scopedPath = enforcePathScope(filePath);
    if (expectedSha256) {
      const conflict = await detectExternalConflict(scopedPath, expectedSha256);
      if (conflict.conflict) {
        return { conflict: true, message: 'This file was modified outside ArtOffice. Save As a new file or confirm overwrite.' };
      }
    }

    const outBuf = await serializeDocument(moduleType, scopedPath, doc);
    const res = await atomicWriteFile(scopedPath, outBuf);
    await versions.recordVersion(res.path, { title: path.basename(res.path), moduleType, content: outBuf });
    await store.recordRecentFile({ filePath: res.path, title: path.basename(res.path), moduleType, bytes: res.bytes });
    return { saved: true, ...res };
  };

  const server = http.createServer(async (req, res) => {
    try {
      const hostHdr = String(req.headers.host || '').split(':')[0].toLowerCase();
      if (hostHdr && hostHdr !== '127.0.0.1' && hostHdr !== 'localhost' && hostHdr !== '0.0.0.0') {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden: Invalid Host header');
        return;
      }
      const urlObj = new URL(req.url, 'http://127.0.0.1');
      const pathname = decodeURIComponent(urlObj.pathname);

      if (pathname === '/health' && (req.method === 'GET' || req.method === 'HEAD')) {
        sendJson(res, 200, { ok: true, product: productConfig.productName, version: productConfig.version });
        return;
      }

      // Serve real compiled Rust Craft WebAssembly applications under /craft-apps/{word,grid,deck,pdf}/
      if ((req.method === 'GET' || req.method === 'HEAD') && pathname.startsWith('/craft-apps/')) {
        const parts = pathname.replace(/^\/craft-apps\//, '').split('/');
        const modKey = parts[0];
        const appRoot = craftWebRoots[modKey];
        if (!appRoot) { res.writeHead(404); res.end('Craft engine bundle not installed'); return; }
        const relFile = parts.slice(1).join('/') || 'index.html';
        const resolved = path.resolve(appRoot, relFile);
        if (!isPathInside(appRoot, resolved) || !fsSync.existsSync(resolved) || !fsSync.statSync(resolved).isFile()) {
          res.writeHead(404); res.end('Not Found'); return;
        }
        const stat = fsSync.statSync(resolved);
        const ext = path.extname(resolved).toLowerCase();
        const isImmutable = ['.wasm', '.js', '.rten', '.onnx', '.ico'].includes(ext);
        const compressible = ['.wasm', '.js', '.mjs', '.html', '.css', '.json', '.svg'].includes(ext);
        const acceptsGzip = compressible && /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
        const headers = {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': isImmutable ? 'public, max-age=31536000, immutable' : 'no-cache',
          'X-Content-Type-Options': 'nosniff',
          'Vary': 'Accept-Encoding'
        };
        if (acceptsGzip) {
          headers['Content-Encoding'] = 'gzip';
        } else {
          headers['Content-Length'] = stat.size;
        }
        res.writeHead(200, headers);
        if (req.method === 'HEAD') { res.end(); return; }
        const stream = fsSync.createReadStream(resolved);
        if (acceptsGzip) stream.pipe(zlib.createGzip({ level: 4 })).pipe(res);
        else stream.pipe(res);
        return;
      }

      // Static frontend routes
      if ((req.method === 'GET' || req.method === 'HEAD') && !pathname.startsWith('/api/')) {
        let fileTarget = null;
        if (pathname === '/' || pathname === '/index.html') {
          fileTarget = path.join(ARTOFFICE_ROOT, 'apps/desktop/renderer/index.html');
        } else if (pathname.startsWith('/renderer/')) {
          fileTarget = path.join(ARTOFFICE_ROOT, 'apps/desktop', pathname);
        } else if (pathname.startsWith('/packages/')) {
          fileTarget = path.join(ARTOFFICE_ROOT, pathname);
        } else if (pathname.startsWith('/vendor/pdfjs/')) {
          fileTarget = path.join(ARTOFFICE_ROOT, 'node_modules/pdfjs-dist/build', pathname.replace('/vendor/pdfjs/', ''));
        }

        if (fileTarget) {
          const resolved = path.resolve(fileTarget);
          if (!isPathInside(ARTOFFICE_ROOT, resolved)) {
            res.writeHead(403); res.end('Forbidden'); return;
          }
          if (fsSync.existsSync(resolved) && fsSync.statSync(resolved).isFile()) {
            let content = await fs.readFile(resolved);
            const ext = path.extname(resolved).toLowerCase();
            if (resolved.endsWith('index.html')) {
              // Inject per-session token safely for loopback API auth
              content = Buffer.from(
                content.toString('utf8').replace('__ARTOFFICE_SESSION_TOKEN__', sessionToken),
                'utf8'
              );
            }
            res.writeHead(200, {
              'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
              'X-Content-Type-Options': 'nosniff'
            });
            res.end(content);
            return;
          }
        }
        res.writeHead(404); res.end('Not Found'); return;
      }

      // Authenticate all /api/* endpoints against per-session token
      const authHeader = req.headers['x-artoffice-token'];
      if (authHeader !== sessionToken) {
        sendJson(res, 401, { error: 'Unauthorized local API call.' });
        return;
      }

      // === API ROUTER ===
      if (pathname === '/api/bootstrap' && req.method === 'GET') {
        const [settings, recent, snapshots, backups, engineStatus] = await Promise.all([
          store.getSettings(),
          store.getRecentFiles(),
          recovery.listSnapshots(),
          backupManager.listBackups(),
          engineManager.getStatus()
        ]);
        const engines = craftBridge.discoverEngines();
        sendJson(res, 200, {
          product: productConfig,
          settings,
          recent,
          templates: BUILTIN_TEMPLATES,
          recoverySnapshots: snapshots,
          backups,
          engines,
          engineManager: engineStatus,
          craftWebAvailable: {
            word: Boolean(craftWebRoots.word),
            grid: Boolean(craftWebRoots.grid),
            deck: Boolean(craftWebRoots.deck),
            pdf: Boolean(craftWebRoots.pdf)
          },
          initialFile,
          defaultDocumentsDir: sandboxRoot ? path.resolve(sandboxRoot) : path.join(os.homedir(), 'Documents')
        });
        return;
      }

      if (pathname === '/api/engines/status' && req.method === 'GET') {
        sendJson(res, 200, {
          ...(await engineManager.getStatus()),
          discovered: craftBridge.discoverEngines()
        });
        return;
      }

      if (pathname === '/api/engines/check-updates' && req.method === 'POST') {
        sendJson(res, 200, await engineManager.checkForUpdates());
        return;
      }

      if (pathname === '/api/engines/install' && req.method === 'POST') {
        const { ids = ['word', 'grid', 'deck', 'pdf'] } = await readJsonBody(req);
        const started = {};
        for (const id of ids) {
          started[id] = engineManager.startInstallOrUpgrade(id);
        }
        sendJson(res, 200, { started, status: await engineManager.getStatus() });
        return;
      }

      // === ArtOffice Suite Self-Updater (Ed25519 + SHA-256 + Automatic Rollback) ===
      if (pathname === '/api/self-update/check' && req.method === 'POST') {
        const settings = await store.getSettings();
        const channels = JSON.parse(await fs.readFile(path.join(ARTOFFICE_ROOT, 'config/release-channels.json'), 'utf8'));
        const ch = channels.channels[settings.updateChannel || 'stable'] || channels.channels.stable;
        const pubPath = path.join(ARTOFFICE_ROOT, 'config/release-signing-public.pem');
        if (!fsSync.existsSync(pubPath)) {
          sendJson(res, 200, { updateAvailable: false, currentVersion: productConfig.version, availableVersion: productConfig.version, releaseNotes: 'Local development build (no release public key configured).' });
          return;
        }
        const publicKeyPem = await fs.readFile(pubPath, 'utf8');
        const installDir = path.dirname(ARTOFFICE_ROOT);
        const updater = new AutoUpdater({ installDir, manifestUrl: ch.manifestUrl, signatureUrl: ch.signatureUrl, publicKeyPem });
        const result = await updater.checkForUpdates();
        // Compare against running productConfig.version when install-state.json is absent
        const curVer = result.currentVersion === '0.0.0' ? productConfig.version : result.currentVersion;
        const cmp = curVer.split('.').map(Number);
        const avail = String(result.availableVersion).split('.').map(Number);
        let isNewer = false;
        for (let i = 0; i < 3; i++) {
          if ((avail[i] || 0) !== (cmp[i] || 0)) { isNewer = (avail[i] || 0) > (cmp[i] || 0); break; }
        }
        sendJson(res, 200, { ...result, currentVersion: curVer, updateAvailable: isNewer });
        return;
      }

      if (pathname === '/api/self-update/apply' && req.method === 'POST') {
        const settings = await store.getSettings();
        const channels = JSON.parse(await fs.readFile(path.join(ARTOFFICE_ROOT, 'config/release-channels.json'), 'utf8'));
        const ch = channels.channels[settings.updateChannel || 'stable'] || channels.channels.stable;
        const publicKeyPem = await fs.readFile(path.join(ARTOFFICE_ROOT, 'config/release-signing-public.pem'), 'utf8');
        const installDir = path.dirname(ARTOFFICE_ROOT);
        const updater = new AutoUpdater({ installDir, manifestUrl: ch.manifestUrl, signatureUrl: ch.signatureUrl, publicKeyPem });
        const applied = await updater.downloadAndApplyUpdate({ hasUnsavedEditors: false });
        sendJson(res, 200, applied);
        return;
      }

      // === Live Diagnostics & Legal Documents ===
      if (pathname === '/api/diagnostics' && req.method === 'GET') {
        const logPath = path.join(dataDir, 'artoffice.log');
        let logTail = 'No errors recorded.';
        try {
          const lines = (await fs.readFile(logPath, 'utf8')).trim().split(/\r?\n/);
          logTail = lines.slice(-30).join('\n') || 'No errors recorded.';
        } catch { /* no log file yet */ }
        sendJson(res, 200, {
          product: productConfig.productName,
          version: productConfig.version,
          platform: `${process.platform} (${process.arch})`,
          nodeVersion: process.version,
          dataDir,
          installRoot: ARTOFFICE_ROOT,
          enginesDir,
          uptimeSec: Math.round(process.uptime()),
          memoryMB: Math.round(process.memoryUsage().rss / 1048576),
          logTail
        });
        return;
      }

      if (pathname === '/api/legal' && req.method === 'GET') {
        let licenses = '';
        let privacy = '';
        try { licenses = await fs.readFile(path.join(ARTOFFICE_ROOT, 'docs/THIRD_PARTY_LICENSES.md'), 'utf8'); } catch { licenses = 'Dual-licensed MIT OR Apache-2.0.'; }
        try { privacy = await fs.readFile(path.join(ARTOFFICE_ROOT, 'docs/SECURITY_AND_PRIVACY.md'), 'utf8'); } catch { privacy = 'Local-first, zero telemetry, zero ads.'; }
        const terms = [
          'ArtOffice End-User Terms & Conditions (MIT OR Apache-2.0)',
          '==========================================================',
          '',
          '1. License Grant: ArtOffice is free, open-source software dual-licensed under the MIT License and Apache License 2.0. You may use it freely for personal, educational, commercial, and enterprise work with zero subscription fees.',
          '2. Local-First Data Ownership: You retain 100% ownership and control of all documents you create or open. ArtOffice never uploads files without your explicit opt-in consent and never requires an account.',
          '3. Zero Ads, Telemetry, or Mandatory Paid APIs: ArtOffice does not display advertisements, collect usage analytics, or require paid AI/cloud API keys for core office functionality.',
          '4. Software Updates: When you check for or apply updates, ArtOffice verifies cryptographic Ed25519 signatures and SHA-256 checksums before replacing program files and preserves your local documents and settings.',
          '5. Warranty Disclaimer: As provided under the MIT and Apache-2.0 licenses, the software is provided "AS IS" without warranty of any kind. Always keep regular backups of critical documents using the built-in Backup & Recovery tools.',
          '6. Open-Source Attributions: ArtOffice integrates the open-source WordCraft, GridCraft, DeckCraft, and PDFCraft engines (MIT OR Apache-2.0) and excludes all proprietary ArtCraft trademarks.'
        ].join('\n');
        sendJson(res, 200, { terms, privacy, licenses });
        return;
      }

      if (pathname === '/api/craft/launch' && req.method === 'POST') {
        const { moduleType, filePath = null } = await readJsonBody(req);
        const launched = craftBridge.launchNativeApp(moduleType, { filePath });
        sendJson(res, 200, { launched: true, ...launched });
        return;
      }

      if (pathname === '/api/settings' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const updated = await store.updateSettings(body);
        sendJson(res, 200, updated);
        return;
      }

      if (pathname === '/api/recent/pin' && req.method === 'POST') {
        const { filePath } = await readJsonBody(req);
        sendJson(res, 200, { item: await store.togglePin(filePath) });
        return;
      }

      if (pathname === '/api/recent/remove' && req.method === 'POST') {
        const { filePath } = await readJsonBody(req);
        sendJson(res, 200, { recent: await store.removeRecent(filePath) });
        return;
      }

      if (pathname === '/api/file/open-path' && req.method === 'POST') {
        const { filePath } = await readJsonBody(req);
        sendJson(res, 200, await openDocumentFromDisk(filePath));
        return;
      }

      if (pathname === '/api/file/open-upload' && req.method === 'POST') {
        const { fileName, base64 } = await readJsonBody(req);
        const buf = Buffer.from(base64 || '', 'base64');
        const ext = path.extname(fileName || '').toLowerCase();
        const mod = detectModuleForExt(fileName);
        if (!mod) throw new Error(`Unsupported file format: ${ext}`);
        let doc;
        if (mod === 'word') {
          if (ext === '.docx') doc = parseDocxBuffer(buf, fileName);
          else if (ext === '.html' || ext === '.htm') doc = { title: fileName, pageSize: 'Letter', orientation: 'portrait', margins: { top: 72, right: 72, bottom: 72, left: 72 }, headerText: '', footerText: '', showPageNumbers: false, html: sanitizeHtml(buf.toString('utf8')) };
          else doc = parseTextOrMarkdown(buf.toString('utf8'), fileName, ext === '.md');
        } else if (mod === 'grid') {
          doc = ext === '.xlsx' ? parseXlsxBuffer(buf, fileName) : parseCsvToWorkbook(buf.toString('utf8'), fileName);
        } else if (mod === 'deck') {
          doc = parsePptxBuffer(buf, fileName);
        } else if (mod === 'pdf') {
          const info = await inspectPdf(buf);
          doc = { title: fileName, base64: buf.toString('base64'), ...info };
        }
        sendJson(res, 200, { moduleType: mod, title: fileName, filePath: null, doc });
        return;
      }

      if (pathname === '/api/file/save' && req.method === 'POST') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await saveDocumentToDisk(body));
        return;
      }

      if (pathname === '/api/file/versions' && req.method === 'POST') {
        const { filePath } = await readJsonBody(req);
        sendJson(res, 200, { versions: await versions.listVersions(filePath) });
        return;
      }

      // === Recovery Endpoints ===
      if (pathname === '/api/recovery/save' && req.method === 'POST') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await recovery.saveSnapshot(body));
        return;
      }
      if (pathname === '/api/recovery/restore' && req.method === 'POST') {
        const { docId } = await readJsonBody(req);
        sendJson(res, 200, await recovery.restoreSnapshot(docId));
        return;
      }
      if (pathname === '/api/recovery/clear' && req.method === 'POST') {
        const { docId } = await readJsonBody(req);
        await recovery.clearSnapshot(docId);
        sendJson(res, 200, { cleared: true });
        return;
      }

      // === Backup Endpoints ===
      if (pathname === '/api/backup/create' && req.method === 'POST') {
        const { filePaths, label, passphrase } = await readJsonBody(req);
        const existingPaths = (filePaths || []).filter(p => fsSync.existsSync(p));
        const manifest = await backupManager.createBackup(existingPaths, { label, encryptPassphrase: passphrase || null });
        sendJson(res, 200, { manifest });
        return;
      }
      if (pathname === '/api/backup/list' && req.method === 'GET') {
        sendJson(res, 200, { backups: await backupManager.listBackups() });
        return;
      }
      if (pathname === '/api/backup/cloud-test' && req.method === 'POST') {
        const { passphrase, sampleText = 'ArtOffice cloud backup verification payload' } = await readJsonBody(req);
        const provider = new LocalFolderCloudProvider(path.join(dataDir, 'cloud-mirror'));
        const svc = new CloudBackupService({ enabled: true, provider });
        const up = await svc.uploadFile({
          docId: 'verify-doc',
          fileName: 'verify.txt',
          buffer: Buffer.from(sampleText, 'utf8'),
          passphrase,
          explicitConsent: true
        });
        sendJson(res, 200, { result: up, status: svc.getStatus() });
        return;
      }

      // === WordCraft Exports ===
      if (pathname === '/api/word/export-docx' && req.method === 'POST') {
        const doc = await readJsonBody(req);
        const buf = buildDocxBuffer(doc);
        sendJson(res, 200, { base64: buf.toString('base64'), mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
        return;
      }
      if (pathname === '/api/word/export-pdf' && req.method === 'POST') {
        const doc = await readJsonBody(req);
        const buf = await exportDocToPdfBuffer(doc);
        sendJson(res, 200, { base64: buf.toString('base64'), mime: 'application/pdf' });
        return;
      }
      if (pathname === '/api/word/export-txt' && req.method === 'POST') {
        const doc = await readJsonBody(req);
        const txt = exportDocToPlainText(doc);
        sendJson(res, 200, { base64: Buffer.from(txt, 'utf8').toString('base64'), mime: 'text/plain' });
        return;
      }

      // === GridCraft Exports ===
      if (pathname === '/api/grid/export-xlsx' && req.method === 'POST') {
        const wb = await readJsonBody(req);
        const buf = buildXlsxBuffer(wb);
        sendJson(res, 200, { base64: buf.toString('base64'), mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        return;
      }
      if (pathname === '/api/grid/export-csv' && req.method === 'POST') {
        const { workbook, sheetIdx = 0 } = await readJsonBody(req);
        const csv = exportSheetToCsv(workbook, sheetIdx);
        sendJson(res, 200, { base64: Buffer.from(csv, 'utf8').toString('base64'), mime: 'text/csv' });
        return;
      }

      // === DeckCraft Exports ===
      if (pathname === '/api/deck/export-pptx' && req.method === 'POST') {
        const deck = await readJsonBody(req);
        const buf = buildPptxBuffer(deck);
        sendJson(res, 200, { base64: buf.toString('base64'), mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
        return;
      }
      if (pathname === '/api/deck/export-svg' && req.method === 'POST') {
        const { slide } = await readJsonBody(req);
        const svg = exportSlideToSvg(slide);
        sendJson(res, 200, { base64: Buffer.from(svg, 'utf8').toString('base64'), mime: 'image/svg+xml' });
        return;
      }
      if (pathname === '/api/deck/export-pdf' && req.method === 'POST') {
        const deck = await readJsonBody(req);
        const buf = await exportDeckToPdfBuffer(deck);
        sendJson(res, 200, { base64: buf.toString('base64'), mime: 'application/pdf' });
        return;
      }

      // === PDFCraft Operations ===
      if (pathname === '/api/pdf/new' && req.method === 'POST') {
        const opts = await readJsonBody(req);
        const buf = await createBlankOrFormPdf(opts);
        const info = await inspectPdf(buf);
        sendJson(res, 200, { base64: buf.toString('base64'), ...info });
        return;
      }
      if (pathname === '/api/pdf/inspect' && req.method === 'POST') {
        const { base64 } = await readJsonBody(req);
        sendJson(res, 200, await inspectPdf(Buffer.from(base64, 'base64')));
        return;
      }
      if (pathname === '/api/pdf/merge' && req.method === 'POST') {
        const { base64, otherBase64 } = await readJsonBody(req);
        const out = await mergePdfs([Buffer.from(base64, 'base64'), Buffer.from(otherBase64, 'base64')]);
        sendJson(res, 200, { base64: out.toString('base64') });
        return;
      }
      if (pathname === '/api/pdf/extract' && req.method === 'POST') {
        const { base64, pageIndices } = await readJsonBody(req);
        const out = await extractPdfPages(Buffer.from(base64, 'base64'), pageIndices);
        sendJson(res, 200, { base64: out.toString('base64') });
        return;
      }
      if (pathname === '/api/pdf/reorder' && req.method === 'POST') {
        const { base64, newOrder } = await readJsonBody(req);
        const out = await reorderPdfPages(Buffer.from(base64, 'base64'), newOrder);
        sendJson(res, 200, { base64: out.toString('base64') });
        return;
      }
      if (pathname === '/api/pdf/delete' && req.method === 'POST') {
        const { base64, pageIndices } = await readJsonBody(req);
        const out = await deletePdfPages(Buffer.from(base64, 'base64'), pageIndices);
        sendJson(res, 200, { base64: out.toString('base64') });
        return;
      }
      if (pathname === '/api/pdf/rotate' && req.method === 'POST') {
        const { base64, pageIndices, deltaDegrees = 90 } = await readJsonBody(req);
        const out = await rotatePdfPages(Buffer.from(base64, 'base64'), pageIndices, deltaDegrees);
        sendJson(res, 200, { base64: out.toString('base64') });
        return;
      }
      if (pathname === '/api/pdf/insert' && req.method === 'POST') {
        const { base64, insertAtIndex, externalBase64 } = await readJsonBody(req);
        const out = await insertPdfPages(Buffer.from(base64, 'base64'), insertAtIndex, externalBase64 ? Buffer.from(externalBase64, 'base64') : null);
        sendJson(res, 200, { base64: out.toString('base64') });
        return;
      }
      if (pathname === '/api/pdf/compress' && req.method === 'POST') {
        const { base64 } = await readJsonBody(req);
        const out = await compressPdf(Buffer.from(base64, 'base64'));
        sendJson(res, 200, { base64: out.toString('base64') });
        return;
      }
      if (pathname === '/api/pdf/annotate' && req.method === 'POST') {
        const { base64, annotations } = await readJsonBody(req);
        const out = await annotatePdf(Buffer.from(base64, 'base64'), annotations);
        sendJson(res, 200, { base64: out.toString('base64') });
        return;
      }
      if (pathname === '/api/pdf/fill-form' && req.method === 'POST') {
        const { base64, fieldValues, flatten = false } = await readJsonBody(req);
        const out = await fillPdfForm(Buffer.from(base64, 'base64'), fieldValues, { flatten });
        sendJson(res, 200, { base64: out.toString('base64') });
        return;
      }
      if (pathname === '/api/pdf/protect' && req.method === 'POST') {
        const { base64, password } = await readJsonBody(req);
        const out = protectPdfWithPassword(Buffer.from(base64, 'base64'), password);
        sendJson(res, 200, { base64: out.toString('base64') });
        return;
      }
      if (pathname === '/api/pdf/unlock' && req.method === 'POST') {
        const { base64, password } = await readJsonBody(req);
        const out = unlockProtectedPdf(Buffer.from(base64, 'base64'), password);
        sendJson(res, 200, { base64: out.toString('base64') });
        return;
      }
      if (pathname === '/api/pdf/convert-to-pdf' && req.method === 'POST') {
        const { fileName, fileBase64 } = await readJsonBody(req);
        const buf = Buffer.from(fileBase64, 'base64');
        const ext = path.extname(fileName || '').toLowerCase();
        let pdfBuf;
        if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
          pdfBuf = await convertImageToPdf(buf, ext === '.png' ? 'image/png' : 'image/jpeg');
        } else if (ext === '.docx') {
          const parsed = parseDocxBuffer(buf, fileName);
          pdfBuf = await exportDocToPdfBuffer(parsed);
        } else {
          const parsed = parseTextOrMarkdown(buf.toString('utf8'), fileName, ext === '.md');
          pdfBuf = await exportDocToPdfBuffer(parsed);
        }
        sendJson(res, 200, { base64: pdfBuf.toString('base64') });
        return;
      }

      sendJson(res, 404, { error: `Unknown API route: ${pathname}` });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || 'Internal operation error.' });
    }
  });

  server.on('clientError', (_err, socket) => {
    try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch { /* ignore */ }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });

  const addr = server.address();
  return {
    server,
    port: addr.port,
    url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${addr.port}`,
    sessionToken,
    close: () => new Promise(resolve => server.close(resolve))
  };
}

// Direct CLI execution support
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const portArg = Number(process.env.ARTOFFICE_PORT || 47290);
  const openFile = process.argv[2] && !process.argv[2].startsWith('-') ? path.resolve(process.argv[2]) : null;
  const instance = await createDesktopServer({ port: portArg, initialFile: openFile });
  console.log(`ArtOffice Desktop Server running at ${instance.url}`);
}
