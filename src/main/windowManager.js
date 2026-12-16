const path = require('path');
const { clampOverlayPosition, resolveOverlayPosition } = require('./regionMath');

class WindowManager {
  constructor({ BrowserWindow, screen, nativeImage, iconBuffer }) {
    this.BrowserWindow = BrowserWindow;
    this.screen = screen;
    this.nativeImage = nativeImage;
    this.iconBuffer = iconBuffer;

    this.launcherWindow = null;
    this.overlayWindow = null;
    this.selectorWindow = null;
    this.isQuitting = false;
  }

  getAppIcon() {
    if (!this.iconBuffer || !this.nativeImage) return undefined;
    return this.nativeImage.createFromBuffer(this.iconBuffer);
  }

  createLauncherWindow() {
    if (this.launcherWindow && !this.launcherWindow.isDestroyed()) {
      return this.launcherWindow;
    }

    this.launcherWindow = new this.BrowserWindow({
      width: 860,
      height: 560,
      minWidth: 740,
      minHeight: 520,
      title: 'MonkeSolveQuiz',
      icon: this.getAppIcon(),
      backgroundColor: '#0e0d0c',
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'launcherPreload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    this.launcherWindow.loadFile(path.join(__dirname, '..', 'renderer', 'launcher', 'index.html'));
    this.launcherWindow.on('app-command', (ev, cmd) => {
      if (cmd === 'browser-backward' || cmd === 'browser-forward') {
        ev.preventDefault();
      }
    });
    this.launcherWindow.on('closed', () => {
      this.launcherWindow = null;
    });
    return this.launcherWindow;
  }

  showLauncher() {
    const win = this.createLauncherWindow();
    win.setSkipTaskbar(false);
    win.show();
    win.focus();
  }

  hideLauncher() {
    if (this.launcherWindow && !this.launcherWindow.isDestroyed()) {
      this.launcherWindow.setSkipTaskbar(true);
      this.launcherWindow.hide();
    }
  }

  ensureOverlayWindow(overlayConfig) {
    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
      return this.overlayWindow;
    }

    const pos = this.getClampedOverlayPos(overlayConfig);
    this.overlayWindow = new this.BrowserWindow({
      x: pos.x,
      y: pos.y,
      width: overlayConfig.maxWidth || 320,
      height: 120,
      frame: false,
      transparent: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'overlayPreload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    this.overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    this.overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    this.overlayWindow.loadFile(path.join(__dirname, '..', 'renderer', 'overlay', 'index.html'));
    this.overlayWindow.on('closed', () => {
      this.overlayWindow = null;
    });
    return this.overlayWindow;
  }

  getClampedOverlayPos(overlayConfig) {
    const hasCoords = overlayConfig.x !== null && overlayConfig.x !== undefined && overlayConfig.y !== null && overlayConfig.y !== undefined;
    const targetDisplay = hasCoords
      ? this.screen.getDisplayNearestPoint({ x: overlayConfig.x, y: overlayConfig.y })
      : this.screen.getPrimaryDisplay();
    const curHeight = this.overlayWindow && !this.overlayWindow.isDestroyed()
      ? this.overlayWindow.getSize()[1]
      : null;
    return resolveOverlayPosition(overlayConfig, targetDisplay.workArea, targetDisplay.bounds, curHeight);
  }

  showOverlay(overlayConfig) {
    const win = this.ensureOverlayWindow(overlayConfig);
    this.applyOverlayConfig(overlayConfig);
    win.showInactive();
  }

  hideOverlay() {
    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
      this.overlayWindow.hide();
    }
  }

  applyOverlayConfig(overlayConfig) {
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) return;
    const pos = this.getClampedOverlayPos(overlayConfig);
    const [, curH] = this.overlayWindow.getSize();
    this.overlayWindow.setSize(overlayConfig.maxWidth || 320, curH);
    this.overlayWindow.setPosition(pos.x, pos.y);
    this.overlayWindow.setContentProtection(Boolean(overlayConfig.excludeFromCapture));
    this.overlayWindow.webContents.send('overlay:config', overlayConfig);
  }

  setOverlayLocked(locked) {
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) return;
    if (locked) {
      this.overlayWindow.setIgnoreMouseEvents(true, { forward: true });
      this.overlayWindow.setFocusable(false);
    } else {
      this.overlayWindow.setIgnoreMouseEvents(false);
      this.overlayWindow.setFocusable(true);
    }
  }

