// Tamper-Evident SHA-256 Hash-Chained Audit Log (JSONL)
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import crypto from 'node:crypto';

const GENESIS_HASH = '0'.repeat(64);

export class AuditLog {
  constructor(filePath) {
    this.filePath = filePath;
    this.lastHash = GENESIS_HASH;
    this._loaded = false;
    this._queue = Promise.resolve();
  }

  async _ensureLoaded() {
    if (this._loaded) return;
    if (fsSync.existsSync(this.filePath)) {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const lines = raw.split('\n').filter(Boolean);
      if (lines.length > 0) {
        try {
          const last = JSON.parse(lines[lines.length - 1]);
          if (last.entryHash) this.lastHash = last.entryHash;
        } catch {}
      }
    }
    this._loaded = true;
  }

  _hashEntry(payload) {
    return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  append({ actor, role, action, resource, status = 'ok', ip = '', details = {} }) {
    const run = this._queue.then(async () => {
      await this._ensureLoaded();
      const core = {
        timestamp: new Date().toISOString(),
        actor: actor || 'anonymous',
        role: role || 'none',
        action,
        resource: resource || '',
        status,
        ip,
        details,
        prevHash: this.lastHash
      };
      const entryHash = this._hashEntry(core);
      const record = { ...core, entryHash };
      await fs.appendFile(this.filePath, JSON.stringify(record) + '\n', 'utf8');
      this.lastHash = entryHash;
      return record;
    });
    this._queue = run.catch(() => {});
    return run;
  }

  async list(limit = 100) {
    if (!fsSync.existsSync(this.filePath)) return [];
    const raw = await fs.readFile(this.filePath, 'utf8');
    const lines = raw.split('\n').filter(Boolean);
    return lines.slice(-limit).reverse().map(l => JSON.parse(l));
  }

  async verifyChain() {
    if (!fsSync.existsSync(this.filePath)) return { valid: true, entries: 0, headHash: GENESIS_HASH };
    const raw = await fs.readFile(this.filePath, 'utf8');
    const lines = raw.split('\n').filter(Boolean);
    let expectedPrev = GENESIS_HASH;
    for (let i = 0; i < lines.length; i++) {
      let rec;
      try { rec = JSON.parse(lines[i]); } catch { return { valid: false, brokenAt: i, reason: 'Corrupt JSON' }; }
      if (rec.prevHash !== expectedPrev) {
        return { valid: false, brokenAt: i, reason: 'Broken prevHash link', entries: lines.length };
      }
      const { entryHash, ...core } = rec;
      const calc = this._hashEntry(core);
      if (calc !== entryHash) {
        return { valid: false, brokenAt: i, reason: 'Tampered entry hash mismatch', entries: lines.length };
      }
      expectedPrev = entryHash;
    }
    return { valid: true, entries: lines.length, headHash: expectedPrev };
  }
}
