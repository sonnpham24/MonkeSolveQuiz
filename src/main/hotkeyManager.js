class HotkeyManager {
  constructor(globalShortcut) {
    this.globalShortcut = globalShortcut;
    this.registered = [];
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
}

module.exports = {
  HotkeyManager,
};

