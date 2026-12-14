const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('monkeOverlay', {
  notifyReady: () => ipcRenderer.send('overlay:ready'),
  resizeHeight: (height) => ipcRenderer.send('overlay:resize', height),
  moveTo: (x, y) => ipcRenderer.send('overlay:move', { x, y }),
  finishMove: () => ipcRenderer.send('overlay:move-end'),
  lockOverlay: () => ipcRenderer.send('overlay:lock'),
  onState: (cb) => ipcRenderer.on('overlay:state', (_e, state) => cb(state)),
  onConfig: (cb) => ipcRenderer.on('overlay:config', (_e, config) => cb(config)),
});

