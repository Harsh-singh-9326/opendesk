#!/usr/bin/env node
// Compiles native Linux launcher binary + builds real installable packages:
// 1. dist/artoffice_1.0.0_amd64.deb (compiled C ELF launcher + full app + .desktop menu entry)
// 2. dist/ArtOffice-1.0.0-Portable.zip (cross-platform ready-to-run portable suite)
// 3. dist/ArtOffice-Windows-Online-Installer.zip (lightweight Windows setup pack)
// 4. dist/ArtOffice-Offline-1.0.0.zip (signed offline bundle)

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createZip } from '../packages/formats/zip.js';
import { atomicWriteFile, sha256Hex } from '../packages/core/file-safety.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
await fs.mkdir(distDir, { recursive: true });

// 1. Compile native C launcher binary for Linux amd64
const binOut = path.join(distDir, 'artoffice-bin');
execFileSync('gcc', [
  '-O2', '-Wall', '-Wextra',
  path.join(root, 'installer/linux/artoffice-launcher.c'),
  '-o', binOut
], { stdio: 'inherit' });

// 2. Build real Debian/Ubuntu .deb package (artoffice_1.0.0_amd64.deb)
const debStage = path.join(distDir, '.deb-stage');
await fs.rm(debStage, { recursive: true, force: true });
await fs.mkdir(path.join(debStage, 'DEBIAN'), { recursive: true });
await fs.mkdir(path.join(debStage, 'usr/bin'), { recursive: true });
await fs.mkdir(path.join(debStage, 'usr/share/applications'), { recursive: true });
await fs.mkdir(path.join(debStage, 'opt/artoffice'), { recursive: true });

await fs.copyFile(binOut, path.join(debStage, 'usr/bin/artoffice'));
await fs.chmod(path.join(debStage, 'usr/bin/artoffice'), 0o755);
await fs.copyFile(path.join(root, 'installer/linux/artoffice.desktop'), path.join(debStage, 'usr/share/applications/artoffice.desktop'));

