const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('monkeSelector', {
  onInit: (cb) => ipcRenderer.on('selector:init', (_e, payload) => cb(payload)),
  complete: (region) => ipcRenderer.send('region:complete', region),
});

