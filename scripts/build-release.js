#!/usr/bin/env node
// ArtOffice Production Release Builder (Uses persistent Ed25519 signing key so installed apps can self-update!)
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateSigningKeyPair, buildSignedDistribution } from '../installer/distribution/manifest-tool.js';
import { buildOfflineBundle } from '../installer/offline/build-offline.js';
import { atomicWriteFile } from '../packages/core/file-safety.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const artofficeRoot = path.resolve(__dirname, '..');
const pkg = JSON.parse(await fs.readFile(path.join(artofficeRoot, 'package.json'), 'utf8'));
const version = pkg.version;

const distOut = path.join(artofficeRoot, 'dist', 'cdn');
const offlineZip = path.join(artofficeRoot, 'dist', `ArtOffice-Offline-${version}.zip`);

// Reuse persistent signing keypair so installed clients always verify future updates!
const privPath = path.join(artofficeRoot, 'dist', '.signing-private.pem');
const pubConfigPath = path.join(artofficeRoot, 'config', 'release-signing-public.pem');

let privateKeyPem, publicKeyPem;
if (fsSync.existsSync(privPath) && fsSync.existsSync(pubConfigPath)) {
  privateKeyPem = await fs.readFile(privPath, 'utf8');
  publicKeyPem = await fs.readFile(pubConfigPath, 'utf8');
} else {
  const keys = generateSigningKeyPair();
  privateKeyPem = keys.privateKeyPem;
  publicKeyPem = keys.publicKeyPem;
  await atomicWriteFile(privPath, privateKeyPem, { mode: 0o600 });
  await atomicWriteFile(pubConfigPath, publicKeyPem, { mode: 0o644 });
}

const baseUrl = process.env.ARTOFFICE_CDN_BASE_URL || 'http://103.135.121.152:8080/cdn';
const res = await buildSignedDistribution({
  artofficeRoot,
  outputDir: distOut,
  version,
  channel: 'stable',
  releaseNotes: `ArtOffice v${version} — Self-updating desktop suite, fixed-port Windows launcher, Terms & Privacy Center, and full Rust Craft engine integration.`,
  baseUrl,
  privateKeyPem,
  publicKeyPem
});

const offline = await buildOfflineBundle({
  distDir: distOut,
  channel: 'stable',
  outputZipPath: offlineZip
});

console.log(JSON.stringify({
  signedManifest: res.manifestPath,
  version: res.manifest.version,
  componentCount: res.manifest.components.length,
  offlineInstaller: offline
}, null, 2));
