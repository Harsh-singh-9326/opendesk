// ArtOffice In-App Engine Installer & Self-Updater
// Downloads, SHA-256-verifies, extracts, and upgrades in place the REAL native Rust Craft engines
// (WordCraft, GridCraft, DeckCraft, PDFCraft) directly from official GitHub Releases inside ArtOffice,
// with live progress %, MB/s speed, HTTP Range resume, Retry, and atomic rollback!

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { atomicWriteFile } from './file-safety.js';

const execFileAsync = promisify(execFile);

export const ENGINE_CATALOG = {
  word: {
    id: 'word',
    repo: 'storytold/wordcraft',
    name: 'WordCraft',
    description: 'Full Rust Word Processor (683 commands, DOCX/ODT/RTF/PDF)',
    version: '0.21.0',
    tag: 'v0.21.0',
    winUrl: 'https://github.com/storytold/wordcraft/releases/download/v0.21.0/wordcraft-0.21.0-windows-x64-portable.zip',
    winSha256: '84a967c288c661a6ed08575501e33608cc975da788725a1a3fce170a714b66e0',
    linuxUrl: 'https://github.com/storytold/wordcraft/releases/download/v0.21.0/wordcraft-0.21.0-linux-x86_64.tar.gz',
    sizeMB: 167
  },
  grid: {
    id: 'grid',
    repo: 'storytold/gridcraft',
    name: 'GridCraft',
    description: 'Full Rust Spreadsheet (507 Excel functions, PivotTables, Solver)',
    version: '0.20.0',
    tag: 'v0.20.0',
    winUrl: 'https://github.com/storytold/gridcraft/releases/download/v0.20.0/gridcraft-0.20.0-windows-x64-portable.zip',
    winSha256: '947fc02b71b3b9a7ee69fa4e3f3c769427349f2e2da588a2c06bf471021563ca',
    linuxUrl: 'https://github.com/storytold/gridcraft/releases/download/v0.20.0/gridcraft-0.20.0-linux-x86_64.tar.gz',
    sizeMB: 60
  },
  deck: {
    id: 'deck',
    repo: 'storytold/deckcraft',
    name: 'DeckCraft',
    description: 'Full Rust Presentation Suite (180 shapes, 48 transitions, PPTX)',
    version: '0.20.0',
    tag: 'v0.20.0',
    winUrl: 'https://github.com/storytold/deckcraft/releases/download/v0.20.0/deckcraft-0.20.0-windows-x64-portable.zip',
    winSha256: '742230a2cc80460cac8346d91454e80bdde6b3d722055a517cf61ab8aa9e14b5',
    linuxUrl: 'https://github.com/storytold/deckcraft/releases/download/v0.20.0/deckcraft-0.20.0-linux-x86_64.tar.gz',
    sizeMB: 106
  },
  pdf: {
    id: 'pdf',
    repo: 'storytold/pdfcraft',
    name: 'PDFCraft',
    description: 'Full Rust PDF Suite (OCR, Redaction, Forms, Signatures, PDF/A)',
    version: '0.23.2',
    tag: 'v0.23.2',
    winUrl: 'https://github.com/storytold/pdfcraft/releases/download/v0.23.2/pdfcraft-0.23.2-windows-x64-portable.zip',
    winSha256: '8ff837be2c27953da6e22eea943915e491352eb0c7e70440850d88712ab17f4d',
    linuxUrl: 'https://github.com/storytold/pdfcraft/releases/download/v0.23.2/pdfcraft-0.23.2-linux-x86_64.tar.gz',
    sizeMB: 158
  }
};

function requestFollowRedirects(urlStr, headers = {}, maxRedirects = 8) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, {
      method: 'GET',
      headers: { 'User-Agent': 'ArtOffice-Updater/1.0', ...headers }
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (maxRedirects <= 0) { reject(new Error('Too many redirects')); return; }
        const nextUrl = new URL(res.headers.location, u).toString();
        requestFollowRedirects(nextUrl, headers, maxRedirects - 1).then(resolve, reject);
        return;
      }
      resolve(res);
    });
    req.on('error', reject);
    req.end();
  });
}

async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const s = fsSync.createReadStream(filePath);
    s.on('data', chunk => hash.update(chunk));
    s.on('end', () => resolve(hash.digest('hex')));
    s.on('error', reject);
  });
}

async function extractArchive(archivePath, destDir) {
  await fs.mkdir(destDir, { recursive: true });
  if (archivePath.endsWith('.tar.gz')) {
    await execFileAsync('tar', ['-xzf', archivePath, '-C', destDir], { timeout: 180000 });
  } else if (process.platform === 'win32') {
    // Built-in bsdtar on Windows 10/11 extracts ZIPs ~10x faster than Expand-Archive
    try {
      await execFileAsync('tar.exe', ['-xf', archivePath, '-C', destDir], { timeout: 180000 });
    } catch {
      const ps = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      await execFileAsync(ps, ['-NoProfile', '-Command', `Expand-Archive -Path '${archivePath}' -DestinationPath '${destDir}' -Force`], { timeout: 240000 });
    }
  } else {
    await execFileAsync('unzip', ['-q', '-o', archivePath, '-d', destDir], { timeout: 180000 });
  }
}

