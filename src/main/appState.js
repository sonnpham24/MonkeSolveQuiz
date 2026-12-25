class AppStateController {
  constructor({ configStore, captureService, solver, windowManager, hotkeyManager, trayManager, clipboard, autoClickEngine = null }) {
    this.configStore = configStore;
    this.captureService = captureService;
    this.solver = solver;
    this.windowManager = windowManager;
    this.hotkeyManager = hotkeyManager;
    this.trayManager = trayManager;
    this.clipboard = clipboard;
    this.autoClickEngine = autoClickEngine;

    this.mode = 'setup'; // 'setup' | 'active'
    this.overlayVisible = false;
    this.overlayUnlocked = false;
    this.hotkeysPaused = false;
    this.inFlightAbort = null;
    this.solveSeq = 0;
    this.cachedConfig = null;
    this.activeKeySlot = 'primary'; // 'primary' | 'secondary'
    this.lastOverlayState = {
      status: 'idle',
      text: 'Sẵn sàng',
      unlocked: false,
      copied: false,
    };
  }

  getConfig() {
    if (!this.cachedConfig) {
      this.cachedConfig = this.configStore.load();
    }
    return this.cachedConfig;
  }

  updateConfig(patch) {
    const next = this.configStore.save(patch);
    this.cachedConfig = next;
    this.windowManager.applyOverlayConfig(next.overlay);
    this.syncAutoClickArm(next);
    this.refreshTray();
    if (!this.hotkeysPaused) {
      if (this.mode === 'active') {
        const hotkeyResult = this.registerActiveHotkeys(next);
        return { config: next, hotkeyResult };
      }
      const hotkeyResult = this.syncSetupHotkeys(next);
      return { config: next, hotkeyResult };
    }
    return { config: next, hotkeyResult: { ok: true, failures: [] } };
  }

  syncSetupHotkeys() {
    this.hotkeyManager.unregisterAll();
    return { ok: true, failures: [] };
  }

  pauseHotkeys() {
    this.hotkeysPaused = true;
    this.hotkeyManager.unregisterAll();
  }

  resumeHotkeys() {
    this.hotkeysPaused = false;
    const cfg = this.getConfig();
    return this.mode === 'active' ? this.registerActiveHotkeys(cfg) : this.syncSetupHotkeys(cfg);
  }

  registerActiveHotkeys(config) {
    const hotkeys = config.hotkeys || config;
    return this.hotkeyManager.registerAll(
      hotkeys,
      {
        solve: () => this.solveCurrentScreen(),
        toggleVisibility: () => this.toggleOverlayVisibility(),
        toggleMove: () => this.toggleOverlayUnlock(),
      }
    );
  }

  startActive() {
    const config = this.getConfig();
    if (!config.apiKey) {
      return { ok: false, message: 'Vui lòng nhập Gemini API key trước khi bắt đầu' };
    }

    this.mode = 'active';
    this.overlayVisible = true;
    this.overlayUnlocked = false;
    this.activeKeySlot = 'primary';

    this.windowManager.hideLauncher();
    this.windowManager.showOverlay(config.overlay);
    this.windowManager.setOverlayLocked(true);
    this.pushOverlayState({
      status: 'idle',
      text: `Sẵn sàng (${config.hotkeys.solve.replace('CommandOrControl', 'Ctrl')})`,
      unlocked: false,
      copied: false,
    });

    const hotkeyResult = this.registerActiveHotkeys(config);
    this.trayManager.ensureCreated(this.getTrayHandlers());
    this.syncAutoClickArm(config);
    this.refreshTray();
    this.captureService?.prewarm?.().catch?.(() => {});
    this.verifySecondaryModelInBackground(config);

    if (!hotkeyResult.ok) {
      const failedNames = hotkeyResult.failures.map((f) => f.accelerator).join(', ');
      this.pushOverlayState({
        status: 'error',
        text: `Trùng phím tắt: ${failedNames}`,
        unlocked: false,
        copied: false,
      });
    }

    return { ok: true, hotkeyResult };
  }

  openSetup() {
    this.abortInFlight();
    if (this.overlayUnlocked) {
      const bounds = this.windowManager.getOverlayBounds?.();
      if (bounds) {
        this.saveOverlayPosition(bounds.x, bounds.y);
      }
    }
    this.mode = 'setup';
    this.overlayVisible = false;
    this.overlayUnlocked = false;
    this.activeKeySlot = 'primary';
    this.syncAutoClickArm();
    this.syncSetupHotkeys();
    this.windowManager.hideOverlay();
    this.windowManager.showLauncher();
    this.windowManager.sendLauncherConfig?.(this.getConfig());
    this.refreshTray();
  }

  refreshTray() {
    const cfg = this.getConfig();
    this.trayManager.refresh({
      mode: this.mode,
      overlayVisible: this.overlayVisible,
      overlayUnlocked: this.overlayUnlocked,
      autoClickEnabled: cfg.autoClick?.enabled !== false,
    });
  }

  syncAutoClickArm(config = this.getConfig()) {
    if (!this.autoClickEngine) return false;
    const shouldArm = this.mode === 'active' && !this.overlayUnlocked && config.autoClick?.enabled !== false;
    if (shouldArm) {
      Promise.resolve(this.autoClickEngine.arm?.(config.autoClick))
        .then((ok) => {
          if (!ok && this.mode === 'active' && !this.overlayUnlocked && config.autoClick?.enabled !== false) {
            const err = this.autoClickEngine.getState?.().error;
            if (err) {
              this.pushOverlayState({
                status: 'error',
                text: `AutoClick lỗi: ${err}`,
                unlocked: this.overlayUnlocked,
                copied: false,
              });
            }
          }
        })
        .catch(() => {});
      return true;
    }
    this.autoClickEngine.disarm?.();
    return false;
  }

  toggleAutoClickEnabled() {
    const cfg = this.getConfig();
    const nextEnabled = !(cfg.autoClick?.enabled !== false);
    const { config } = this.updateConfig({ autoClick: { enabled: nextEnabled } });
    this.windowManager.sendLauncherConfig?.(config);
    return nextEnabled;
  }

  toggleOverlayVisibility() {
    if (this.mode !== 'active') return false;
    this.overlayVisible = !this.overlayVisible;
    if (this.overlayVisible) {
      this.windowManager.showOverlay(this.getConfig().overlay);
      this.windowManager.setOverlayLocked(!this.overlayUnlocked);
      this.windowManager.sendOverlayState(this.lastOverlayState);
    } else {
      this.windowManager.hideOverlay();
    }
    this.refreshTray();
    return this.overlayVisible;
  }

  toggleOverlayUnlock() {
    if (this.mode !== 'active') return false;
    if (!this.overlayVisible) {
      this.overlayVisible = true;
      this.windowManager.showOverlay(this.getConfig().overlay);
    }
    this.overlayUnlocked = !this.overlayUnlocked;
    this.windowManager.setOverlayLocked(!this.overlayUnlocked);
    this.syncAutoClickArm();
    if (!this.overlayUnlocked) {
      const bounds = this.windowManager.getOverlayBounds?.();
      if (bounds) {
        this.saveOverlayPosition(bounds.x, bounds.y);
      }
    }
    this.pushOverlayState({
      ...this.lastOverlayState,
      unlocked: this.overlayUnlocked,
    });
    this.refreshTray();
    return this.overlayUnlocked;
  }

  saveOverlayPosition(x, y) {
    const next = this.configStore.save({ overlay: { corner: 'custom', x, y } });
    this.cachedConfig = next;
    this.windowManager.sendLauncherConfig?.(next);
    return next.overlay;
  }

  verifySecondaryModelInBackground(config) {
    if (!config?.secondaryApiKey || !this.solver?.testApiKey) return;
    const model = config.secondaryModel || config.model;
    Promise.resolve()
      .then(() => this.solver.testApiKey({ apiKey: config.secondaryApiKey, model, preferLite: true }))
      .then((res) => {
        if (res && !res.ok && res.notFoundModel && res.suggestedModel && res.suggestedModel !== model) {
          const next = this.configStore.save({ secondaryModel: res.suggestedModel });
          this.cachedConfig = next;
          this.windowManager.sendLauncherConfig?.(next);
        }
      })
      .catch(() => {});
  }

  pushOverlayState(state) {
    this.lastOverlayState = state;
    this.windowManager.sendOverlayState(state);
  }

  abortInFlight() {
    if (this.inFlightAbort) {
      this.inFlightAbort.abort();
      this.inFlightAbort = null;
    }
  }

  async solveCurrentScreen() {
    if (this.mode !== 'active') return null;

    const config = this.getConfig();
    if (!config.apiKey) {
      this.pushOverlayState({
        status: 'error',
        text: 'Thiếu API key',
        unlocked: this.overlayUnlocked,
        copied: false,
      });
      return null;
    }

    this.abortInFlight();
    const controller = new AbortController();
    this.inFlightAbort = controller;
    const seq = ++this.solveSeq;

    if (!this.overlayVisible) {
      this.overlayVisible = true;
      this.windowManager.showOverlay(config.overlay);
      this.windowManager.setOverlayLocked(!this.overlayUnlocked);
    }

    this.pushOverlayState({
      status: 'solving',
      text: 'Đang giải...',
      unlocked: this.overlayUnlocked,
      copied: false,
    });

    const hasBackup = Boolean(config.secondaryApiKey && config.secondaryApiKey !== config.apiKey);
    const usedSlot = this.activeKeySlot === 'secondary' && hasBackup ? 'secondary' : 'primary';
    const activeApiKey = usedSlot === 'secondary' ? config.secondaryApiKey : config.apiKey;
    const activeModel = usedSlot === 'secondary' ? (config.secondaryModel || config.model) : config.model;

    try {
      const imageBuffer = await this.captureService.capture(config);
      if (controller.signal.aborted || seq !== this.solveSeq) return null;

      const result = await this.solver.solveQuizImage({
        apiKey: activeApiKey,
        model: activeModel,
        useSearchGrounding: config.useSearchGrounding,
        imageBuffer,
        mimeType: 'image/jpeg',
        signal: controller.signal,
      });

      if (controller.signal.aborted || seq !== this.solveSeq) return null;

      let copied = false;
      if (result.status === 'ok' && config.overlay.autoCopy && result.answer) {
        this.clipboard.writeText(result.answer);
        copied = true;
      }

      this.pushOverlayState({
        status: result.status === 'ok' ? 'answered' : 'error',
        text: result.answer,
        unlocked: this.overlayUnlocked,
        copied,
      });
      return result;
    } catch (err) {
      if (err?.name === 'AbortError' || controller.signal.aborted || seq !== this.solveSeq) {
        return null;
      }
      if (err?.status === 503 && hasBackup) {
        this.activeKeySlot = usedSlot === 'secondary' ? 'primary' : 'secondary';
      }
      const msg = err?.message || 'Lỗi giải câu hỏi';
      console.error('[MonkeSolveQuiz]', msg);
      this.pushOverlayState({
        status: 'error',
        text: msg,
        unlocked: this.overlayUnlocked,
        copied: false,
      });
      return null;
    } finally {
      if (this.inFlightAbort === controller) {
        this.inFlightAbort = null;
      }
    }
  }

  getTrayHandlers() {
    return {
      onOpenSetup: () => this.openSetup(),
      onToggleVisibility: () => this.toggleOverlayVisibility(),
      onToggleUnlock: () => this.toggleOverlayUnlock(),
      onSolve: () => this.solveCurrentScreen(),
      onToggleAutoClick: () => this.toggleAutoClickEnabled(),
    };
  }
}

module.exports = {
  AppStateController,
};

