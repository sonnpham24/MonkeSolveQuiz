const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { validateClickConfig } = require('./clickConfig');

function createPowershellTransport() {
  const scriptPath = path.join(__dirname, 'win32ClickWorker.ps1');
  const scriptText = fs.readFileSync(scriptPath, 'utf8');
  const encoded = Buffer.from(scriptText, 'utf16le').toString('base64');

  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-InputFormat', 'Text', '-OutputFormat', 'Text', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    }
  );

  let lineBuf = '';
  const listeners = { line: new Set(), error: new Set(), exit: new Set() };

  child.stdout.on('data', (chunk) => {
    lineBuf += chunk.toString('utf8');
    const lines = lineBuf.split(/\r?\n/);
    lineBuf = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed) {
        listeners.line.forEach((fn) => fn(trimmed));
      }
    }
  });

  child.stderr.on('data', (chunk) => {
    const msg = chunk.toString('utf8').trim();
    if (!msg || msg.startsWith('#< CLIXML')) return;
    listeners.error.forEach((fn) => fn(msg));
  });

  child.on('error', (err) => {
    listeners.error.forEach((fn) => fn(err?.message || 'Không khởi chạy được worker'));
  });

  child.on('exit', () => {
    listeners.exit.forEach((fn) => fn());
  });

  return {
    send: (cmd) => {
      if (child.stdin.writable) {
        child.stdin.write(`${cmd}\n`);
      }
    },
    onLine: (fn) => listeners.line.add(fn),
    onError: (fn) => listeners.error.add(fn),
    onExit: (fn) => listeners.exit.add(fn),
    dispose: () => {
      try {
        if (child.stdin.writable) child.stdin.write('QUIT\n');
      } catch {
        // Ignore pipe errors on shutdown.
      }
      setTimeout(() => {
        if (!child.killed) child.kill();
      }, 150);
    },
  };
}

class AutoClickEngine {
  constructor({ createTransport = createPowershellTransport, onState = () => {} } = {}) {
    this.createTransport = createTransport;
    this.onState = onState;
    this.transport = null;
    this.readyPromise = null;
    this.disposed = false;
    this.state = {
      running: false,
      clicks: 0,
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
        if (line.startsWith('COUNT ')) {
          const n = Number(line.slice(6));
          if (Number.isFinite(n)) {
            this.emitState({ clicks: n });
          }
          return;
        }
        if (line.startsWith('DONE ')) {
          const n = Number(line.slice(5));
          this.emitState({
            running: false,
            clicks: Number.isFinite(n) ? n : this.state.clicks,
          });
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
          reject(new Error(msg));
        } else {
          this.emitState({ running: false, error: msg });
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
        } else if (this.state.running) {
          this.emitState({ running: false });
        }
      });
    });

    return this.readyPromise;
  }

  async start(config) {
    if (this.disposed) return false;
    if (this.state.running) return false;

    const check = validateClickConfig(config);
    if (!check.valid) {
      this.emitState({ running: false, error: check.error });
      return false;
    }

    this.emitState({ running: true, clicks: 0, error: null });

    try {
      await this.ensureWorker();
      if (!this.state.running || this.disposed || !this.transport) {
        return false;
      }

      const isDouble = config.clickType === 'double' ? 1 : 0;
      const repeatCount = config.repeatMode === 'count' ? Math.max(1, Math.round(config.repeatCount)) : 0;
      const isFixed = config.positionMode === 'fixed' ? 1 : 0;
      const x = Math.round(Number(config.fixedX) || 0);
      const y = Math.round(Number(config.fixedY) || 0);

      this.transport.send(`START ${check.intervalMs} ${isDouble} ${repeatCount} ${isFixed} ${x} ${y}`);
      return true;
    } catch (err) {
      this.emitState({ running: false, error: err?.message || 'Không khởi chạy được AutoClicker' });
      return false;
    }
  }

  stop() {
    if (!this.state.running && !this.transport) {
      return false;
    }
    this.emitState({ running: false });
    if (this.transport) {
      this.transport.send('STOP');
    }
    return true;
  }

  async toggle(config) {
    if (this.state.running) {
      this.stop();
      return false;
    }
    return this.start(config);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.emitState({ running: false });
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