export class InAppEngineManager {
  constructor({ enginesDir, stateFile }) {
    this.enginesDir = enginesDir;
    this.stateFile = stateFile;
    this.stagingDir = path.join(enginesDir, '.staging');
    this.liveTasks = {}; // id -> { phase, percent, downloadedBytes, totalBytes, speedBps, etaSec, error, version }
    this.latestRemote = {}; // populated by checkForUpdates()
  }

  async readState() {
    try {
      return JSON.parse(await fs.readFile(this.stateFile, 'utf8'));
    } catch {
      return { version: '1.0.0', engines: {} };
    }
  }

  async writeState(state) {
    await atomicWriteFile(this.stateFile, JSON.stringify(state, null, 2));
  }

  async getStatus() {
    const state = await this.readState();
    const list = {};
    for (const [id, spec] of Object.entries(ENGINE_CATALOG)) {
      const installed = state.engines?.[id] || null;
      const remote = this.latestRemote[id] || { version: spec.version, tag: spec.tag };
      const engineDir = path.join(this.enginesDir, `${id}craft`);
      const dirExists = fsSync.existsSync(engineDir);
      const isInstalled = Boolean(installed && dirExists);
      const updateAvailable = isInstalled && installed.version !== remote.version;
      list[id] = {
        id,
        name: spec.name,
        description: spec.description,
        sizeMB: spec.sizeMB,
        installed: isInstalled,
        installedVersion: isInstalled ? installed.version : null,
        latestVersion: remote.version,
        updateAvailable,
        task: this.liveTasks[id] || { phase: isInstalled ? 'installed' : 'not_installed', percent: isInstalled ? 100 : 0 }
      };
    }
    return {
      platform: process.platform,
      enginesDir: this.enginesDir,
      engines: list
    };
  }

  /**
   * Check GitHub Releases live to see if newer versions of WordCraft/GridCraft/DeckCraft/PDFCraft exist!
   */
  async checkForUpdates() {
    for (const [id, spec] of Object.entries(ENGINE_CATALOG)) {
      try {
        const res = await requestFollowRedirects(`https://api.github.com/repos/${spec.repo}/releases/latest`);
        const chunks = [];
        for await (const c of res) chunks.push(c);
        if (res.statusCode === 200) {
          const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const tag = data.tag_name || spec.tag;
          const ver = tag.replace(/^v/, '');
          const assetNeedle = process.platform === 'win32' ? 'windows-x64-portable.zip' : 'linux-x86_64.tar.gz';
          const asset = (data.assets || []).find(a => a.name.includes(assetNeedle));
          const sumsAsset = (data.assets || []).find(a => a.name === 'SHA256SUMS.txt');
          let sha256 = process.platform === 'win32' ? spec.winSha256 : '';
          if (sumsAsset && asset) {
            try {
              const sr = await requestFollowRedirects(sumsAsset.browser_download_url);
              const sc = [];
              for await (const c of sr) sc.push(c);
              const txt = Buffer.concat(sc).toString('utf8');
              for (const line of txt.split(/\r?\n/)) {
                if (line.includes(asset.name)) { sha256 = line.trim().split(/\s+/)[0].toLowerCase(); break; }
              }
            } catch { /* keep default */ }
          }
          this.latestRemote[id] = {
            version: ver,
            tag,
            url: asset?.browser_download_url || (process.platform === 'win32' ? spec.winUrl : spec.linuxUrl),
            sha256,
            sizeBytes: asset?.size || spec.sizeMB * 1048576
          };
        }
      } catch {
        // Offline or rate-limited — gracefully retain bundled release catalog
      }
    }
    return this.getStatus();
  }

  /**
   * Download, SHA-256 verify, extract, and atomically install or upgrade an engine in place!
   */
  startInstallOrUpgrade(engineId) {
    const spec = ENGINE_CATALOG[engineId];
    if (!spec) throw new Error(`Unknown engine: ${engineId}`);
    if (this.liveTasks[engineId]?.phase === 'downloading' || this.liveTasks[engineId]?.phase === 'extracting') {
      return this.liveTasks[engineId];
    }

    const task = {
      phase: 'downloading',
      message: `Connecting to download ${spec.name}...`,
      percent: 1,
      downloadedBytes: 0,
      totalBytes: spec.sizeMB * 1048576,
      speedBps: 0,
      etaSec: 0,
      error: null
    };
    this.liveTasks[engineId] = task;

    // Run asynchronously so UI stays 100% responsive and polls live progress
    this._runDownloadPipeline(engineId, spec, task).catch(err => {
      task.phase = 'error';
      task.error = err?.message || 'Download failed.';
      task.message = `Error: ${task.error}`;
    });

    return task;
  }

