// ArtOffice Distribution Tooling — Signed Manifest Generator (Ed25519 + SHA-256)
// Builds versioned component packages ready for static CDN hosting (Cloudflare R2, B2, GitHub Releases, NGINX).

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import { createZip } from '../../packages/formats/zip.js';
import { atomicWriteFile, sha256Hex } from '../../packages/core/file-safety.js';

export function generateSigningKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' })
  };
}

export function signPayloadEd25519(buffer, privateKeyPem) {
  const sig = crypto.sign(null, Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer), privateKeyPem);
  return sig.toString('base64');
}

export function verifyPayloadEd25519(buffer, signatureBase64, publicKeyPem) {
  try {
    return crypto.verify(
      null,
      Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer),
      publicKeyPem,
      Buffer.from(String(signatureBase64 || '').trim(), 'base64')
    );
  } catch {
    return false;
  }
}

async function collectFilesRecursive(rootDir, relPrefix = '') {
  const entries = [];
  const items = await fs.readdir(rootDir, { withFileTypes: true });
  for (const item of items) {
    if (item.name === 'node_modules' || item.name === '.git' || item.name.startsWith('.')) continue;
    const full = path.join(rootDir, item.name);
    const rel = relPrefix ? `${relPrefix}/${item.name}` : item.name;
    if (item.isDirectory()) {
      entries.push(...(await collectFilesRecursive(full, rel)));
    } else if (item.isFile()) {
      entries.push({ name: rel, data: await fs.readFile(full) });
    }
  }
  return entries;
}

/**
 * Package ArtOffice into modular versioned ZIP components + signed manifest.json.
 */
export async function buildSignedDistribution({
  artofficeRoot,
  outputDir,
  version = '1.0.0',
  channel = 'stable',
  releaseNotes = 'Initial ArtOffice unified release.',
  baseUrl = 'https://releases.artoffice.example.org',
  privateKeyPem,
  publicKeyPem
}) {
  const pkgDir = path.join(outputDir, 'packages', version);
  const chanDir = path.join(outputDir, 'channels', channel);
  await fs.mkdir(pkgDir, { recursive: true });
  await fs.mkdir(chanDir, { recursive: true });

  const componentSpecs = [
    { id: 'core-shell', name: 'ArtOffice Core Shell & Design System', required: true, dirs: ['config', 'packages/design-system', 'packages/core', 'packages/craft-bridge', 'apps/desktop', 'updater'] },
    { id: 'formats-engine', name: 'Document Compatibility Engines (DOCX/XLSX/PPTX/PDF)', required: true, dirs: ['packages/formats'] },
    { id: 'editor-word', name: 'WordCraft Document Editor', required: false, dirs: ['packages/editor-word'] },
    { id: 'editor-grid', name: 'GridCraft Spreadsheet Editor', required: false, dirs: ['packages/editor-grid'] },
    { id: 'editor-deck', name: 'DeckCraft Presentation Editor', required: false, dirs: ['packages/editor-deck'] },
    { id: 'editor-pdf', name: 'PDFCraft PDF Workspace', required: false, dirs: ['packages/editor-pdf'] }
  ];

  const components = [];
  for (const spec of componentSpecs) {
    const zipEntries = [];
    for (const relDir of spec.dirs) {
      const absDir = path.join(artofficeRoot, relDir);
      zipEntries.push(...(await collectFilesRecursive(absDir, relDir)));
    }
    if (spec.id === 'core-shell') {
      zipEntries.push({ name: 'package.json', data: await fs.readFile(path.join(artofficeRoot, 'package.json')) });
    }
    const zipBuf = createZip(zipEntries);
    const fileName = `${spec.id}-${version}.zip`;
    await atomicWriteFile(path.join(pkgDir, fileName), zipBuf);

    components.push({
      id: spec.id,
      name: spec.name,
      version,
      required: spec.required,
      fileName,
      url: `${baseUrl.replace(/\/$/, '')}/packages/${version}/${fileName}`,
      bytes: zipBuf.length,
      sha256: sha256Hex(zipBuf)
    });
  }

  const manifest = {
    schemaVersion: 1,
    productName: 'ArtOffice',
    version,
    channel,
    releasedAt: new Date().toISOString(),
    releaseNotes,
    minNodeVersion: '20.0.0',
    supportedPlatforms: ['win32', 'linux', 'darwin'],
    supportedArchs: ['x64', 'arm64'],
    components
  };

  const manifestJson = JSON.stringify(manifest, null, 2);
  const signature = signPayloadEd25519(Buffer.from(manifestJson, 'utf8'), privateKeyPem);

  await atomicWriteFile(path.join(chanDir, 'manifest.json'), manifestJson);
  await atomicWriteFile(path.join(chanDir, 'manifest.json.sig'), signature);
  if (publicKeyPem) {
    await atomicWriteFile(path.join(outputDir, 'release-signing-public.pem'), publicKeyPem);
  }

  return { manifest, signature, manifestPath: path.join(chanDir, 'manifest.json') };
}

/**
 * HTTP Range-capable static distribution server for local QA and automated E2E tests.
 * Supports fault injection (e.g. drop connection mid-stream once to test HTTP Range resume!).
 */
export async function createDistributionServer(distDir, { faultInjectDropOnce = false, corruptPackageId = null } = {}) {
  let droppedOnce = false;
  const server = http.createServer(async (req, res) => {
    try {
      const cleanRel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname).replace(/^\/+/, '');
      const fullPath = path.resolve(distDir, cleanRel);
      if (!fullPath.startsWith(path.resolve(distDir))) {
        res.writeHead(403); res.end('Forbidden'); return;
      }
      let data = await fs.readFile(fullPath);
      if (corruptPackageId && cleanRel.includes(corruptPackageId) && cleanRel.endsWith('.zip')) {
        data = Buffer.from(data);
        data[data.length - 1] ^= 0xff; // Flip last byte to simulate package tampering/corruption
      }

      const rangeHeader = req.headers.range;
      if (rangeHeader && /^bytes=\d+-$/.test(rangeHeader)) {
        const start = Number(rangeHeader.replace('bytes=', '').replace('-', ''));
        if (start >= data.length) {
          res.writeHead(416, { 'Content-Range': `bytes */${data.length}` });
          res.end();
          return;
        }
        const slice = data.subarray(start);
        res.writeHead(206, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': slice.length,
          'Content-Range': `bytes ${start}-${data.length - 1}/${data.length}`,
          'Accept-Ranges': 'bytes'
        });
        res.end(slice);
        return;
      }

      res.writeHead(200, {
        'Content-Type': cleanRel.endsWith('.json') ? 'application/json' : 'application/octet-stream',
        'Content-Length': data.length,
        'Accept-Ranges': 'bytes'
      });

      // Fault injection: abort mid-download on first ZIP transfer to verify resume logic
      if (faultInjectDropOnce && !droppedOnce && cleanRel.endsWith('.zip') && data.length > 64) {
        droppedOnce = true;
        const half = Math.floor(data.length / 2);
        res.write(data.subarray(0, half));
        setTimeout(() => req.socket.destroy(), 10);
        return;
      }
      res.end(data);
    } catch {
      res.writeHead(404); res.end('Not Found');
    }
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    server,
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise(resolve => server.close(resolve))
  };
}
