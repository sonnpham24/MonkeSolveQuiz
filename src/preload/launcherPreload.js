const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('monkeLauncher', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (patch) => ipcRenderer.invoke('config:save', patch),
  testKey: (payload) => ipcRenderer.invoke('solver:test-key', payload),
  selectRegion: () => ipcRenderer.invoke('region:select'),
  getDisplays: () => ipcRenderer.invoke('app:get-displays'),
  startActive: () => ipcRenderer.invoke('app:start-active'),
});

