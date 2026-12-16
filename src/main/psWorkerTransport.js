const fs = require('fs');
const { spawn } = require('child_process');

function createPowershellWorker(scriptPath) {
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

module.exports = {
  createPowershellWorker,
};

