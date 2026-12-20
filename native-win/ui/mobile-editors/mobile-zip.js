// Minimal pure-browser ZIP archive codec powered by pako (inflateRaw / deflateRaw)
(function (global) {
  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8');

  function makeCrcTable() {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  }
  const CRC_TBL = makeCrcTable();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TBL[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function concatU8(parts) {
    let total = 0;
    for (const p of parts) total += p.length;
    const out = new Uint8Array(total);
    let off = 0;
    for (const p of parts) { out.set(p, off); off += p.length; }
    return out;
  }

  function readZip(input) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    const minPos = Math.max(0, u8.length - 65557);
    for (let i = u8.length - 22; i >= minPos; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a valid ZIP archive');

    const count = dv.getUint16(eocd + 10, true);
    let ptr = dv.getUint32(eocd + 16, true);
    const files = new Map();

    for (let idx = 0; idx < count && ptr + 46 <= u8.length; idx++) {
      if (dv.getUint32(ptr, true) !== 0x02014b50) break;
      const method = dv.getUint16(ptr + 10, true);
      const compSize = dv.getUint32(ptr + 20, true);
      const nameLen = dv.getUint16(ptr + 28, true);
      const extraLen = dv.getUint16(ptr + 30, true);
      const cmtLen = dv.getUint16(ptr + 32, true);
      const localOff = dv.getUint32(ptr + 42, true);
      const name = dec.decode(u8.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + cmtLen;

      if (name.endsWith('/') || name.includes('..')) continue;
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const slice = u8.subarray(dataStart, dataStart + compSize);
      if (method === 0) {
        files.set(name, new Uint8Array(slice));
      } else if (method === 8) {
        files.set(name, global.pako.inflateRaw(slice));
      }
    }
    return files;
  }

  function writeZip(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;

    for (const [name, val] of Object.entries(entries)) {
      const nameBytes = enc.encode(name);
      const raw = typeof val === 'string' ? enc.encode(val) : (val instanceof Uint8Array ? val : new Uint8Array(val));
      const comp = global.pako.deflateRaw(raw);
      const useComp = comp.length < raw.length;
      const payload = useComp ? comp : raw;
      const method = useComp ? 8 : 0;
      const crc = crc32(raw);

      const lh = new Uint8Array(30 + nameBytes.length);
      const ldv = new DataView(lh.buffer);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(8, method, true);
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, payload.length, true);
      ldv.setUint32(22, raw.length, true);
      ldv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(ch.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(10, method, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, payload.length, true);
      cdv.setUint32(24, raw.length, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);

      locals.push(lh, payload);
      centrals.push(ch);
      offset += lh.length + payload.length;
    }

    const centralBlock = concatU8(centrals);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    const count = centrals.length;
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(8, count, true);
    edv.setUint16(10, count, true);
    edv.setUint32(12, centralBlock.length, true);
    edv.setUint32(16, offset, true);

    return concatU8([...locals, centralBlock, eocd]);
  }

  function decodeText(u8) {
    return dec.decode(u8 instanceof Uint8Array ? u8 : new Uint8Array(u8));
  }

  function escXml(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function initHostBridge(prefix, handlers) {
    try {
      const th = new URLSearchParams(location.search).get('theme');
      if (th === 'dark' || th === 'light') document.documentElement.setAttribute('data-theme', th);
    } catch {}

    window.addEventListener('message', (e) => {
      if (e.origin !== location.origin || !e.data || typeof e.data.type !== 'string') return;
      if (e.data.type === `${prefix}:open` && handlers.onOpen) {
        handlers.onOpen(e.data.name || '', e.data.bytes);
      } else if (e.data.type === 'opendesk:theme' && e.data.theme) {
        document.documentElement.setAttribute('data-theme', e.data.theme);
      }
    });

    return {
      ready() {
        if (window.parent !== window) window.parent.postMessage({ type: `${prefix}:ready` }, location.origin);
      },
      dirty(flag) {
        if (window.parent !== window) window.parent.postMessage({ type: `${prefix}:dirty`, dirty: !!flag }, location.origin);
      },
      save(name, u8Bytes, opts = {}) {
        const ab = u8Bytes.buffer.slice(u8Bytes.byteOffset, u8Bytes.byteOffset + u8Bytes.byteLength);
        if (window.parent !== window) {
          window.parent.postMessage({ type: `${prefix}:save`, name, bytes: ab, saveAs: !!opts.saveAs, export: !!opts.export }, location.origin, [ab]);
        } else {
          const blob = new Blob([ab], { type: 'application/octet-stream' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        }
      }
    };
  }

  function showToast(msg) {
    let el = document.getElementById('ed-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ed-toast';
      el.className = 'ed-toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 2200);
  }

  global.ODMobile = { readZip, writeZip, decodeText, escXml, initHostBridge, showToast };
})(window);
