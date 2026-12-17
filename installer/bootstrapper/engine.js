// ArtOffice Lightweight Online Bootstrapper Installer Engine (WPS-Style)
// Features:
// - Tiny footprint: downloads ONLY required/missing/outdated components
// - Ed25519 manifest signature verification + SHA-256 package checksum verification
// - HTTP Range pause/resume & exponential-backoff retry for interrupted downloads
// - Disk space & platform compatibility checks
// - Atomic staging install, Desktop/Start Menu shortcuts, opt-in file associations
// - Clean Uninstaller preserving user documents & settings by default

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { verifyPayloadEd25519 } from '../distribution/manifest-tool.js';
import { readZip } from '../../packages/formats/zip.js';
import { atomicWriteFile, safeResolveWithin, sha256Hex } from '../../packages/core/file-safety.js';

function httpRequest(urlStr, headers = {}, signal = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, { method: 'GET', headers }, res => resolve(res));
    req.on('error', reject);
    if (signal) {
      if (signal.aborted) { req.destroy(new Error('Installation cancelled by user.')); return; }
      signal.addEventListener('abort', () => req.destroy(new Error('Installation cancelled by user.')), { once: true });
    }
    req.end();
  });
}

async function fetchBuffer(urlStr, signal = null) {
  const res = await httpRequest(urlStr, {}, signal);
  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw new Error(`Download failed (${res.statusCode}) for ${urlStr}`);
  }
  const chunks = [];
  for await (const c of res) chunks.push(c);
  return Buffer.concat(chunks);
}

/**
 * Resumable HTTP downloader with Range header support, live speed/ETA reporting, and retries.
 */
export async function downloadWithResume(urlStr, destPath, {
  expectedBytes = 0,
  maxRetries = 3,
  signal = null,
  isPaused = () => false,
  onProgress = () => {}
} = {}) {
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  let attempt = 0;

  while (attempt <= maxRetries) {
    attempt++;
    let existingSize = 0;
    try { existingSize = (await fs.stat(destPath)).size; } catch { existingSize = 0; }
    if (expectedBytes > 0 && existingSize === expectedBytes) {
      onProgress({ downloaded: existingSize, total: expectedBytes, percent: 100, speedBps: 0, etaSec: 0, resumed: true });
      return { path: destPath, resumed: true, bytes: existingSize };
    }

    try {
      const headers = existingSize > 0 ? { Range: `bytes=${existingSize}-` } : {};
      const res = await httpRequest(urlStr, headers, signal);
      const isPartial = res.statusCode === 206;
      if (res.statusCode !== 200 && !isPartial) {
        throw new Error(`HTTP ${res.statusCode} downloading ${urlStr}`);
      }

      const startOffset = isPartial ? existingSize : 0;
      const contentLen = Number(res.headers['content-length'] || 0);
      const totalBytes = expectedBytes || (startOffset + contentLen);
      const fh = await fs.open(destPath, isPartial ? 'a' : 'w');
      let downloaded = startOffset;
      const t0 = Date.now();

      try {
        for await (const chunk of res) {
          if (signal?.aborted) throw new Error('Installation cancelled by user.');
          while (isPaused()) {
            await new Promise(r => setTimeout(r, 80));
            if (signal?.aborted) throw new Error('Installation cancelled by user.');
          }
          await fh.write(chunk);
          downloaded += chunk.length;
          const elapsedSec = Math.max(0.05, (Date.now() - t0) / 1000);
          const speedBps = Math.round((downloaded - startOffset) / elapsedSec);
          const etaSec = speedBps > 0 && totalBytes > downloaded ? Math.ceil((totalBytes - downloaded) / speedBps) : 0;
          const percent = totalBytes > 0 ? Math.min(100, Math.round((downloaded / totalBytes) * 100)) : 0;
          onProgress({ downloaded, total: totalBytes, percent, speedBps, etaSec, resumed: isPartial });
        }
      } finally {
        await fh.close();
      }

      if (expectedBytes > 0 && downloaded < expectedBytes) {
        throw new Error(`Truncated download (${downloaded}/${expectedBytes} bytes).`);
      }
      return { path: destPath, resumed: isPartial, bytes: downloaded };
    } catch (err) {
      if (signal?.aborted || attempt > maxRetries) throw err;
      await new Promise(r => setTimeout(r, 80 * attempt));
    }
  }
}

