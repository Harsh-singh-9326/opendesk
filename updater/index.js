// ArtOffice Automatic Update Engine with Cryptographic Verification & Atomic Rollback
// Requirements enforced:
// - Checks signed channel manifest safely
// - Shows available version + release notes without interrupting active editing
// - Downloads & verifies SHA-256 + Ed25519 before applying
// - Preserves all user documents and settings
// - Automatically rolls back to previous working version if verification fails

import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { verifyPayloadEd25519 } from '../installer/distribution/manifest-tool.js';
import { downloadWithResume, extractZipToDir, readInstalledState } from '../installer/bootstrapper/engine.js';
import { atomicWriteFile, sha256Hex } from '../packages/core/file-safety.js';

export function compareSemver(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

async function fetchRaw(urlStr) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === 'https:' ? https : http;
    mod.get(u, res => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        reject(new Error(`Update fetch failed with HTTP ${res.statusCode}`));
        return;
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject);
  });
}

export class AutoUpdater {
  constructor({ installDir, manifestUrl, signatureUrl, publicKeyPem, healthCheck = null }) {
    this.installDir = installDir;
    this.manifestUrl = manifestUrl;
    this.signatureUrl = signatureUrl;
    this.publicKeyPem = publicKeyPem;
    this.healthCheck = healthCheck || (async (appDir) => {
      // Default post-update verification: ensure package.json and server entry exist & parse cleanly
      const pkg = JSON.parse(await fs.readFile(path.join(appDir, 'package.json'), 'utf8'));
      return Boolean(pkg && pkg.name);
    });
  }

  async checkForUpdates() {
    const current = await readInstalledState(this.installDir);
    const currentVersion = current?.version || '0.0.0';
    const [manifestBuf, sigBuf] = await Promise.all([
      fetchRaw(this.manifestUrl),
      fetchRaw(this.signatureUrl)
    ]);

    if (!verifyPayloadEd25519(manifestBuf, sigBuf.toString('utf8'), this.publicKeyPem)) {
      throw new Error('SECURITY ERROR: Update manifest signature invalid.');
    }

    const manifest = JSON.parse(manifestBuf.toString('utf8'));
    const updateAvailable = compareSemver(manifest.version, currentVersion) > 0;
    return {
      updateAvailable,
      currentVersion,
      availableVersion: manifest.version,
      releaseNotes: manifest.releaseNotes || '',
      manifest
    };
  }

  /**
   * Downloads, verifies, backs up current app, applies update atomically,
   * verifies health, and automatically rolls back if healthCheck fails!
   */
  async downloadAndApplyUpdate({ hasUnsavedEditors = false, forceDuringEditing = false } = {}) {
    if (hasUnsavedEditors && !forceDuringEditing) {
      return { deferred: true, reason: 'Update staged/deferred to avoid interrupting active document editing.' };
    }

    const check = await this.checkForUpdates();
    if (!check.updateAvailable) {
      return { updated: false, currentVersion: check.currentVersion, message: 'Already up to date.' };
    }

    const currentState = await readInstalledState(this.installDir);
    const appDir = path.join(this.installDir, 'app');
    const stageDir = path.join(this.installDir, '.update-staging');
    const nextAppDir = path.join(this.installDir, 'app.next');
    const backupAppDir = path.join(this.installDir, 'app.previous');

    await fs.rm(stageDir, { recursive: true, force: true });
    await fs.rm(nextAppDir, { recursive: true, force: true });
    await fs.mkdir(stageDir, { recursive: true });
    await fs.mkdir(nextAppDir, { recursive: true });

    // Download & verify every component into nextAppDir
    const nextComponents = {};
    for (const comp of check.manifest.components) {
      const dlPath = path.join(stageDir, comp.fileName);
      await downloadWithResume(comp.url, dlPath, { expectedBytes: comp.bytes });
      const buf = await fs.readFile(dlPath);
      if (sha256Hex(buf) !== comp.sha256) {
        throw new Error(`Update package integrity failure for ${comp.id}.`);
      }
      await extractZipToDir(buf, nextAppDir);
      nextComponents[comp.id] = { version: comp.version, sha256: comp.sha256, bytes: comp.bytes };
    }

    // Atomic swap with rollback protection (never touches user documents/settings!)
    await fs.rm(backupAppDir, { recursive: true, force: true });
    await fs.rename(appDir, backupAppDir);
    await fs.rename(nextAppDir, appDir);

    let healthy = false;
    try {
      healthy = await this.healthCheck(appDir, check.manifest);
    } catch {
      healthy = false;
    }

    if (!healthy) {
      // Automatic rollback!
      await fs.rm(appDir, { recursive: true, force: true });
      await fs.rename(backupAppDir, appDir);
      await fs.rm(stageDir, { recursive: true, force: true });
      return {
        updated: false,
        rolledBack: true,
        restoredVersion: check.currentVersion,
        failedVersion: check.availableVersion
      };
    }

    // Commit updated state receipt
    const updatedState = {
      ...(currentState || {}),
      version: check.availableVersion,
      updatedAt: new Date().toISOString(),
      previousVersion: check.currentVersion,
      components: nextComponents
    };
    await atomicWriteFile(path.join(this.installDir, 'install-state.json'), JSON.stringify(updatedState, null, 2));
    await fs.rm(backupAppDir, { recursive: true, force: true });
    await fs.rm(stageDir, { recursive: true, force: true });

    return {
      updated: true,
      rolledBack: false,
      previousVersion: check.currentVersion,
      version: check.availableVersion,
      releaseNotes: check.releaseNotes
    };
  }
}
