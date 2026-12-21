// ArtOffice Core — File Safety, Atomic Writes, Conflict Detection & Input Sanitization
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const MAX_DOCUMENT_BYTES = 256 * 1024 * 1024; // 256 MiB safe cap

export function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function validateFilePath(targetPath) {
  if (typeof targetPath !== 'string' || targetPath.length === 0) {
    throw new Error('Invalid file path: path must be a non-empty string.');
  }
  if (targetPath.includes('\0')) {
    throw new Error('Invalid file path: null byte rejected.');
  }
  return path.resolve(targetPath);
}

export function safeResolveWithin(baseDir, relativePath) {
  const resolvedBase = path.resolve(baseDir);
  if (typeof relativePath !== 'string' || relativePath.includes('\0')) {
    throw new Error('Path traversal check failed: invalid path.');
  }
  const resolved = path.resolve(resolvedBase, relativePath);
  const rel = path.relative(resolvedBase, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path traversal blocked: "${relativePath}" escapes base directory.`);
  }
  return resolved;
}

/**
 * Atomic file write: writes to sibling temp file, fsyncs descriptor, then atomically renames.
 * Guarantees no half-written/corrupted document on power loss or crash.
 */
export async function atomicWriteFile(filePath, data, { mode } = {}) {
  const resolved = validateFilePath(filePath);
  const dir = path.dirname(resolved);
  await fs.mkdir(dir, { recursive: true });
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const tmpName = `.${path.basename(resolved)}.artoffice-tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dir, tmpName);

  let fh;
  try {
    fh = await fs.open(tmpPath, 'w', mode ?? 0o644);
    await fh.writeFile(buf);
    await fh.sync();
    await fh.close();
    fh = null;
    await fs.rename(tmpPath, resolved);
    const stat = await fs.stat(resolved);
    return {
      path: resolved,
      bytes: buf.length,
      sha256: sha256Hex(buf),
      mtimeMs: stat.mtimeMs
    };
  } catch (err) {
    if (fh) {
      try { await fh.close(); } catch { /* ignore */ }
    }
    try { await fs.unlink(tmpPath); } catch { /* ignore */ }
    throw err;
  }
}

export async function safeReadFile(filePath, maxBytes = MAX_DOCUMENT_BYTES) {
  const resolved = validateFilePath(filePath);
  const stat = await fs.lstat(resolved);
  if (!stat.isFile()) {
    throw new Error('Refusing to open non-regular file (FIFO/device/directory).');
  }
  if (stat.size > maxBytes) {
    throw new Error(`File exceeds maximum safe size limit (${Math.round(maxBytes / (1024 * 1024))} MB).`);
  }
  const buffer = await fs.readFile(resolved);
  return {
    path: resolved,
    buffer,
    bytes: buffer.length,
    sha256: sha256Hex(buffer),
    mtimeMs: stat.mtimeMs
  };
}

/**
 * Advisory lockfile & external modification conflict detection.
 */
export async function acquireFileLock(filePath, ownerId = `${process.pid}`) {
  const resolved = validateFilePath(filePath);
  const lockPath = `${resolved}.artoffice.lock`;
  const payload = JSON.stringify({ ownerId, pid: process.pid, acquiredAt: new Date().toISOString() });
  try {
    const fh = await fs.open(lockPath, 'wx', 0o600);
    await fh.writeFile(payload, 'utf8');
    await fh.close();
    return { lockPath, acquired: true };
  } catch (err) {
    if (err.code === 'EEXIST') {
      try {
        const existing = JSON.parse(await fs.readFile(lockPath, 'utf8'));
        return { lockPath, acquired: false, heldBy: existing };
      } catch {
        return { lockPath, acquired: false, heldBy: null };
      }
    }
    throw err;
  }
}

export async function releaseFileLock(filePath) {
  const resolved = validateFilePath(filePath);
  const lockPath = `${resolved}.artoffice.lock`;
  try {
    await fs.unlink(lockPath);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

export async function detectExternalConflict(filePath, expectedSha256) {
  if (!expectedSha256) return { conflict: false };
  const resolved = validateFilePath(filePath);
  if (!fsSync.existsSync(resolved)) {
    return { conflict: false, missingOnDisk: true };
  }
  const current = await safeReadFile(resolved);
  return {
    conflict: current.sha256 !== expectedSha256,
    diskSha256: current.sha256,
    diskMtimeMs: current.mtimeMs
  };
}

/**
 * Strict HTML sanitizer to defend against malicious imported documents (XSS).
 */
export function sanitizeHtml(input) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<\s*(script|iframe|object|embed|applet|meta|link|base|svg|math|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|applet|meta|link|base|svg|math|style)[^>]*\/?>/gi, '')
    .replace(/\s(?:on[a-z]+|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (m, attr, q1, q2, uq) => {
      const val = (q1 ?? q2 ?? uq ?? '').replace(/[\u0000-\u0020\u007f]+/g, '');
      const decoded = val.replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(parseInt(d, 10)));
      if (/^(?:javascript|vbscript|data:text\/html)/i.test(decoded)) {
        return `${attr}="#"`;
      }
      return m;
    });
}

export function isSafeExternalUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl));
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function ensurePrivateDirSync(dirPath) {
  fsSync.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  try { fsSync.chmodSync(dirPath, 0o700); } catch { /* Windows fallback */ }
  return dirPath;
}
