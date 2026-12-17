const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('monkeLauncher', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (patch) => ipcRenderer.invoke('config:save', patch),
  onConfigUpdated: (cb) => ipcRenderer.on('config:updated', (_e, cfg) => cb(cfg)),
  testKey: (payload) => ipcRenderer.invoke('solver:test-key', payload),
  listModels: (payload) => ipcRenderer.invoke('solver:list-models', payload),
  selectRegion: () => ipcRenderer.invoke('region:select'),
  getDisplays: () => ipcRenderer.invoke('app:get-displays'),
  startActive: () => ipcRenderer.invoke('app:start-active'),
  getVersion: () => ipcRenderer.invoke('app:get-version'),
  getUpdaterState: () => ipcRenderer.invoke('updater:get-state'),
  checkUpdates: () => ipcRenderer.invoke('updater:check'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  onUpdaterStatus: (cb) => ipcRenderer.on('updater:status', (_e, state) => cb(state)),
  getAutoClickState: () => ipcRenderer.invoke('autoclick:get-state'),
  toggleAutoClick: () => ipcRenderer.invoke('autoclick:toggle'),
  pickClickPoint: () => ipcRenderer.invoke('autoclick:pick-point'),
  onAutoClickState: (cb) => ipcRenderer.on('autoclick:state', (_e, state) => cb(state)),
  pauseHotkeys: () => ipcRenderer.invoke('hotkeys:pause'),
  resumeHotkeys: () => ipcRenderer.invoke('hotkeys:resume'),
});