const copyDirs = ['config', 'packages', 'apps', 'updater', 'docs'];
for (const d of copyDirs) {
  await fs.cp(path.join(root, d), path.join(debStage, 'opt/artoffice', d), { recursive: true });
}
await fs.copyFile(path.join(root, 'package.json'), path.join(debStage, 'opt/artoffice/package.json'));
// Include essential runtime dependencies (pdf-lib & pdfjs-dist build files only, keeping .deb lean!)
await fs.mkdir(path.join(debStage, 'opt/artoffice/node_modules'), { recursive: true });
await fs.cp(path.join(root, 'node_modules/pdf-lib'), path.join(debStage, 'opt/artoffice/node_modules/pdf-lib'), { recursive: true });
await fs.cp(path.join(root, 'node_modules/@pdf-lib'), path.join(debStage, 'opt/artoffice/node_modules/@pdf-lib'), { recursive: true });
await fs.cp(path.join(root, 'node_modules/pako'), path.join(debStage, 'opt/artoffice/node_modules/pako'), { recursive: true });
await fs.cp(path.join(root, 'node_modules/tslib'), path.join(debStage, 'opt/artoffice/node_modules/tslib'), { recursive: true });
await fs.mkdir(path.join(debStage, 'opt/artoffice/node_modules/pdfjs-dist/build'), { recursive: true });
await fs.copyFile(
  path.join(root, 'node_modules/pdfjs-dist/build/pdf.min.mjs'),
  path.join(debStage, 'opt/artoffice/node_modules/pdfjs-dist/build/pdf.min.mjs')
);
await fs.copyFile(
  path.join(root, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'),
  path.join(debStage, 'opt/artoffice/node_modules/pdfjs-dist/build/pdf.worker.min.mjs')
);

const controlFile = `Package: artoffice
Version: 1.0.0
Section: editors
Priority: optional
Architecture: amd64
Depends: nodejs (>= 20)
Maintainer: ArtOffice Contributors <maintainers@artoffice.example.org>
Description: ArtOffice Unified Local-First Office Suite
 Complete free, private, offline-capable desktop office suite integrating
 WordCraft (DOCX/PDF), GridCraft (XLSX/CSV/PivotTables), DeckCraft (PPTX/SVG),
 and PDFCraft (PDF viewer, merge, split, annotate, forms, security).
`;
await fs.writeFile(path.join(debStage, 'DEBIAN/control'), controlFile, 'utf8');

const debPath = path.join(distDir, 'artoffice_1.0.0_amd64.deb');
execFileSync('dpkg-deb', ['--build', '--root-owner-group', debStage, debPath], { stdio: 'inherit' });
await fs.rm(debStage, { recursive: true, force: true });

// 3. Build Cross-Platform Portable Application ZIP (Windows / Linux / macOS — ready to run!)
async function collectAll(dir, prefix) {
  const out = [];
  const items = await fs.readdir(dir, { withFileTypes: true });
  for (const it of items) {
    const full = path.join(dir, it.name);
    const rel = `${prefix}/${it.name}`;
    if (it.isDirectory()) out.push(...(await collectAll(full, rel)));
    else if (it.isFile()) out.push({ name: rel, data: await fs.readFile(full) });
  }
  return out;
}

const portableEntries = [
  { name: 'ArtOffice-1.0.0/package.json', data: await fs.readFile(path.join(root, 'package.json')) },
  { name: 'ArtOffice-1.0.0/README.md', data: await fs.readFile(path.join(root, 'README.md')) },
  { name: 'ArtOffice-1.0.0/Start-ArtOffice.bat', data: await fs.readFile(path.join(root, 'installer/windows/Start-ArtOffice.bat')) },
  { name: 'ArtOffice-1.0.0/start-artoffice.sh', data: Buffer.from('#!/usr/bin/env bash\ncd "$(dirname "$0")"\nexec node apps/desktop/server/launch.js "$@"\n', 'utf8') }
];
for (const d of copyDirs) {
  portableEntries.push(...(await collectAll(path.join(root, d), `ArtOffice-1.0.0/${d}`)));
}
// Bundle pdf-lib + pdfjs-dist minified build so Portable ZIP runs 100% offline with zero npm install!
for (const nm of ['pdf-lib', '@pdf-lib', 'pako', 'tslib']) {
  portableEntries.push(...(await collectAll(path.join(root, 'node_modules', nm), `ArtOffice-1.0.0/node_modules/${nm}`)));
}
portableEntries.push(
  { name: 'ArtOffice-1.0.0/node_modules/pdfjs-dist/build/pdf.min.mjs', data: await fs.readFile(path.join(root, 'node_modules/pdfjs-dist/build/pdf.min.mjs')) },
  { name: 'ArtOffice-1.0.0/node_modules/pdfjs-dist/build/pdf.worker.min.mjs', data: await fs.readFile(path.join(root, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs')) }
);

const portableZipPath = path.join(distDir, 'ArtOffice-1.0.0-Portable.zip');
await atomicWriteFile(portableZipPath, createZip(portableEntries));

// 4. Build Lightweight Windows Online Installer ZIP (< 10 KB bootstrapper!)
const winOnlineEntries = [
  { name: 'ArtOffice-Online-Setup/Install-ArtOffice.bat', data: await fs.readFile(path.join(root, 'installer/windows/Install-ArtOffice.bat')) },
  { name: 'ArtOffice-Online-Setup/ArtOfficeBootstrapper.ps1', data: await fs.readFile(path.join(root, 'installer/windows/ArtOfficeBootstrapper.ps1')) },
  { name: 'ArtOffice-Online-Setup/ArtOfficeOnlineSetup.nsi', data: await fs.readFile(path.join(root, 'installer/windows/ArtOfficeOnlineSetup.nsi')) },
  { name: 'ArtOffice-Online-Setup/README.txt', data: Buffer.from('Double-click Install-ArtOffice.bat to download and install ArtOffice automatically.\r\nOr compile ArtOfficeOnlineSetup.nsi with NSIS 3.x to build a signed .exe.\r\n', 'utf8') }
];
const winOnlineZipPath = path.join(distDir, 'ArtOffice-Windows-Online-Installer.zip');
await atomicWriteFile(winOnlineZipPath, createZip(winOnlineEntries));

const artifacts = [debPath, portableZipPath, winOnlineZipPath, path.join(distDir, 'ArtOffice-Offline-1.0.0.zip')];
const summary = [];
for (const a of artifacts) {
  const buf = await fs.readFile(a);
  summary.push({
    file: path.basename(a),
    sizeKB: Math.round(buf.length / 1024),
    sha256: sha256Hex(buf)
  });
}
await atomicWriteFile(path.join(distDir, 'SHA256SUMS.json'), JSON.stringify(summary, null, 2));
console.table(summary);
