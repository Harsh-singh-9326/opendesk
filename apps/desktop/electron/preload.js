// ArtOffice Electron Preload — Strictly minimal contextBridge (zero raw Node exposure)
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('artofficeNative', {
  isElectron: true,
  openFileDialog: () => ipcRenderer.invoke('artoffice:dialog-open'),
  saveFileDialog: (opts) => ipcRenderer.invoke('artoffice:dialog-save', opts),
  onOpenFileFromOS: (cb) => ipcRenderer.on('artoffice:open-file', (_e, filePath) => cb(filePath))
});
