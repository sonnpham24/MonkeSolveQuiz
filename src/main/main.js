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
const { solveQuizImage, testApiKey, listAvailableModels } = require('./geminiSolver');
const { HotkeyManager } = require('./hotkeyManager');
const { TrayManager, createMonkeyPngBuffer } = require('./trayManager');
const { WindowManager } = require('./windowManager');
const { AppStateController } = require('./appState');
const { UpdaterManager } = require('./updaterManager');
const { AutoClickEngine } = require('./autoClickEngine');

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
  let captureService = null;
  let windowManager = null;
  let hotkeyManager = null;
  let trayManager = null;
  let autoClickEngine = null;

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
    captureService = new CaptureService({ desktopCapturer, screen });
    hotkeyManager = new HotkeyManager(globalShortcut);
    trayManager = new TrayManager({ Tray, Menu, nativeImage, app });
    windowManager = new WindowManager({
      BrowserWindow,
      screen,
      nativeImage,
      iconBuffer: createMonkeyPngBuffer(64),
    });

    autoClickEngine = new AutoClickEngine({
      onState: (state) => {
        windowManager?.sendLauncherAutoClickState(state);
        controller?.refreshTray();
      },
    });

    controller = new AppStateController({
      configStore,
      captureService,
      solver: { solveQuizImage, testApiKey },
      windowManager,
      hotkeyManager,
      trayManager,
      clipboard,
      autoClickEngine,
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
    ipcMain.handle('solver:test-key', (_e, { apiKey, model, preferLite }) => testApiKey({ apiKey, model, preferLite }));
    ipcMain.handle('solver:list-models', (_e, { apiKey }) => listAvailableModels({ apiKey }));
    ipcMain.handle('app:start-active', () => controller.startActive());
    ipcMain.handle('app:get-version', () => app.getVersion());
    ipcMain.handle('updater:get-state', () => updaterManager.getState());
    ipcMain.handle('updater:check', () => updaterManager.checkForUpdates(true));
    ipcMain.handle('updater:install', () => updaterManager.installUpdate());
    ipcMain.handle('autoclick:get-state', () => controller.getAutoClickState());
    ipcMain.handle('autoclick:toggle', () => controller.toggleAutoClick());
    ipcMain.handle('autoclick:start', () => controller.startAutoClick());
    ipcMain.handle('autoclick:stop', () => controller.stopAutoClick());
    ipcMain.handle('hotkeys:pause', () => controller.pauseHotkeys());
    ipcMain.handle('hotkeys:resume', () => controller.resumeHotkeys());

    ipcMain.handle('autoclick:pick-point', async () => {
      controller.pauseHotkeys();
      windowManager.hideLauncher();
      const dipPoint = await windowManager.openRegionSelector('point');
      windowManager.showLauncher();
      controller.resumeHotkeys();
      if (dipPoint && Number.isFinite(dipPoint.x) && Number.isFinite(dipPoint.y)) {
        const physical = screen.dipToScreenPoint({ x: dipPoint.x, y: dipPoint.y });
        return controller.updateConfig({
          autoClick: {
            positionMode: 'fixed',
            fixedX: Math.round(physical.x),
            fixedY: Math.round(physical.y),
          },
        }).config;
      }
      return controller.getConfig();
    });
    ipcMain.handle('app:get-displays', () => {
      const primary = screen.getPrimaryDisplay();
      return {
        primaryWorkArea: primary.workArea,
        displays: screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, workArea: d.workArea })),
      };
    });

    ipcMain.handle('region:select', async () => {
      controller.pauseHotkeys();
      windowManager.hideLauncher();
      const region = await windowManager.openRegionSelector('region');
      windowManager.showLauncher();
      controller.resumeHotkeys();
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
    controller.syncSetupHotkeys();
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
    captureService?.dispose();
    autoClickEngine?.dispose();
    hotkeyManager?.dispose();
    trayManager?.destroy();
    windowManager?.destroyAll();
  });
}