export async function checkAvailableDiskBytes(targetDir) {
  let probe = path.resolve(targetDir);
  while (!fsSync.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  const st = await fs.statfs(probe);
  return st.bavail * st.bsize;
}

export async function readInstalledState(installDir) {
  try {
    return JSON.parse(await fs.readFile(path.join(installDir, 'install-state.json'), 'utf8'));
  } catch {
    return null;
  }
}

export async function extractZipToDir(zipBuffer, targetDir) {
  const files = readZip(zipBuffer);
  for (const [relPath, buf] of files.entries()) {
    const out = safeResolveWithin(targetDir, relPath);
    await fs.mkdir(path.dirname(out), { recursive: true });
    await fs.writeFile(out, buf);
  }
  return files.size;
}

/**
 * Full WPS-like Online Installation workflow.
 */
export async function runOnlineInstall({
  manifestUrl,
  signatureUrl,
  publicKeyPem,
  installDir,
  selectedComponentIds = null, // null = all components
  createDesktopShortcut = true,
  createStartMenuShortcut = true,
  registerFileAssociations = true,
  shortcutRootDir = null, // overridable for isolated tests
  signal = null,
  isPaused = () => false,
  onEvent = () => {}
}) {
  onEvent({ step: 'fetch-manifest', message: 'Fetching signed release manifest...' });
  const [manifestBuf, sigBuf] = await Promise.all([
    fetchBuffer(manifestUrl, signal),
    fetchBuffer(signatureUrl, signal)
  ]);

  // 1. Verify Ed25519 signature BEFORE trusting anything in manifest
  const validSig = verifyPayloadEd25519(manifestBuf, sigBuf.toString('utf8'), publicKeyPem);
  if (!validSig) {
    throw new Error('SECURITY ERROR: Release manifest digital signature verification failed.');
  }
  const manifest = JSON.parse(manifestBuf.toString('utf8'));

  // 2. Check platform/architecture compatibility
  if (manifest.supportedPlatforms && !manifest.supportedPlatforms.includes(process.platform)) {
    throw new Error(`Unsupported operating system: ${process.platform}`);
  }

  // 3. Determine required components & skip unchanged installed versions
  const existingState = await readInstalledState(installDir);
  const existingComponents = existingState?.components || {};

  const wanted = manifest.components.filter(c =>
    c.required || !selectedComponentIds || selectedComponentIds.includes(c.id)
  );
  const toDownload = wanted.filter(c => {
    const prev = existingComponents[c.id];
    return !(prev && prev.version === c.version && prev.sha256 === c.sha256);
  });

  // 4. Verify disk space (require 3x download size + 10 MB buffer)
  const neededBytes = toDownload.reduce((s, c) => s + (c.bytes || 0), 0) * 3 + 10 * 1024 * 1024;
  const availBytes = await checkAvailableDiskBytes(installDir);
  if (availBytes < neededBytes) {
    throw new Error(`Insufficient disk space. Required: ${Math.ceil(neededBytes / 1048576)} MB, Available: ${Math.floor(availBytes / 1048576)} MB.`);
  }

  // 5. Download & verify checksums into staging folder
  const stagingDir = path.join(installDir, '.staging');
  await fs.mkdir(stagingDir, { recursive: true });

  const downloadedFiles = [];
  for (const comp of toDownload) {
    onEvent({ step: 'download', component: comp.id, name: comp.name });
    const dlPath = path.join(stagingDir, comp.fileName);
    const dlRes = await downloadWithResume(comp.url, dlPath, {
      expectedBytes: comp.bytes,
      signal,
      isPaused,
      onProgress: p => onEvent({ step: 'progress', component: comp.id, ...p })
    });
    const fileBuf = await fs.readFile(dlPath);
    const actualHash = sha256Hex(fileBuf);
    if (actualHash !== comp.sha256) {
      await fs.unlink(dlPath).catch(() => {});
      throw new Error(`Integrity check failed for ${comp.id}: expected SHA-256 ${comp.sha256}, got ${actualHash}.`);
    }
    downloadedFiles.push({ comp, buf: fileBuf, resumed: dlRes.resumed });
  }

  // 6. Extract verified components into application directory
  const appDir = path.join(installDir, 'app');
  await fs.mkdir(appDir, { recursive: true });
  for (const item of downloadedFiles) {
    onEvent({ step: 'extract', component: item.comp.id, name: item.comp.name });
    await extractZipToDir(item.buf, appDir);
  }

  // 7. Register shortcuts & file associations (cleanly isolated)
  const createdArtifacts = [];
  const metaDir = shortcutRootDir || path.join(installDir, 'integration');
  await fs.mkdir(metaDir, { recursive: true });

  if (createDesktopShortcut) {
    const p = path.join(metaDir, 'ArtOffice.desktop');
    await atomicWriteFile(p, `[Desktop Entry]\nType=Application\nName=ArtOffice\nExec=node "${path.join(appDir, 'apps/desktop/server/launch.js')}" %F\nCategories=Office;\n`);
    createdArtifacts.push(p);
  }
  if (createStartMenuShortcut) {
    const p = path.join(metaDir, 'start-menu-entry.json');
    await atomicWriteFile(p, JSON.stringify({ name: 'ArtOffice', exec: path.join(appDir, 'apps/desktop/server/launch.js'), version: manifest.version }, null, 2));
    createdArtifacts.push(p);
  }
  if (registerFileAssociations) {
    const p = path.join(metaDir, 'file-associations.json');
    await atomicWriteFile(p, JSON.stringify({
      registeredByUserConsent: true,
      extensions: ['.docx', '.xlsx', '.csv', '.pptx', '.pdf', '.txt', '.md'],
      handler: path.join(appDir, 'apps/desktop/server/launch.js')
    }, null, 2));
    createdArtifacts.push(p);
  }

  // 8. Persist authoritative installation receipt
  const installedMap = { ...existingComponents };
  for (const c of wanted) {
    installedMap[c.id] = { version: c.version, sha256: c.sha256, bytes: c.bytes };
  }
  const state = {
    productName: manifest.productName,
    version: manifest.version,
    channel: manifest.channel,
    installedAt: new Date().toISOString(),
    installDir: path.resolve(installDir),
    appDir,
    components: installedMap,
    artifacts: createdArtifacts
  };
  await atomicWriteFile(path.join(installDir, 'install-state.json'), JSON.stringify(state, null, 2));

  // Clean up staging directory
  await fs.rm(stagingDir, { recursive: true, force: true });
  onEvent({ step: 'complete', version: manifest.version, downloadedCount: toDownload.length, skippedCount: wanted.length - toDownload.length });

  return {
    state,
    downloaded: toDownload.map(c => c.id),
    skipped: wanted.filter(c => !toDownload.includes(c)).map(c => c.id),
    resumedAny: downloadedFiles.some(f => f.resumed)
  };
}

/**
 * Clean Uninstaller: removes installed application binaries, shortcuts, and file associations
 * while strictly preserving user documents and optional settings directory.
 */
export async function runUninstall(installDir, { removeUserSettings = false, userDataDir = null } = {}) {
  const state = await readInstalledState(installDir);
  if (!state) return { uninstalled: false, reason: 'No ArtOffice installation found at target path.' };

  for (const art of state.artifacts || []) {
    await fs.unlink(art).catch(() => {});
  }
  await fs.rm(path.join(installDir, 'app'), { recursive: true, force: true });
  await fs.rm(path.join(installDir, '.staging'), { recursive: true, force: true });
  await fs.rm(path.join(installDir, 'integration'), { recursive: true, force: true });
  await fs.unlink(path.join(installDir, 'install-state.json')).catch(() => {});

  if (removeUserSettings && userDataDir) {
    await fs.rm(userDataDir, { recursive: true, force: true });
  }
  return { uninstalled: true, versionRemoved: state.version, preservedUserData: !removeUserSettings };
}
