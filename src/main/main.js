const path = require('path');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  desktopCapturer,
  screen,
  clipboard,
  safeStorage,
  ipcMain,
} = require('electron');

const { ConfigStore } = require('./configStore');
const { CaptureService } = require('./captureService');
const { solveQuizImage, testApiKey } = require('./geminiSolver');
const { HotkeyManager } = require('./hotkeyManager');
const { TrayManager, createMonkeyPngBuffer } = require('./trayManager');
const { WindowManager } = require('./windowManager');
const { AppStateController } = require('./appState');
const { UpdaterManager } = require('./updaterManager');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  autoUpdater = null;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  let controller = null;
  let windowManager = null;
  let hotkeyManager = null;
  let trayManager = null;

  app.on('second-instance', () => {
    if (controller) {
      controller.openSetup();
    }
  });

  app.whenReady().then(() => {
    const configStore = new ConfigStore({
      filePath: path.join(app.getPath('userData'), 'config.json'),
      safeStorage,
    });
    const captureService = new CaptureService({ desktopCapturer, screen });
    hotkeyManager = new HotkeyManager(globalShortcut);
    trayManager = new TrayManager({ Tray, Menu, nativeImage, app });
    windowManager = new WindowManager({
      BrowserWindow,
      screen,
      nativeImage,
      iconBuffer: createMonkeyPngBuffer(64),
    });

    controller = new AppStateController({
      configStore,
      captureService,
      solver: { solveQuizImage },
      windowManager,
      hotkeyManager,
      trayManager,
      clipboard,
    });

    const updaterManager = new UpdaterManager({
      autoUpdater,
      isPackaged: app.isPackaged,
      currentVersion: app.getVersion(),
      getMode: () => controller?.mode || 'setup',
      onStatus: (state) => windowManager.sendLauncherUpdaterState(state),
    });
    updaterManager.init();

    ipcMain.handle('config:get', () => controller.getConfig());
    ipcMain.handle('config:save', (_e, patch) => controller.updateConfig(patch));
    ipcMain.handle('solver:test-key', (_e, { apiKey, model }) => testApiKey({ apiKey, model }));
    ipcMain.handle('app:start-active', () => controller.startActive());
    ipcMain.handle('app:get-version', () => app.getVersion());
    ipcMain.handle('updater:get-state', () => updaterManager.getState());
    ipcMain.handle('updater:check', () => updaterManager.checkForUpdates(true));
    ipcMain.handle('updater:install', () => updaterManager.installUpdate());
    ipcMain.handle('app:get-displays', () => {
      const primary = screen.getPrimaryDisplay();
      return {
        primaryWorkArea: primary.workArea,
        displays: screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, workArea: d.workArea })),
      };
    });

    ipcMain.handle('region:select', async () => {
      windowManager.hideLauncher();
      const region = await windowManager.openRegionSelector();
      windowManager.showLauncher();
      if (region) {
        return controller.updateConfig({
          captureMode: 'region',
          captureRegion: region,
        }).config;
      }
      return controller.getConfig();
    });

    ipcMain.on('region:complete', (_e, region) => {
      windowManager.resolveRegionSelector(region);
    });

    ipcMain.on('overlay:ready', () => {
      const cfg = controller.getConfig();
      windowManager.applyOverlayConfig(cfg.overlay);
      windowManager.sendOverlayState(controller.lastOverlayState);
    });

    ipcMain.on('overlay:resize', (_e, height) => {
      windowManager.resizeOverlayHeight(height);
    });

    ipcMain.on('overlay:move', (_e, { x, y }) => {
      windowManager.moveOverlayTo(x, y);
    });

    ipcMain.on('overlay:move-end', () => {
      const bounds = windowManager.getOverlayBounds();
      if (bounds) {
        controller.saveOverlayPosition(bounds.x, bounds.y);
      }
    });

    ipcMain.on('overlay:lock', () => {
      if (controller.overlayUnlocked) {
        controller.toggleOverlayUnlock();
      }
    });

    if (process.env.MONKE_SMOKE_TEST === '1') {
      const win = windowManager.createLauncherWindow();
      win.webContents.once('did-finish-load', () => {
        app.exit(0);
      });
      return;
    }

    windowManager.showLauncher();
    if (app.isPackaged) {
      updaterManager.checkForUpdates(false);
    }
  });

  app.on('window-all-closed', () => {
    if (controller?.mode === 'active') {
      return;
    }
    app.quit();
  });

  app.on('will-quit', () => {
    hotkeyManager?.unregisterAll();
    trayManager?.destroy();
    windowManager?.destroyAll();
  });
}

