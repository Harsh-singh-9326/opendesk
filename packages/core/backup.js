// ArtOffice Core — Local-First Backup/Restore & Optional Client-Side-Encrypted Cloud Backup
// Policy: Local-first by default. Cloud backup is strictly OPT-IN, disabled by default,
// never silently uploads user documents, and encrypts payloads client-side with AES-256-GCM.

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { atomicWriteFile, ensurePrivateDirSync, safeReadFile, sha256Hex } from './file-safety.js';

const SCRYPT_KEYLEN = 32;
const IV_BYTES = 12;
const SALT_BYTES = 16;

export function encryptBufferClientSide(plaintextBuffer, passphrase) {
  if (!passphrase || passphrase.length < 8) {
    throw new Error('Backup encryption passphrase must be at least 8 characters.');
  }
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const key = crypto.scryptSync(passphrase, salt, SCRYPT_KEYLEN);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintextBuffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Format: Magic "AOBK" (4B) | Version 1 (1B) | Salt (16B) | IV (12B) | Tag (16B) | Ciphertext
  return Buffer.concat([Buffer.from('AOBK'), Buffer.from([1]), salt, iv, authTag, ciphertext]);
}

export function decryptBufferClientSide(encryptedBuffer, passphrase) {
  if (!Buffer.isBuffer(encryptedBuffer) || encryptedBuffer.length < 49) {
    throw new Error('Invalid encrypted backup payload.');
  }
  if (encryptedBuffer.subarray(0, 4).toString('ascii') !== 'AOBK' || encryptedBuffer[4] !== 1) {
    throw new Error('Unsupported backup encryption envelope version.');
  }
  const salt = encryptedBuffer.subarray(5, 21);
  const iv = encryptedBuffer.subarray(21, 33);
  const authTag = encryptedBuffer.subarray(33, 49);
  const ciphertext = encryptedBuffer.subarray(49);
  const key = crypto.scryptSync(passphrase, salt, SCRYPT_KEYLEN);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/**
 * Local Backup Manager: creates verifiable local backup bundles to a user-chosen directory.
 */
export class LocalBackupManager {
  constructor(backupRootDir) {
    this.backupRootDir = backupRootDir;
  }

  async createBackup(filePaths, { label = 'manual', encryptPassphrase = null } = {}) {
    ensurePrivateDirSync(this.backupRootDir);
    const backupId = `backup-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const targetDir = path.join(this.backupRootDir, backupId);
    ensurePrivateDirSync(targetDir);

    const manifestFiles = [];
    for (const fp of filePaths) {
      const read = await safeReadFile(fp);
      const baseName = `${manifestFiles.length + 1}-${path.basename(fp)}`;
      const payload = encryptPassphrase
        ? encryptBufferClientSide(read.buffer, encryptPassphrase)
        : read.buffer;
      const outName = encryptPassphrase ? `${baseName}.aobk` : baseName;
      await atomicWriteFile(path.join(targetDir, outName), payload, { mode: 0o600 });
      manifestFiles.push({
        originalPath: read.path,
        storedName: outName,
        originalSha256: read.sha256,
        originalBytes: read.bytes,
        encrypted: Boolean(encryptPassphrase)
      });
    }

    const manifest = {
      backupId,
      label,
      createdAt: new Date().toISOString(),
      encrypted: Boolean(encryptPassphrase),
      fileCount: manifestFiles.length,
      files: manifestFiles
    };
    await atomicWriteFile(path.join(targetDir, 'backup-manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
    return manifest;
  }

  async listBackups() {
    ensurePrivateDirSync(this.backupRootDir);
    const dirs = await fs.readdir(this.backupRootDir, { withFileTypes: true });
    const manifests = [];
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      try {
        const raw = await fs.readFile(path.join(this.backupRootDir, d.name, 'backup-manifest.json'), 'utf8');
        manifests.push(JSON.parse(raw));
      } catch { /* skip non-backup dirs */ }
    }
    return manifests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async restoreBackup(backupId, destinationDir, { decryptPassphrase = null } = {}) {
    const safeId = String(backupId).replace(/[^a-zA-Z0-9_-]/g, '');
    const srcDir = path.join(this.backupRootDir, safeId);
    const manifest = JSON.parse(await fs.readFile(path.join(srcDir, 'backup-manifest.json'), 'utf8'));
    await fs.mkdir(destinationDir, { recursive: true });
    const restored = [];
    for (const entry of manifest.files) {
      const storedBytes = await fs.readFile(path.join(srcDir, entry.storedName));
      const plain = entry.encrypted
        ? decryptBufferClientSide(storedBytes, decryptPassphrase)
        : storedBytes;
      if (sha256Hex(plain) !== entry.originalSha256) {
        throw new Error(`Backup integrity failed for ${entry.storedName}`);
      }
      const outPath = path.join(destinationDir, path.basename(entry.originalPath));
      await atomicWriteFile(outPath, plain);
      restored.push({ path: outPath, bytes: plain.length, sha256: entry.originalSha256 });
    }
    return { backupId: manifest.backupId, restored };
  }
}

/**
 * Optional Modular Cloud Backup Architecture (disabled by default; never silently uploads).
 * Supports pluggable storage adapters (self-hosted WebDAV / S3-compatible / local mirror for tests).
 */
export class CloudBackupService {
  constructor({ enabled = false, quotaBytes = 500 * 1024 * 1024, provider = null } = {}) {
    this.enabled = Boolean(enabled);
    this.quotaBytes = quotaBytes;
    this.provider = provider;
    this.syncLog = [];
  }

  getStatus() {
    return {
      enabled: this.enabled,
      providerName: this.provider?.name || 'none',
      quotaBytes: this.quotaBytes,
      usedBytes: this.provider?.getUsedBytes ? this.provider.getUsedBytes() : 0,
      lastSyncAt: this.syncLog[0]?.timestamp || null
    };
  }

  async uploadFile({ docId, fileName, buffer, passphrase, baseRemoteVersion = null, explicitConsent = false }) {
    if (!this.enabled) {
      throw new Error('Cloud backup is disabled. Enable it explicitly in Settings > Backup.');
    }
    if (!explicitConsent) {
      throw new Error('Explicit user consent is required before uploading any document.');
    }
    if (!this.provider) {
      throw new Error('No cloud backup provider configured.');
    }

    const encrypted = encryptBufferClientSide(buffer, passphrase);
    const plainSha256 = sha256Hex(buffer);

    // Quota check
    const currentUsed = await this.provider.getUsedBytes();
    if (currentUsed + encrypted.length > this.quotaBytes) {
      throw new Error(`Storage quota exceeded (${Math.round(this.quotaBytes / (1024 * 1024))} MB limit).`);
    }

    // Conflict check: never silently overwrite newer remote version
    const existing = await this.provider.getMeta(docId);
    if (existing && baseRemoteVersion !== null && existing.version !== baseRemoteVersion) {
      return {
        status: 'conflict',
        localSha256: plainSha256,
        remoteVersion: existing.version,
        remoteUpdatedAt: existing.updatedAt
      };
    }

    // Incremental skip if unchanged
    if (existing && existing.plainSha256 === plainSha256) {
      return { status: 'unchanged', version: existing.version };
    }

    const nextVersion = (existing?.version || 0) + 1;
    await this.provider.putObject(docId, encrypted, {
      docId,
      fileName,
      version: nextVersion,
      plainSha256,
      encryptedBytes: encrypted.length,
      updatedAt: new Date().toISOString()
    });

    const record = { docId, fileName, version: nextVersion, timestamp: new Date().toISOString() };
    this.syncLog.unshift(record);
    return { status: 'uploaded', ...record };
  }

  async downloadAndRestore(docId, passphrase) {
    if (!this.enabled || !this.provider) {
      throw new Error('Cloud backup provider is not enabled.');
    }
    const obj = await this.provider.getObject(docId);
    if (!obj) throw new Error(`Backup object "${docId}" not found.`);
    const plain = decryptBufferClientSide(obj.data, passphrase);
    if (sha256Hex(plain) !== obj.meta.plainSha256) {
      throw new Error('Downloaded cloud backup failed SHA-256 verification.');
    }
    return { meta: obj.meta, buffer: plain };
  }
}

/**
 * Self-hosted folder / mirror provider (useful for Nextcloud sync folders, NAS, and testing).
 */
export class LocalFolderCloudProvider {
  constructor(rootDir) {
    this.name = 'local-encrypted-mirror';
    this.rootDir = rootDir;
    ensurePrivateDirSync(this.rootDir);
  }

  async getUsedBytes() {
    ensurePrivateDirSync(this.rootDir);
    const files = await fs.readdir(this.rootDir);
    let total = 0;
    for (const f of files) {
      if (!f.endsWith('.enc')) continue;
      const st = await fs.stat(path.join(this.rootDir, f));
      total += st.size;
    }
    return total;
  }

  async getMeta(docId) {
    const safe = String(docId).replace(/[^a-zA-Z0-9_-]/g, '_');
    try {
      return JSON.parse(await fs.readFile(path.join(this.rootDir, `${safe}.meta.json`), 'utf8'));
    } catch { return null; }
  }

  async putObject(docId, encryptedBuf, meta) {
    const safe = String(docId).replace(/[^a-zA-Z0-9_-]/g, '_');
    await atomicWriteFile(path.join(this.rootDir, `${safe}.enc`), encryptedBuf, { mode: 0o600 });
    await atomicWriteFile(path.join(this.rootDir, `${safe}.meta.json`), JSON.stringify(meta, null, 2), { mode: 0o600 });
  }

  async getObject(docId) {
    const safe = String(docId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const meta = await this.getMeta(docId);
    if (!meta) return null;
    const data = await fs.readFile(path.join(this.rootDir, `${safe}.enc`));
    return { meta, data };
  }

  async listObjects() {
    ensurePrivateDirSync(this.rootDir);
    const files = await fs.readdir(this.rootDir);
    const out = [];
    for (const f of files) {
      if (!f.endsWith('.meta.json')) continue;
      out.push(JSON.parse(await fs.readFile(path.join(this.rootDir, f), 'utf8')));
    }
    return out;
  }
}
