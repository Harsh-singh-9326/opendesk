// ArtOffice Formats — Pure-JS Standards-Compliant ZIP Reader/Writer (Node zlib)
// Security hardened: enforces entry count cap, total inflated size cap, and rejects path traversal.
import zlib from 'node:zlib';

const MAX_ZIP_ENTRIES = 5000;
const MAX_UNCOMPRESSED_BYTES = 128 * 1024 * 1024; // 128 MiB

const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

export function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function validateZipEntryName(name) {
  const normalized = String(name).replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('\0') || normalized.includes(':') || normalized.split('/').includes('..')) {
    throw new Error(`Unsafe ZIP entry path rejected: "${name}"`);
  }
  return normalized;
}

/**
 * Create a standard ZIP buffer from an array or map of { name -> Buffer|string }.
 */
export function createZip(entriesInput) {
  const entries = Array.isArray(entriesInput)
    ? entriesInput
    : Object.entries(entriesInput).map(([name, data]) => ({ name, data }));

  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const item of entries) {
    const name = validateZipEntryName(item.name);
    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.isBuffer(item.data) ? item.data : Buffer.from(String(item.data), 'utf8');
    const crc = crc32(rawBuf);
    const compressed = zlib.deflateRawSync(rawBuf, { level: 6 });
    const useDeflate = compressed.length < rawBuf.length;
    const body = useDeflate ? compressed : rawBuf;
    const method = useDeflate ? 8 : 0;

    // Local file header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0, 10); // mod time
    lfh.writeUInt16LE(0, 12); // mod date
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(body.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, nameBuf, body);

    // Central directory header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(body.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + body.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

/**
 * Parse a standard ZIP archive safely into a Map<string, Buffer>.
 */
export function readZip(buffer, { maxEntries = MAX_ZIP_ENTRIES, maxTotalBytes = MAX_UNCOMPRESSED_BYTES } = {}) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length < 22) throw new Error('Invalid ZIP archive: file too small.');

  // Locate End of Central Directory (EOCD) scanning backwards
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('Invalid ZIP archive: EOCD signature not found.');

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (totalEntries > maxEntries) {
    throw new Error(`ZIP archive rejected: exceeds ${maxEntries} entries.`);
  }

  const files = new Map();
  let cursor = cdOffset;
  let totalInflated = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Corrupted ZIP central directory.');
    }
    const method = buf.readUInt16LE(cursor + 10);
    const expectedCrc = buf.readUInt32LE(cursor + 16);
    const compSize = buf.readUInt32LE(cursor + 20);
    const uncompSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    if (cursor + 46 + nameLen + extraLen + commentLen > buf.length) {
      throw new Error('Truncated ZIP central directory entry.');
    }
    const rawName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (rawName.endsWith('/')) continue; // directory entry
    const safeName = validateZipEntryName(rawName);

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Corrupted local header for "${safeName}".`);
    }
    const lNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    if (dataStart + compSize > buf.length) {
      throw new Error(`Truncated ZIP payload for "${safeName}".`);
    }
    const compData = buf.subarray(dataStart, dataStart + compSize);
    const remainingBudget = maxTotalBytes - totalInflated;
    if (remainingBudget <= 0 || uncompSize > remainingBudget) {
      throw new Error(`ZIP archive rejected: inflated size exceeds safety limit (${maxTotalBytes} bytes).`);
    }

    let out;
    if (method === 0) {
      out = Buffer.from(compData);
    } else if (method === 8) {
      try {
        out = zlib.inflateRawSync(compData, { maxOutputLength: remainingBudget });
      } catch (err) {
        if (err && /Cannot create a Buffer larger than|output length|maxOutputLength/i.test(String(err.message))) {
          throw new Error(`ZIP archive rejected: inflated size exceeds safety limit (${maxTotalBytes} bytes).`);
        }
        throw err;
      }
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for "${safeName}".`);
    }

    totalInflated += out.length;
    if (totalInflated > maxTotalBytes) {
      throw new Error(`ZIP archive rejected: inflated size exceeds safety limit (${maxTotalBytes} bytes).`);
    }

    if (crc32(out) !== expectedCrc) {
      throw new Error(`CRC-32 mismatch for ZIP entry "${safeName}".`);
    }
    files.set(safeName, out);
  }

  return files;
}
