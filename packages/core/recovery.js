// ArtOffice Core — Autosave, Crash Recovery & Local Version History
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { atomicWriteFile, ensurePrivateDirSync, sha256Hex } from './file-safety.js';

export class RecoveryManager {
  constructor(baseDataDir) {
    this.recoveryDir = path.join(baseDataDir, 'recovery');
    ensurePrivateDirSync(this.recoveryDir);
  }

  _paths(docId) {
    const safeId = String(docId).replace(/[^a-zA-Z0-9_-]/g, '_');
    return {
      meta: path.join(this.recoveryDir, `${safeId}.meta.json`),
      payload: path.join(this.recoveryDir, `${safeId}.snapshot`)
    };
  }

  /**
   * Persist an atomic recovery snapshot for an open unsaved/dirty document.
   */
  async saveSnapshot({ docId, moduleType, title, originalPath = null, format = 'json', content }) {
    ensurePrivateDirSync(this.recoveryDir);
    const { meta, payload } = this._paths(docId);
    const buf = Buffer.isBuffer(content)
      ? content
      : Buffer.from(typeof content === 'string' ? content : JSON.stringify(content), 'utf8');

    const writeResult = await atomicWriteFile(payload, buf, { mode: 0o600 });
    const metaObj = {
      docId,
      moduleType,
      title: title || 'Untitled',
      originalPath,
      format,
      bytes: writeResult.bytes,
      sha256: writeResult.sha256,
      savedAt: new Date().toISOString(),
      pid: process.pid
    };
    await atomicWriteFile(meta, JSON.stringify(metaObj, null, 2), { mode: 0o600 });
    return metaObj;
  }

  /**
   * List all available recovery snapshots (e.g. after unexpected closure).
   */
  async listSnapshots() {
    ensurePrivateDirSync(this.recoveryDir);
    const entries = await fs.readdir(this.recoveryDir);
    const results = [];
    for (const file of entries) {
      if (!file.endsWith('.meta.json')) continue;
      try {
        const raw = await fs.readFile(path.join(this.recoveryDir, file), 'utf8');
        const meta = JSON.parse(raw);
        const { payload } = this._paths(meta.docId);
        const data = await fs.readFile(payload);
        if (sha256Hex(data) === meta.sha256) {
          results.push({ ...meta, verified: true });
        }
      } catch {
        // Ignore damaged/incomplete temp entries safely
      }
    }
    return results.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  /**
   * Restore snapshot payload and verify integrity checksum.
   */
  async restoreSnapshot(docId) {
    const { meta, payload } = this._paths(docId);
    const metaObj = JSON.parse(await fs.readFile(meta, 'utf8'));
    const data = await fs.readFile(payload);
    const actualHash = sha256Hex(data);
    if (actualHash !== metaObj.sha256) {
      throw new Error('Recovery snapshot checksum mismatch: file may be corrupted.');
    }
    return {
      meta: metaObj,
      content: metaObj.format === 'binary' ? data : data.toString('utf8')
    };
  }

  /**
   * Remove recovery snapshot after a clean save or user dismissal.
   */
  async clearSnapshot(docId) {
    const { meta, payload } = this._paths(docId);
    await Promise.all([
      fs.unlink(meta).catch(() => {}),
      fs.unlink(payload).catch(() => {})
    ]);
  }
}

/**
 * Local immutable document version history (SHA-256 deduplicated).
 */
export class VersionHistoryManager {
  constructor(baseDataDir, maxVersionsPerDoc = 20) {
    this.versionsDir = path.join(baseDataDir, 'versions');
    this.maxVersionsPerDoc = maxVersionsPerDoc;
    ensurePrivateDirSync(this.versionsDir);
  }

  _docDir(docKey) {
    const hash = crypto.createHash('sha256').update(String(docKey)).digest('hex').slice(0, 24);
    const dir = path.join(this.versionsDir, hash);
    ensurePrivateDirSync(dir);
    return dir;
  }

  async recordVersion(docKey, { title, moduleType, content, note = '' }) {
    const dir = this._docDir(docKey);
    const indexPath = path.join(dir, 'index.json');
    let index = [];
    try {
      index = JSON.parse(await fs.readFile(indexPath, 'utf8'));
    } catch { index = []; }

    const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const hash = sha256Hex(buf);
    if (index.length > 0 && index[0].sha256 === hash) {
      return { deduplicated: true, version: index[0] };
    }

    const versionId = `v-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    await atomicWriteFile(path.join(dir, `${versionId}.bin`), buf, { mode: 0o600 });

    const entry = {
      versionId,
      title,
      moduleType,
      note,
      bytes: buf.length,
      sha256: hash,
      createdAt: new Date().toISOString()
    };
    index.unshift(entry);

    // Prune oldest versions beyond retention cap
    while (index.length > this.maxVersionsPerDoc) {
      const removed = index.pop();
      await fs.unlink(path.join(dir, `${removed.versionId}.bin`)).catch(() => {});
    }

    await atomicWriteFile(indexPath, JSON.stringify(index, null, 2), { mode: 0o600 });
    return { deduplicated: false, version: entry };
  }

  async listVersions(docKey) {
    const dir = this._docDir(docKey);
    try {
      return JSON.parse(await fs.readFile(path.join(dir, 'index.json'), 'utf8'));
    } catch {
      return [];
    }
  }

  async getVersionContent(docKey, versionId) {
    const dir = this._docDir(docKey);
    const safeId = String(versionId).replace(/[^a-zA-Z0-9_-]/g, '');
    return fs.readFile(path.join(dir, `${safeId}.bin`));
  }
}
