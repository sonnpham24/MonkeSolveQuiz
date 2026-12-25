const fs = require('fs');
const { spawn } = require('child_process');

function createStderrFilter(onError) {
  let buf = '';
  let inClixml = false;

  return (chunk) => {
    buf += String(chunk || '');

    while (buf.length > 0) {
      if (inClixml) {
        const endIdx = buf.indexOf('</Objs>');
        if (endIdx === -1) return;

        const xml = buf.slice(0, endIdx + 7);
        buf = buf.slice(endIdx + 7).replace(/^\s+/, '');
        inClixml = false;

        if (/<Obj\b[^>]*\bS="error"/i.test(xml)) {
          const msgMatch = xml.match(/<(?:ToString|S\s+N="Message")>([\s\S]*?)<\/(?:ToString|S)>/i);
          const errText = (msgMatch ? msgMatch[1] : xml).trim();
          if (errText) onError(errText);
        }
        continue;
      }

      const trimmedStart = buf.replace(/^\s+/, '');
      if (!trimmedStart) {
        buf = '';
        return;
      }

      const clixmlIdx = trimmedStart.indexOf('#< CLIXML');
      if (clixmlIdx === 0) {
        buf = trimmedStart.slice('#< CLIXML'.length).replace(/^\s+/, '');
        inClixml = true;
        continue;
      }

      if (clixmlIdx > 0) {
        const errPart = trimmedStart.slice(0, clixmlIdx).trim();
        buf = trimmedStart.slice(clixmlIdx);
        if (errPart) onError(errPart);
        continue;
      }

      // Hold a trailing partial prefix of "#< CLIXML" until the next chunk arrives.
      const partialMatch = trimmedStart.match(/(#<(?:\s*C(?:L(?:I(?:X(?:M(?:L)?)?)?)?)?)?)$/);
      if (partialMatch && partialMatch.index === trimmedStart.length - partialMatch[1].length) {
        const prefix = trimmedStart.slice(0, partialMatch.index).trim();
        buf = partialMatch[1];
        if (prefix) onError(prefix);
        return;
      }

      onError(trimmedStart.trim());
      buf = '';
    }
  };
}

const BOOTSTRAP_SCRIPT = "$ProgressPreference='SilentlyContinue';$s=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine()));Invoke-Expression $s";
const BOOTSTRAP_ENCODED = Buffer.from(BOOTSTRAP_SCRIPT, 'utf16le').toString('base64');

function createPowershellWorker(scriptPath) {
  const scriptText = fs.readFileSync(scriptPath, 'utf8').replace(/^\uFEFF/, '');
  const scriptB64 = Buffer.from(scriptText, 'utf8').toString('base64');

  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-InputFormat', 'Text', '-OutputFormat', 'Text', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', BOOTSTRAP_ENCODED],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    }
  );
  child.stdin.on('error', () => {});
  child.stdin.write(`${scriptB64}\n`);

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

  const handleStderr = createStderrFilter((msg) => {
    listeners.error.forEach((fn) => fn(msg));
  });

  child.stderr.on('data', (chunk) => {
    handleStderr(chunk.toString('utf8'));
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
  createStderrFilter,
};

