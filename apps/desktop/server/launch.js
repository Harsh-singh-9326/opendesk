#!/usr/bin/env node
// ArtOffice Desktop Launcher — Single-instance local backend on fixed port 47290 + native desktop window.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createDesktopServer } from './index.js';

const DEFAULT_PORT = Number(process.env.ARTOFFICE_PORT || 47290);
const openArg = process.argv.slice(2).find(a => !a.startsWith('-'));
const initialFile = openArg ? path.resolve(openArg) : null;

const logDir = path.join(os.homedir(), '.artoffice');
try { fs.mkdirSync(logDir, { recursive: true }); } catch { /* ignore */ }
const logFile = path.join(logDir, 'artoffice.log');
const writeLog = (msg) => {
  try { fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${msg}\n`); } catch { /* ignore */ }
};

// Prevent any unexpected error from killing the background desktop service
process.on('uncaughtException', (err) => writeLog(`UncaughtException: ${err?.stack || err}`));
process.on('unhandledRejection', (err) => writeLog(`UnhandledRejection: ${err?.stack || err}`));

function isServerAlreadyRunning(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/health`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(800, () => { req.destroy(); resolve(false); });
  });
}

function openNativeWindow(url) {
  if (process.platform === 'win32') {
    const candidates = [
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe')
    ];
    const browser = candidates.find(p => fs.existsSync(p));
    if (browser) {
      const child = spawn(browser, [`--app=${url}`, '--window-size=1320,860'], { detached: true, stdio: 'ignore' });
      child.unref();
      return;
    }
    const child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' });
    child.unref();
    return;
  }

  const opener = process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    const child = spawn(opener[0], opener[1], { detached: true, stdio: 'ignore' });
    child.unref();
  } catch {
    console.log(`[ArtOffice] Open ${url} in your browser or Electron desktop shell.`);
  }
}

if (await isServerAlreadyRunning(DEFAULT_PORT)) {
  const url = `http://127.0.0.1:${DEFAULT_PORT}/`;
  console.log(`[ArtOffice] Reusing running instance at ${url}`);
  if (!process.env.ARTOFFICE_HEADLESS) openNativeWindow(url);
  process.exit(0);
}

let app;
try {
  app = await createDesktopServer({ port: DEFAULT_PORT, initialFile });
} catch {
  app = await createDesktopServer({ port: 0, initialFile });
}
console.log(`[ArtOffice] Running locally at ${app.url}`);
if (initialFile) console.log(`[ArtOffice] Opening file: ${initialFile}`);

if (!process.env.ARTOFFICE_HEADLESS) {
  openNativeWindow(app.url);
}

process.on('SIGINT', async () => { await app.close(); process.exit(0); });
process.on('SIGTERM', async () => { await app.close(); process.exit(0); });
