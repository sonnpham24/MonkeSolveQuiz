const path = require('path');
const { createPowershellWorker } = require('./psWorkerTransport');

function createMouseHookTransport() {
  return createPowershellWorker(path.join(__dirname, 'win32MouseHookWorker.ps1'));
}

function parseMouseHotkey(accelerator) {
  if (typeof accelerator !== 'string') return null;
  const parts = accelerator.split('+').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;

  const last = parts[parts.length - 1].toLowerCase();
  if (last !== 'mouse4' && last !== 'mouse5') return null;

  let ctrl = false;
  let alt = false;
  let shift = false;
  for (let i = 0; i < parts.length - 1; i++) {
    const mod = parts[i].toLowerCase();
    if (mod === 'commandorcontrol' || mod === 'ctrl' || mod === 'control') {
      ctrl = true;
    } else if (mod === 'alt') {
      alt = true;
    } else if (mod === 'shift') {
      shift = true;
    } else {
      return null;
    }
  }

  return {
    button: last === 'mouse4' ? 1 : 2,
    ctrl,
    alt,
    shift,
  };
}

class HotkeyManager {
  constructor(globalShortcut, { createMouseTransport } = {}) {
    this.globalShortcut = globalShortcut;
    this.createMouseTransport = createMouseTransport === undefined
      ? (process.platform === 'win32' ? createMouseHookTransport : null)
      : createMouseTransport;
    this.registered = [];
    this.mouseTransport = null;
    this.mouseReady = false;
    this.mouseHandler = null;
    this.pendingMouseCommand = null;
    this.disposed = false;
  }

  ensureMouseWorker() {
    if (this.disposed || !this.createMouseTransport) return null;
    if (this.mouseTransport) return this.mouseTransport;

    const transport = this.createMouseTransport();
    this.mouseTransport = transport;
    this.mouseReady = false;

    transport.onLine((line) => {
      if (line === 'READY') {
        this.mouseReady = true;
        if (this.pendingMouseCommand) {
          transport.send(this.pendingMouseCommand);
        }
        return;
      }
      if (line.startsWith('TRIG ')) {
        this.mouseHandler?.();
      }
    });

    const resetTransport = () => {
      if (this.mouseTransport === transport) {
        this.mouseTransport = null;
        this.mouseReady = false;
      }
    };
    transport.onError(resetTransport);
    transport.onExit(resetTransport);
    return transport;
  }

  sendMouseCommand(cmd) {
    this.pendingMouseCommand = cmd;
    const transport = this.ensureMouseWorker();
    if (transport && this.mouseReady) {
      transport.send(cmd);
    }
  }

  unregisterAll() {
    for (const acc of this.registered) {
      try {
        this.globalShortcut.unregister(acc);
      } catch {
        // Ignore cleanup errors for already-unregistered shortcuts.
      }
    }
    this.registered = [];
    this.mouseHandler = null;
    this.pendingMouseCommand = 'CLEAR';
    if (this.mouseTransport && this.mouseReady) {
      this.mouseTransport.send('CLEAR');
    }
  }

  registerAll(hotkeys, handlers) {
    this.unregisterAll();
    const failures = [];
    const seen = new Set();

    const entries = [
      { key: 'solve', accelerator: hotkeys.solve, handler: handlers.solve },
      { key: 'toggleVisibility', accelerator: hotkeys.toggleVisibility, handler: handlers.toggleVisibility },
      { key: 'toggleMove', accelerator: hotkeys.toggleMove, handler: handlers.toggleMove },
      { key: 'autoClick', accelerator: hotkeys.autoClick, handler: handlers.autoClick },
    ];

    for (const entry of entries) {
      const acc = typeof entry.accelerator === 'string' ? entry.accelerator.trim() : '';
      if (!acc || typeof entry.handler !== 'function') continue;

      if (seen.has(acc.toLowerCase())) {
        failures.push({ key: entry.key, accelerator: acc, reason: 'duplicate' });
        continue;
      }
      seen.add(acc.toLowerCase());

      const mouseSpec = parseMouseHotkey(acc);
      if (mouseSpec) {
        if (entry.key !== 'solve') {
          failures.push({ key: entry.key, accelerator: acc, reason: 'mouse_only_solve' });
          continue;
        }
        if (!this.createMouseTransport) {
          failures.push({ key: entry.key, accelerator: acc, reason: 'unsupported' });
          continue;
        }
        this.mouseHandler = entry.handler;
        this.sendMouseCommand(
          `SET ${mouseSpec.button} ${mouseSpec.ctrl ? 1 : 0} ${mouseSpec.alt ? 1 : 0} ${mouseSpec.shift ? 1 : 0}`
        );
        continue;
      }

      try {
        const ok = this.globalShortcut.register(acc, entry.handler);
        if (ok) {
          this.registered.push(acc);
        } else {
          failures.push({ key: entry.key, accelerator: acc, reason: 'unavailable' });
        }
      } catch (err) {
        failures.push({ key: entry.key, accelerator: acc, reason: err?.message || 'invalid' });
      }
    }

    return { ok: failures.length === 0, failures };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.unregisterAll();
    if (this.mouseTransport) {
      this.mouseTransport.dispose();
      this.mouseTransport = null;
      this.mouseReady = false;
    }
  }
}

module.exports = {
  HotkeyManager,
  parseMouseHotkey,
  createMouseHookTransport,
};

