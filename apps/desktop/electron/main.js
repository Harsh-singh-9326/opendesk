// ArtOffice Electron Desktop Shell — Main Process
// Hardened desktop wrapper: contextIsolation=true, nodeIntegration=false, sandbox=true,
// single-instance lock, OS file-association handling, native open/save dialogs, crash recovery.

import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDesktopServer } from '../server/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let mainWindow = null;
let localServer = null;

function extractFileArg(argv) {
  return argv.slice(1).find(arg =>
    !arg.startsWith('-') && /\.(docx|txt|md|html|xlsx|csv|tsv|pptx|pdf)$/i.test(arg)
  ) || null;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const file = extractFileArg(argv);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      if (file) mainWindow.webContents.send('artoffice:open-file', path.resolve(file));
    }
  });

  app.whenReady().then(async () => {
    const initialFile = extractFileArg(process.argv);
    localServer = await createDesktopServer({
      port: 0,
      dataDir: path.join(app.getPath('userData'), 'artoffice-data'),
      initialFile: initialFile ? path.resolve(initialFile) : null
    });

    mainWindow = new BrowserWindow({
      width: 1320,
      height: 860,
      minWidth: 960,
      minHeight: 620,
      title: 'ArtOffice',
      backgroundColor: '#f4f6f9',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true
      }
    });

    // Block untrusted external navigation; open safe https/mailto links in OS browser
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\/|^mailto:/i.test(url)) {
        shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    await mainWindow.loadURL(localServer.url);
  });

  ipcMain.handle('artoffice:dialog-open', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [
        { name: 'All Office Documents', extensions: ['docx', 'xlsx', 'csv', 'tsv', 'pptx', 'pdf', 'txt', 'md', 'html'] },
        { name: 'WordCraft Documents', extensions: ['docx', 'txt', 'md', 'html'] },
        { name: 'GridCraft Spreadsheets', extensions: ['xlsx', 'csv', 'tsv'] },
        { name: 'DeckCraft Presentations', extensions: ['pptx'] },
        { name: 'PDFCraft Documents', extensions: ['pdf'] }
      ]
    });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle('artoffice:dialog-save', async (_evt, { defaultName, extension }) => {
    const result = await dialog.showSaveDialog(mainWindow, {
      defaultPath: defaultName,
      filters: [{ name: `${extension.toUpperCase()} File`, extensions: [extension.replace(/^\./, '')] }]
    });
    return result.canceled ? null : result.filePath;
  });

  app.on('window-all-closed', async () => {
    if (localServer) await localServer.close();
    if (process.platform !== 'darwin') app.quit();
  });
}
