#!/usr/bin/env node
// Generates an original 32x32 32-bit BGRA Windows .ico file for ArtOffice (zero external deps).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const size = 32;
const pixelData = Buffer.alloc(size * size * 4);
const andMask = Buffer.alloc((size / 8) * size); // all opaque where alpha > 0

function setPx(x, y, r, g, b, a = 255) {
  // BMP in ICO is bottom-up
  const row = size - 1 - y;
  const idx = (row * size + x) * 4;
  pixelData[idx] = b;
  pixelData[idx + 1] = g;
  pixelData[idx + 2] = r;
  pixelData[idx + 3] = a;
}

function drawTile(x0, y0, w, h, r, g, b) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      // Subtle rounded corners
      const corner = (x === x0 || x === x0 + w - 1) && (y === y0 || y === y0 + h - 1);
      if (!corner) setPx(x, y, r, g, b, 255);
    }
  }
}

// 4-tile original ArtOffice emblem (Word blue, Grid green, Deck orange, PDF crimson)
drawTile(2, 2, 13, 13, 0x1d, 0x5f, 0xd6);
drawTile(17, 2, 13, 13, 0x15, 0x7a, 0x4b);
drawTile(2, 17, 13, 13, 0xc9, 0x4a, 0x1e);
drawTile(17, 17, 13, 13, 0xb8, 0x28, 0x32);

const bmpHeader = Buffer.alloc(40);
bmpHeader.writeUInt32LE(40, 0);
bmpHeader.writeInt32LE(size, 4);
bmpHeader.writeInt32LE(size * 2, 8); // color + mask height
bmpHeader.writeUInt16LE(1, 12); // planes
bmpHeader.writeUInt16LE(32, 14); // bpp
bmpHeader.writeUInt32LE(0, 16); // BI_RGB
bmpHeader.writeUInt32LE(pixelData.length + andMask.length, 20);

const imgData = Buffer.concat([bmpHeader, pixelData, andMask]);
const icoHeader = Buffer.alloc(6 + 16);
icoHeader.writeUInt16LE(0, 0);
icoHeader.writeUInt16LE(1, 2); // ICON
icoHeader.writeUInt16LE(1, 4); // 1 image
icoHeader.writeUInt8(size, 6);
icoHeader.writeUInt8(size, 7);
icoHeader.writeUInt8(0, 8);
icoHeader.writeUInt8(0, 9);
icoHeader.writeUInt16LE(1, 10);
icoHeader.writeUInt16LE(32, 12);
icoHeader.writeUInt32LE(imgData.length, 14);
icoHeader.writeUInt32LE(22, 18); // offset

const outPath = path.join(__dirname, 'artoffice.ico');
fs.writeFileSync(outPath, Buffer.concat([icoHeader, imgData]));
console.log('Generated icon:', outPath);
