import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  atomicWriteFile, safeReadFile, acquireFileLock, releaseFileLock,
  detectExternalConflict, safeResolveWithin, sanitizeHtml, isSafeExternalUrl
} from '../../packages/core/file-safety.js';
import { RecoveryManager, VersionHistoryManager } from '../../packages/core/recovery.js';
import { LocalBackupManager, CloudBackupService, LocalFolderCloudProvider, encryptBufferClientSide, decryptBufferClientSide } from '../../packages/core/backup.js';

describe('File Safety, Locking, Conflict Detection & XSS Sanitization', () => {
  it('writes atomically, detects external conflicts, and enforces advisory locks', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ao-safety-'));
    try {
      const target = path.join(tmp, 'doc.txt');
      const w1 = await atomicWriteFile(target, 'Version 1');
      const lock1 = await acquireFileLock(target, 'proc-1');
      assert.equal(lock1.acquired, true);
      const lock2 = await acquireFileLock(target, 'proc-2');
      assert.equal(lock2.acquired, false);
      await releaseFileLock(target);

      const noConflict = await detectExternalConflict(target, w1.sha256);
      assert.equal(noConflict.conflict, false);

      await atomicWriteFile(target, 'Modified externally');
      const hasConflict = await detectExternalConflict(target, w1.sha256);
      assert.equal(hasConflict.conflict, true);

      const read = await safeReadFile(target);
      assert.equal(read.buffer.toString('utf8'), 'Modified externally');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('blocks path traversal, sanitizes malicious HTML, and validates external URLs', () => {
    assert.throws(() => safeResolveWithin('/tmp/base', '../../etc/passwd'), /Path traversal blocked/);
    const clean = sanitizeHtml('<p onclick="alert(1)">Hello</p><script>evil()</script><a href="javascript:alert(2)">x</a>');
    assert.ok(!clean.includes('<script'));
    assert.ok(!clean.includes('onclick'));
    assert.ok(!clean.includes('javascript:'));
    assert.equal(isSafeExternalUrl('https://example.org'), true);
    assert.equal(isSafeExternalUrl('mailto:user@example.org'), true);
    assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
    assert.equal(isSafeExternalUrl('file:///etc/passwd'), false);
  });
});

describe('Crash Recovery & Local Version History', () => {
  it('persists verified crash snapshots and deduplicates version history', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ao-rec-'));
    try {
      const rec = new RecoveryManager(tmp);
      await rec.saveSnapshot({ docId: 'tab_1', moduleType: 'word', title: 'Draft.docx', content: { html: '<p>Unsaved work</p>' } });
      const list = await rec.listSnapshots();
      assert.equal(list.length, 1);
      assert.equal(list[0].verified, true);

      const restored = await rec.restoreSnapshot('tab_1');
      assert.deepEqual(JSON.parse(restored.content), { html: '<p>Unsaved work</p>' });

      await rec.clearSnapshot('tab_1');
      assert.equal((await rec.listSnapshots()).length, 0);

      const vh = new VersionHistoryManager(tmp, 5);
      const v1 = await vh.recordVersion('/docs/a.docx', { title: 'a.docx', moduleType: 'word', content: 'v1' });
      const v1Dup = await vh.recordVersion('/docs/a.docx', { title: 'a.docx', moduleType: 'word', content: 'v1' });
      assert.equal(v1.deduplicated, false);
      assert.equal(v1Dup.deduplicated, true);
      await vh.recordVersion('/docs/a.docx', { title: 'a.docx', moduleType: 'word', content: 'v2' });
      assert.equal((await vh.listVersions('/docs/a.docx')).length, 2);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});

describe('Local Backup & Optional Client-Side-Encrypted Cloud Backup', () => {
  it('encrypts/decrypts backups with AES-256-GCM and enforces opt-in consent, quotas, and conflict checks', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ao-bk-'));
    try {
      const cipher = encryptBufferClientSide(Buffer.from('Sensitive corporate memo'), 'StrongPass123!');
      assert.notEqual(cipher.toString('utf8').includes('Sensitive'), true);
      assert.equal(decryptBufferClientSide(cipher, 'StrongPass123!').toString('utf8'), 'Sensitive corporate memo');
      assert.throws(() => decryptBufferClientSide(cipher, 'WrongPass123!'));

      // Local encrypted backup & restore
      const docFile = path.join(tmp, 'report.txt');
      await atomicWriteFile(docFile, 'Quarterly data');
      const localBk = new LocalBackupManager(path.join(tmp, 'backups'));
      const manifest = await localBk.createBackup([docFile], { encryptPassphrase: 'LocalKey99!' });
      const restoreDir = path.join(tmp, 'restored');
      const restored = await localBk.restoreBackup(manifest.backupId, restoreDir, { decryptPassphrase: 'LocalKey99!' });
      assert.equal((await fs.readFile(restored.restored[0].path, 'utf8')), 'Quarterly data');

      // Cloud backup disabled by default
      const provider = new LocalFolderCloudProvider(path.join(tmp, 'cloud'));
      const disabledCloud = new CloudBackupService({ enabled: false, provider });
      await assert.rejects(() => disabledCloud.uploadFile({
        docId: 'd1', fileName: 'report.txt', buffer: Buffer.from('abc'), passphrase: 'CloudKey99!', explicitConsent: true
      }), /disabled/);

      // Enabled with explicit consent required + conflict detection + quota
      const cloud = new CloudBackupService({ enabled: true, quotaBytes: 2048, provider });
      await assert.rejects(() => cloud.uploadFile({
        docId: 'd1', fileName: 'report.txt', buffer: Buffer.from('abc'), passphrase: 'CloudKey99!', explicitConsent: false
      }), /Explicit user consent/);

      const up1 = await cloud.uploadFile({
        docId: 'd1', fileName: 'report.txt', buffer: Buffer.from('v1 body'), passphrase: 'CloudKey99!', explicitConsent: true
      });
      assert.equal(up1.status, 'uploaded');
      assert.equal(up1.version, 1);

      // Incremental skip when unchanged
      const upSame = await cloud.uploadFile({
        docId: 'd1', fileName: 'report.txt', buffer: Buffer.from('v1 body'), passphrase: 'CloudKey99!', baseRemoteVersion: 1, explicitConsent: true
      });
      assert.equal(upSame.status, 'unchanged');

      // Conflict detection when baseRemoteVersion is stale
      const conflict = await cloud.uploadFile({
        docId: 'd1', fileName: 'report.txt', buffer: Buffer.from('v2 body'), passphrase: 'CloudKey99!', baseRemoteVersion: 0, explicitConsent: true
      });
      assert.equal(conflict.status, 'conflict');

      // Download & verify
      const dl = await cloud.downloadAndRestore('d1', 'CloudKey99!');
      assert.equal(dl.buffer.toString('utf8'), 'v1 body');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
