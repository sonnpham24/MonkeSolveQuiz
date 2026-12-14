class AppStateController {
  constructor({ configStore, captureService, solver, windowManager, hotkeyManager, trayManager, clipboard }) {
    this.configStore = configStore;
    this.captureService = captureService;
    this.solver = solver;
    this.windowManager = windowManager;
    this.hotkeyManager = hotkeyManager;
    this.trayManager = trayManager;
    this.clipboard = clipboard;

    this.mode = 'setup'; // 'setup' | 'active'
    this.overlayVisible = false;
    this.overlayUnlocked = false;
    this.inFlightAbort = null;
    this.solveSeq = 0;
    this.lastOverlayState = {
      status: 'idle',
      text: 'Sẵn sàng',
      unlocked: false,
      copied: false,
    };
  }

  getConfig() {
    return this.configStore.load();
  }

  updateConfig(patch) {
    const next = this.configStore.save(patch);
    this.windowManager.applyOverlayConfig(next.overlay);
    if (this.mode === 'active') {
      const hotkeyResult = this.registerActiveHotkeys(next.hotkeys);
      return { config: next, hotkeyResult };
    }
    return { config: next, hotkeyResult: { ok: true, failures: [] } };
  }

  registerActiveHotkeys(hotkeys) {
    return this.hotkeyManager.registerAll(hotkeys, {
      solve: () => this.solveCurrentScreen(),
      toggleVisibility: () => this.toggleOverlayVisibility(),
      toggleMove: () => this.toggleOverlayUnlock(),
    });
  }

  startActive() {
    const config = this.getConfig();
    if (!config.apiKey) {
      return { ok: false, message: 'Vui lòng nhập Gemini API key trước khi bắt đầu' };
    }

    this.mode = 'active';
    this.overlayVisible = true;
    this.overlayUnlocked = false;

    this.windowManager.hideLauncher();
    this.windowManager.showOverlay(config.overlay);
    this.windowManager.setOverlayLocked(true);
    this.pushOverlayState({
      status: 'idle',
      text: `Sẵn sàng (${config.hotkeys.solve.replace('CommandOrControl', 'Ctrl')})`,
      unlocked: false,
      copied: false,
    });

    const hotkeyResult = this.registerActiveHotkeys(config.hotkeys);
    this.trayManager.ensureCreated(this.getTrayHandlers());
    this.trayManager.refresh({
      mode: this.mode,
      overlayVisible: this.overlayVisible,
      overlayUnlocked: this.overlayUnlocked,
    });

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
    this.mode = 'setup';
    this.overlayVisible = false;
    this.overlayUnlocked = false;
    this.hotkeyManager.unregisterAll();
    this.windowManager.hideOverlay();
    this.windowManager.showLauncher();
    this.trayManager.refresh({
      mode: this.mode,
      overlayVisible: false,
      overlayUnlocked: false,
    });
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
    this.trayManager.refresh({
      mode: this.mode,
      overlayVisible: this.overlayVisible,
      overlayUnlocked: this.overlayUnlocked,
    });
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
    this.pushOverlayState({
      ...this.lastOverlayState,
      unlocked: this.overlayUnlocked,
    });
    this.trayManager.refresh({
      mode: this.mode,
      overlayVisible: this.overlayVisible,
      overlayUnlocked: this.overlayUnlocked,
    });
    return this.overlayUnlocked;
  }

  saveOverlayPosition(x, y) {
    const next = this.configStore.save({ overlay: { x, y } });
    return next.overlay;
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

    try {
      const imageBuffer = await this.captureService.capture(config);
      if (controller.signal.aborted || seq !== this.solveSeq) return null;

      const result = await this.solver.solveQuizImage({
        apiKey: config.apiKey,
        model: config.model,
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
    };
  }
}

module.exports = {
  AppStateController,
};

