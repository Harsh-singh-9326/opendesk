// ArtOffice Offline Full Installer Builder & Zero-Network Installer Runner
import fs from 'node:fs/promises';
import path from 'node:path';
import { createZip, readZip } from '../../packages/formats/zip.js';
import { verifyPayloadEd25519 } from '../distribution/manifest-tool.js';
import { extractZipToDir } from '../bootstrapper/engine.js';
import { atomicWriteFile, sha256Hex } from '../../packages/core/file-safety.js';

/**
 * Bundle all signed distribution packages + manifest into one self-contained offline installer ZIP.
 */
export async function buildOfflineBundle({ distDir, channel = 'stable', outputZipPath }) {
  const manifestPath = path.join(distDir, 'channels', channel, 'manifest.json');
  const sigPath = path.join(distDir, 'channels', channel, 'manifest.json.sig');
  const manifestBuf = await fs.readFile(manifestPath);
  const sigBuf = await fs.readFile(sigPath);
  const manifest = JSON.parse(manifestBuf.toString('utf8'));

  const entries = [
    { name: 'manifest.json', data: manifestBuf },
    { name: 'manifest.json.sig', data: sigBuf }
  ];

  for (const comp of manifest.components) {
    const compPath = path.join(distDir, 'packages', manifest.version, comp.fileName);
    entries.push({ name: `packages/${comp.fileName}`, data: await fs.readFile(compPath) });
  }

  const bundleBuf = createZip(entries);
  await atomicWriteFile(outputZipPath, bundleBuf);
  return {
    outputZipPath,
    version: manifest.version,
    bytes: bundleBuf.length,
    sha256: sha256Hex(bundleBuf),
    componentCount: manifest.components.length
  };
}

/**
 * Install ArtOffice completely offline from an offline bundle with full signature + SHA-256 verification.
 */
export async function runOfflineInstall({ bundlePath, publicKeyPem, installDir }) {
  const bundleBuf = await fs.readFile(bundlePath);
  const entries = readZip(bundleBuf);
  const manifestBuf = entries.get('manifest.json');
  const sigBuf = entries.get('manifest.json.sig');
  if (!manifestBuf || !sigBuf) {
    throw new Error('Invalid offline installer bundle: missing signed manifest.');
  }

  if (!verifyPayloadEd25519(manifestBuf, sigBuf.toString('utf8'), publicKeyPem)) {
    throw new Error('SECURITY ERROR: Offline installer signature verification failed.');
  }

  const manifest = JSON.parse(manifestBuf.toString('utf8'));
  const appDir = path.join(installDir, 'app');
  await fs.mkdir(appDir, { recursive: true });

  const installedComponents = {};
  for (const comp of manifest.components) {
    const pkgBuf = entries.get(`packages/${comp.fileName}`);
    if (!pkgBuf) throw new Error(`Offline bundle missing component package: ${comp.fileName}`);
    if (sha256Hex(pkgBuf) !== comp.sha256) {
      throw new Error(`Offline bundle SHA-256 mismatch for ${comp.id}.`);
    }
    await extractZipToDir(pkgBuf, appDir);
    installedComponents[comp.id] = { version: comp.version, sha256: comp.sha256, bytes: comp.bytes };
  }

  const state = {
    productName: manifest.productName,
    version: manifest.version,
    channel: manifest.channel,
    installMode: 'offline',
    installedAt: new Date().toISOString(),
    installDir: path.resolve(installDir),
    appDir,
    components: installedComponents,
    artifacts: []
  };
  await atomicWriteFile(path.join(installDir, 'install-state.json'), JSON.stringify(state, null, 2));
  return { installed: true, state };
}
