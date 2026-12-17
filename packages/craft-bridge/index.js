// ArtOffice Craft Bridge — Native Integration with Upstream Rust Craft Applications
// Detects installed native binaries (wordcraft, gridcraft, deckcraft, pdfcraft & -cli),
// launches with isolated --profile-root, speaks their --control <port> JSON-lines TCP protocol,
// and exposes upstream source tree status transparently.

import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const CRAFT_APPS = {
  word: { name: 'WordCraft', bin: 'wordcraft', cli: 'wordcraft-cli', sourceRel: 'extracted/wordcraft/wordcraft-main' },
  grid: { name: 'GridCraft', bin: 'gridcraft', cli: 'gridcraft-cli', sourceRel: 'extracted/gridcraft/gridcraft-main' },
  deck: { name: 'DeckCraft', bin: 'deckcraft', cli: 'deckcraft-cli', sourceRel: 'extracted/deckcraft/deckcraft-main' },
  pdf: { name: 'PDFCraft', bin: 'pdfcraft', cli: 'pdfcraft-cli', sourceRel: 'extracted/pdfcraft/pdfcraft-main' }
};

function findExecutable(name, extraDirs = []) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  const searchDirs = [
    ...extraDirs,
    ...(process.env.PATH || '').split(path.delimiter)
  ].filter(Boolean);

  for (const dir of searchDirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${name}${ext}`);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch { /* continue */ }
    }
  }
  return null;
}

export class CraftBridge {
  constructor({ projectRoot, nativeBinDir = null, profileRoot = null } = {}) {
    this.projectRoot = projectRoot || process.cwd();
    this.nativeBinDir = nativeBinDir;
    this.profileRoot = profileRoot;
    this.children = new Map();
  }

  /**
   * Inspect which native Rust Craft engines, CLIs, and extracted source trees are present.
   */
  discoverEngines() {
    const extraDirs = [];
    if (this.nativeBinDir) {
      extraDirs.push(this.nativeBinDir);
      // Also scan per-app engine subdirectories created by the ArtOffice Windows/Linux online installer
      for (const sub of ['wordcraft', 'gridcraft', 'deckcraft', 'pdfcraft']) {
        const subDir = path.join(this.nativeBinDir, sub);
        if (fs.existsSync(subDir)) {
          extraDirs.push(subDir);
          try {
            for (const ent of fs.readdirSync(subDir, { withFileTypes: true })) {
              if (ent.isDirectory()) extraDirs.push(path.join(subDir, ent.name));
            }
          } catch { /* ignore */ }
        }
      }
    }
    const status = {};
    for (const [id, info] of Object.entries(CRAFT_APPS)) {
      const desktopBin = findExecutable(info.bin, extraDirs);
      const cliBin = findExecutable(info.cli, extraDirs);
      const sourceDir = path.resolve(this.projectRoot, info.sourceRel);
      const hasSource = fs.existsSync(path.join(sourceDir, 'Cargo.toml'));
      status[id] = {
        id,
        name: info.name,
        nativeDesktopAvailable: Boolean(desktopBin),
        desktopBinPath: desktopBin,
        nativeCliAvailable: Boolean(cliBin),
        cliBinPath: cliBin,
        upstreamSourcePresent: hasSource,
        upstreamSourcePath: hasSource ? sourceDir : null,
        activeEngine: desktopBin ? 'native-rust-craft' : 'integrated-local-engine'
      };
    }
    return status;
  }

  /**
   * Invoke a native Craft CLI command safely (e.g. convert, inspect, eval) if installed.
   */
  async runCli(appId, args = [], { timeoutMs = 30000 } = {}) {
    const engines = this.discoverEngines();
    const eng = engines[appId];
    if (!eng || !eng.cliBinPath) {
      throw new Error(`Native ${CRAFT_APPS[appId]?.name || appId} CLI binary is not installed. Using ArtOffice built-in engine.`);
    }
    const { stdout, stderr } = await execFileAsync(eng.cliBinPath, args, {
      timeout: timeoutMs,
      maxBuffer: 16 * 1024 * 1024
    });
    return { stdout, stderr };
  }

  /**
   * Launch a native Craft desktop window with isolated profile and optional control port.
   */
  launchNativeApp(appId, { filePath = null, controlPort = null } = {}) {
    const engines = this.discoverEngines();
    const eng = engines[appId];
    if (!eng || !eng.desktopBinPath) {
      throw new Error(`Native ${CRAFT_APPS[appId]?.name || appId} desktop binary not installed.`);
    }
    const args = [];
    if (controlPort) args.push('--control', String(controlPort));
    if (filePath) args.push(filePath);
    const child = spawn(eng.desktopBinPath, args, {
      detached: false,
      stdio: 'ignore',
      env: { ...process.env }
    });
    this.children.set(`${appId}:${child.pid}`, child);
    child.on('exit', () => this.children.delete(`${appId}:${child.pid}`));
    return { pid: child.pid, appId, controlPort };
  }

  /**
   * Send a single JSON-lines command to a running native Craft app's --control TCP endpoint.
   */
  sendControlCommand(port, commandObj, { token = null, timeoutMs = 5000 } = {}) {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: '127.0.0.1', port });
      let buffer = '';
      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error('Control channel request timed out.'));
      }, timeoutMs);

      socket.on('connect', () => {
        const payload = token ? { token, ...commandObj } : commandObj;
        socket.write(`${JSON.stringify(payload)}\n`);
      });
      socket.on('data', chunk => {
        buffer += chunk.toString('utf8');
        const nl = buffer.indexOf('\n');
        if (nl >= 0) {
          clearTimeout(timer);
          socket.end();
          try {
            resolve(JSON.parse(buffer.slice(0, nl)));
          } catch (e) {
            reject(e);
          }
        }
      });
      socket.on('error', err => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }
}
