const path = require('path');
const { DEFAULT_HOLD_MS, DEFAULT_INTERVAL_MS } = require('./clickConfig');
const { createPowershellWorker } = require('./psWorkerTransport');

function createPowershellTransport() {
  return createPowershellWorker(path.join(__dirname, 'win32ClickWorker.ps1'));
}

class AutoClickEngine {
  constructor({ createTransport = createPowershellTransport, onState = () => {} } = {}) {
    this.createTransport = createTransport;
    this.onState = onState;
    this.transport = null;
    this.readyPromise = null;
    this.disposed = false;
    this.state = {
      armed: false,
      running: false,
      error: null,
    };
  }

  getState() {
    return { ...this.state };
  }

  emitState(patch) {
    this.state = { ...this.state, ...patch };
    this.onState(this.getState());
  }

  ensureWorker() {
    if (this.transport && this.readyPromise) {
      return this.readyPromise;
    }

    const transport = this.createTransport();
    this.transport = transport;

    this.readyPromise = new Promise((resolve, reject) => {
      let settled = false;

      transport.onLine((line) => {
        if (line === 'READY') {
          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }
        if (line === 'ACTIVE 1') {
          this.emitState({ running: true });
          return;
        }
        if (line === 'ACTIVE 0') {
          this.emitState({ running: false });
          return;
        }
        if (line === 'HOOKED') {
          return;
        }
        if (line.startsWith('HOOK_ERR ')) {
          const code = line.slice(9).trim();
          this.emitState({ armed: false, running: false, error: `Hook chuột thất bại (${code || 'unknown'})` });
          return;
        }
        if (line.startsWith('ERR ')) {
          const msg = line.slice(4).trim();
          this.emitState({ running: false, error: msg || 'Lỗi AutoClick' });
        }
      });

      transport.onError((msg) => {
        if (!settled) {
          settled = true;
          if (this.transport === transport) {
            this.transport = null;
            this.readyPromise = null;
          }
          reject(new Error(msg));
        } else {
          this.emitState({ armed: false, running: false, error: msg });
        }
      });

      transport.onExit(() => {
        if (this.transport === transport) {
          this.transport = null;
          this.readyPromise = null;
        }
        if (!settled) {
          settled = true;
          reject(new Error('AutoClick worker đã thoát đột ngột'));
        } else if (this.state.armed || this.state.running) {
          this.emitState({ armed: false, running: false });
        }
      });
    });

    return this.readyPromise;
  }

  prewarm() {
    if (this.disposed) return Promise.resolve(false);
    return this.ensureWorker().then(() => true, () => false);
  }

  async arm(config = {}) {
    if (this.disposed) return false;
    const holdMs = Math.max(100, Math.round(Number(config?.holdMs) || DEFAULT_HOLD_MS));
    const intervalMs = Math.max(10, Math.round(Number(config?.intervalMs) || DEFAULT_INTERVAL_MS));

    this.emitState({ armed: true, error: null });

    try {
      await this.ensureWorker();
      if (!this.state.armed || this.disposed || !this.transport) {
        return false;
      }
      this.transport.send(`ARM ${holdMs} ${intervalMs}`);
      return true;
    } catch (err) {
      this.emitState({ armed: false, running: false, error: err?.message || 'Không khởi chạy được AutoClicker' });
      return false;
    }
  }

  disarm() {
    if (!this.state.armed && !this.state.running) {
      return false;
    }
    this.emitState({ armed: false, running: false });
    if (this.transport) {
      this.transport.send('DISARM');
    }
    return true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.emitState({ armed: false, running: false });
    if (this.transport) {
      this.transport.dispose();
      this.transport = null;
      this.readyPromise = null;
    }
  }
}

module.exports = {
  AutoClickEngine,
  createPowershellTransport,
};