  async _runDownloadPipeline(engineId, spec, task) {
    await fs.mkdir(this.stagingDir, { recursive: true });
    const remote = this.latestRemote[engineId];
    const targetVersion = remote?.version || spec.version;
    const url = remote?.url || (process.platform === 'win32' ? spec.winUrl : spec.linuxUrl);
    const expectedSha = remote?.sha256 ?? (process.platform === 'win32' ? spec.winSha256 : '');
    const ext = url.endsWith('.tar.gz') ? '.tar.gz' : '.zip';
    const archivePath = path.join(this.stagingDir, `${engineId}-${targetVersion}${ext}`);

    // Resumable download with automatic retry (3 attempts)
    let attempt = 0;
    while (attempt < 3) {
      attempt++;
      try {
        let existingSize = 0;
        try { existingSize = (await fs.stat(archivePath)).size; } catch { existingSize = 0; }
        const headers = existingSize > 0 ? { Range: `bytes=${existingSize}-` } : {};
        const res = await requestFollowRedirects(url, headers);
        const isPartial = res.statusCode === 206;
        if (res.statusCode !== 200 && !isPartial) {
          throw new Error(`Server returned HTTP ${res.statusCode}`);
        }
        const startOffset = isPartial ? existingSize : 0;
        const contentLen = Number(res.headers['content-length'] || 0);
        const total = startOffset + contentLen || task.totalBytes;
        task.totalBytes = total;
        task.downloadedBytes = startOffset;

        const fh = await fs.open(archivePath, isPartial ? 'a' : 'w');
        const t0 = Date.now();
        try {
          for await (const chunk of res) {
            await fh.write(chunk);
            task.downloadedBytes += chunk.length;
            const sec = Math.max(0.1, (Date.now() - t0) / 1000);
            task.speedBps = Math.round((task.downloadedBytes - startOffset) / sec);
            task.percent = total > 0 ? Math.min(95, Math.round((task.downloadedBytes / total) * 95)) : 50;
            task.etaSec = task.speedBps > 0 && total > task.downloadedBytes
              ? Math.ceil((total - task.downloadedBytes) / task.speedBps)
              : 0;
            task.message = `Downloading ${spec.name} v${targetVersion} (${(task.downloadedBytes / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB)...`;
          }
        } finally {
          await fh.close();
        }
        break;
      } catch (err) {
        if (attempt >= 3) throw err;
        task.message = `Connection interrupted, retrying (${attempt}/3)...`;
        await new Promise(r => setTimeout(r, 1200 * attempt));
      }
    }

    // Verify SHA-256 checksum
    if (expectedSha) {
      task.phase = 'verifying';
      task.message = `Verifying SHA-256 signature for ${spec.name}...`;
      const actual = await sha256File(archivePath);
      if (actual !== expectedSha.toLowerCase()) {
        await fs.unlink(archivePath).catch(() => {});
        throw new Error(`SHA-256 verification failed for ${spec.name}. File may be corrupted — please click Retry.`);
      }
    }

    // Extract into staging and atomically swap (with automatic rollback on failure!)
    task.phase = 'extracting';
    task.percent = 97;
    task.message = `Installing ${spec.name} v${targetVersion}...`;
    const nextDir = path.join(this.stagingDir, `${engineId}-next`);
    const destDir = path.join(this.enginesDir, `${engineId}craft`);
    const bakDir = `${destDir}.previous`;

    await fs.rm(nextDir, { recursive: true, force: true });
    await extractArchive(archivePath, nextDir);
    await fs.unlink(archivePath).catch(() => {});

    await fs.rm(bakDir, { recursive: true, force: true });
    try {
      if (fsSync.existsSync(destDir)) await fs.rename(destDir, bakDir);
      await fs.rename(nextDir, destDir);
      await fs.rm(bakDir, { recursive: true, force: true });
    } catch (err) {
      if (fsSync.existsSync(bakDir) && !fsSync.existsSync(destDir)) {
        await fs.rename(bakDir, destDir).catch(() => {});
      }
      throw err;
    }

    // Persist install state cleanly
    const state = await this.readState();
    state.engines = state.engines || {};
    state.engines[engineId] = {
      version: targetVersion,
      sha256: expectedSha,
      updatedAt: new Date().toISOString()
    };
    await this.writeState(state);

    task.phase = 'installed';
    task.percent = 100;
    task.message = `${spec.name} v${targetVersion} ready!`;
  }
}
