import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  generateSigningKeyPair, buildSignedDistribution, createDistributionServer
} from '../../installer/distribution/manifest-tool.js';
import { runOnlineInstall, runUninstall, readInstalledState } from '../../installer/bootstrapper/engine.js';
import { buildOfflineBundle, runOfflineInstall } from '../../installer/offline/build-offline.js';
import { AutoUpdater } from '../../updater/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTOFFICE_ROOT = path.resolve(__dirname, '../..');

describe('WPS-Style Lightweight Online Installer, Offline Installer & Auto-Updater E2E', () => {
  it('completes fresh install, resumes interrupted download, rejects tampering, installs offline, updates & rolls back cleanly', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ao-inst-e2e-'));
    const distDir = path.join(tmp, 'cdn');
    const installDir = path.join(tmp, 'installed-online');
    const offlineInstallDir = path.join(tmp, 'installed-offline');
    const userDocsDir = path.join(tmp, 'user-docs');
    await fs.mkdir(userDocsDir, { recursive: true });
    const userDocFile = path.join(userDocsDir, 'important.docx');
    await fs.writeFile(userDocFile, 'DO NOT LOSE USER DATA');

    const keys = generateSigningKeyPair();
    const wrongKeys = generateSigningKeyPair();

    // Start a fault-injecting distribution server (drops first ZIP stream halfway to test HTTP Range resume!)
    const srv1 = await createDistributionServer(distDir, { faultInjectDropOnce: true });
    try {
      await buildSignedDistribution({
        artofficeRoot: ARTOFFICE_ROOT,
        outputDir: distDir,
        version: '1.0.0',
        channel: 'stable',
        releaseNotes: 'Initial 1.0.0 release',
        baseUrl: srv1.baseUrl,
        privateKeyPem: keys.privateKeyPem,
        publicKeyPem: keys.publicKeyPem
      });

      const manifestUrl = `${srv1.baseUrl}/channels/stable/manifest.json`;
      const signatureUrl = `${srv1.baseUrl}/channels/stable/manifest.json.sig`;

      // 1. Tampered/untrusted signature MUST be rejected
      await assert.rejects(() => runOnlineInstall({
        manifestUrl, signatureUrl, publicKeyPem: wrongKeys.publicKeyPem, installDir
      }), /signature verification failed/i);

      // 2. Fresh online install with mid-stream disconnect -> auto-resumes via HTTP Range & installs cleanly
      const events = [];
      const freshRes = await runOnlineInstall({
        manifestUrl,
        signatureUrl,
        publicKeyPem: keys.publicKeyPem,
        installDir,
        createDesktopShortcut: true,
        createStartMenuShortcut: true,
        registerFileAssociations: true,
        onEvent: ev => events.push(ev.step)
      });
      assert.equal(freshRes.state.version, '1.0.0');
      assert.equal(freshRes.resumedAny, true, 'Expected HTTP Range resume after mid-stream drop');
      assert.ok(freshRes.downloaded.length >= 6);
      assert.ok(fsSync.existsSync(path.join(installDir, 'app', 'package.json')));
      assert.ok(fsSync.existsSync(path.join(installDir, 'integration', 'ArtOffice.desktop')));
      assert.ok(fsSync.existsSync(path.join(installDir, 'integration', 'file-associations.json')));

      // 3. Re-running installer at same version skips ALL already-installed unchanged components
      const rerunRes = await runOnlineInstall({
        manifestUrl, signatureUrl, publicKeyPem: keys.publicKeyPem, installDir
      });
      assert.equal(rerunRes.downloaded.length, 0);
      assert.ok(rerunRes.skipped.length >= 6);

      // 4. Corrupted package SHA-256 MUST be rejected cleanly
      const corruptSrv = await createDistributionServer(distDir, { corruptPackageId: 'editor-word' });
      const corruptInstallDir = path.join(tmp, 'installed-corrupt');
      try {
        await buildSignedDistribution({
          artofficeRoot: ARTOFFICE_ROOT,
          outputDir: distDir,
          version: '1.0.0',
          channel: 'stable',
          baseUrl: corruptSrv.baseUrl,
          privateKeyPem: keys.privateKeyPem
        });
        await assert.rejects(() => runOnlineInstall({
          manifestUrl: `${corruptSrv.baseUrl}/channels/stable/manifest.json`,
          signatureUrl: `${corruptSrv.baseUrl}/channels/stable/manifest.json.sig`,
          publicKeyPem: keys.publicKeyPem,
          installDir: corruptInstallDir
        }), /Integrity check failed/);
      } finally {
        await corruptSrv.close();
      }

      // Restore clean 1.0.0 manifest pointing back to srv1
      await buildSignedDistribution({
        artofficeRoot: ARTOFFICE_ROOT,
        outputDir: distDir,
        version: '1.0.0',
        channel: 'stable',
        baseUrl: srv1.baseUrl,
        privateKeyPem: keys.privateKeyPem
      });

      // 5. Full Offline Installer build & zero-network offline installation
      const offlineZip = path.join(tmp, 'ArtOffice-Offline-1.0.0.zip');
      const bundleInfo = await buildOfflineBundle({ distDir, channel: 'stable', outputZipPath: offlineZip });
      assert.ok(bundleInfo.bytes > 1000);
      const offRes = await runOfflineInstall({
        bundlePath: offlineZip,
        publicKeyPem: keys.publicKeyPem,
        installDir: offlineInstallDir
      });
      assert.equal(offRes.installed, true);
      assert.equal(offRes.state.installMode, 'offline');
      assert.ok(fsSync.existsSync(path.join(offlineInstallDir, 'app', 'apps', 'desktop', 'server', 'index.js')));

      // 6. Automatic Update (1.0.0 -> 1.1.0): defers while editing, then applies safely
      await buildSignedDistribution({
        artofficeRoot: ARTOFFICE_ROOT,
        outputDir: distDir,
        version: '1.1.0',
        channel: 'stable',
        releaseNotes: 'Performance & PDF improvements',
        baseUrl: srv1.baseUrl,
        privateKeyPem: keys.privateKeyPem
      });
      const updater = new AutoUpdater({
        installDir,
        manifestUrl,
        signatureUrl,
        publicKeyPem: keys.publicKeyPem
      });
      const check1 = await updater.checkForUpdates();
      assert.equal(check1.updateAvailable, true);
      assert.equal(check1.availableVersion, '1.1.0');

      const deferred = await updater.downloadAndApplyUpdate({ hasUnsavedEditors: true });
      assert.equal(deferred.deferred, true);

      const applied = await updater.downloadAndApplyUpdate({ hasUnsavedEditors: false });
      assert.equal(applied.updated, true);
      assert.equal(applied.version, '1.1.0');
      assert.equal((await readInstalledState(installDir)).version, '1.1.0');

      // 7. Automatic Rollback when post-update health check fails (1.1.0 -> 1.2.0 fails -> restores 1.1.0!)
      await buildSignedDistribution({
        artofficeRoot: ARTOFFICE_ROOT,
        outputDir: distDir,
        version: '1.2.0',
        channel: 'stable',
        releaseNotes: 'Simulated faulty release',
        baseUrl: srv1.baseUrl,
        privateKeyPem: keys.privateKeyPem
      });
      const failingUpdater = new AutoUpdater({
        installDir,
        manifestUrl,
        signatureUrl,
        publicKeyPem: keys.publicKeyPem,
        healthCheck: async () => false // Simulate failed post-update smoke test
      });
      const rollbackRes = await failingUpdater.downloadAndApplyUpdate();
      assert.equal(rollbackRes.updated, false);
      assert.equal(rollbackRes.rolledBack, true);
      assert.equal(rollbackRes.restoredVersion, '1.1.0');
      assert.equal((await readInstalledState(installDir)).version, '1.1.0');
      assert.ok(fsSync.existsSync(path.join(installDir, 'app', 'package.json')));

      // 8. Clean Uninstall removes program files & integration while preserving user documents
      const uninst = await runUninstall(installDir, { removeUserSettings: false, userDataDir: userDocsDir });
      assert.equal(uninst.uninstalled, true);
      assert.equal(uninst.preservedUserData, true);
      assert.equal(fsSync.existsSync(path.join(installDir, 'app')), false);
      assert.equal(await fs.readFile(userDocFile, 'utf8'), 'DO NOT LOSE USER DATA');
    } finally {
      await srv1.close();
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