  resizeOverlayHeight(height) {
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) return;
    const [w] = this.overlayWindow.getSize();
    const clampedH = Math.max(44, Math.min(280, Math.round(height)));
    this.overlayWindow.setSize(w, clampedH);
  }

  moveOverlayTo(x, y) {
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) return null;
    const [w, h] = this.overlayWindow.getSize();
    const display = this.screen.getDisplayNearestPoint({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) });
    const clamped = clampOverlayPosition(x, y, { width: w, height: h }, display.bounds);
    this.overlayWindow.setPosition(clamped.x, clamped.y);
    return clamped;
  }

  getOverlayBounds() {
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) return null;
    return this.overlayWindow.getBounds();
  }

  sendOverlayState(state) {
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) return;
    this.overlayWindow.webContents.send('overlay:state', state);
  }

  openRegionSelector(mode = 'region') {
    return new Promise((resolve) => {
      if (this.selectorWindow && !this.selectorWindow.isDestroyed()) {
        this.selectorWindow.close();
      }

      const cursor = this.screen.getCursorScreenPoint();
      const targetDisplay = this.screen.getDisplayNearestPoint(cursor) || this.screen.getPrimaryDisplay();
      const { x, y, width, height } = targetDisplay.bounds;

      this.selectorWindow = new this.BrowserWindow({
        x,
        y,
        width,
        height,
        frame: false,
        transparent: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: false,
        movable: false,
        fullscreenable: false,
        webPreferences: {
          preload: path.join(__dirname, '..', 'preload', 'selectorPreload.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false,
        },
      });

      this.selectorWindow.setAlwaysOnTop(true, 'screen-saver');
      this.selectorWindow.loadFile(path.join(__dirname, '..', 'renderer', 'region-selector', 'index.html'));
      this.selectorWindow.webContents.once('did-finish-load', () => {
        this.selectorWindow?.webContents.send('selector:init', {
          mode,
          displayId: targetDisplay.id,
          bounds: targetDisplay.bounds,
        });
      });

      let settled = false;
      const finish = (region) => {
        if (settled) return;
        settled = true;
        if (this.selectorWindow && !this.selectorWindow.isDestroyed()) {
          this.selectorWindow.close();
        }
        this.selectorWindow = null;
        resolve(region || null);
      };

      this._selectorResolve = finish;
      this.selectorWindow.on('closed', () => {
        this.selectorWindow = null;
        if (!settled) {
          settled = true;
          resolve(null);
        }
      });
    });
  }

  resolveRegionSelector(region) {
    if (this._selectorResolve) {
      const fn = this._selectorResolve;
      this._selectorResolve = null;
      fn(region);
    }
  }

  sendLauncherConfig(config) {
    if (!this.launcherWindow || this.launcherWindow.isDestroyed()) return;
    this.launcherWindow.webContents.send('config:updated', config);
  }

  sendLauncherUpdaterState(state) {
    if (!this.launcherWindow || this.launcherWindow.isDestroyed()) return;
    this.launcherWindow.webContents.send('updater:status', state);
  }

  sendLauncherAutoClickState(state) {
    if (!this.launcherWindow || this.launcherWindow.isDestroyed()) return;
    this.launcherWindow.webContents.send('autoclick:state', state);
  }

  destroyAll() {
    for (const win of [this.selectorWindow, this.overlayWindow, this.launcherWindow]) {
      if (win && !win.isDestroyed()) {
        win.destroy();
      }
    }
  }
}

module.exports = {
  WindowManager,
};

