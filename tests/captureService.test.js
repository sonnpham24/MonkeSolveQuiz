const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { CaptureService } = require('../src/main/captureService');

function createMockWorkerTransport() {
  const sent = [];
  const listeners = { line: [], error: [], exit: [] };
  let disposed = false;
  return {
    sent,
    get disposed() { return disposed; },
    emitLine: (line) => listeners.line.forEach((fn) => fn(line)),
    emitError: (msg) => listeners.error.forEach((fn) => fn(msg)),
    emitExit: () => listeners.exit.forEach((fn) => fn()),
    transport: {
      send: (cmd) => sent.push(cmd),
      onLine: (fn) => listeners.line.push(fn),
      onError: (fn) => listeners.error.push(fn),
      onExit: (fn) => listeners.exit.push(fn),
      dispose: () => { disposed = true; },
    },
  };
}

function createMockScreen(display = { id: 1, bounds: { x: 0, y: 0, width: 1280, height: 800 }, scaleFactor: 2 }) {
  return {
    getAllDisplays: () => [display],
    getCursorScreenPoint: () => ({ x: 100, y: 100 }),
    getDisplayNearestPoint: () => display,
    getPrimaryDisplay: () => display,
    dipToScreenRect: (_win, rect) => ({
      x: Math.round(rect.x * display.scaleFactor),
      y: Math.round(rect.y * display.scaleFactor),
      width: Math.round(rect.width * display.scaleFactor),
      height: Math.round(rect.height * display.scaleFactor),
    }),
  };
}

test('CaptureService prewarms and captures fullscreen or region via background worker', async () => {
  const mock = createMockWorkerTransport();
  let desktopCalls = 0;
  const service = new CaptureService({
    desktopCapturer: {
      getSources: async () => { desktopCalls += 1; return []; },
    },
    screen: createMockScreen(),
    createTransport: () => mock.transport,
  });

  const warmPromise = service.prewarm();
  mock.emitLine('READY');
  assert.equal(await warmPromise, true);

  // Fullscreen capture -> physical 2560x1600
  const cap1 = service.capture({ captureMode: 'fullscreen' });
  await Promise.resolve();
  assert.equal(mock.sent[0], 'CAP 1 0 0 2560 1600 1600');
  const expectedJpg = Buffer.from('fake-jpeg-bytes');
  mock.emitLine(`IMG 1 ${expectedJpg.toString('base64')}`);
  assert.deepEqual(await cap1, expectedJpg);

  // Region capture -> clamped physical rect
  const cap2 = service.capture({
    captureMode: 'region',
    captureRegion: { displayId: 1, x: 100, y: 50, width: 400, height: 300 },
  });
  await Promise.resolve();
  assert.equal(mock.sent[1], 'CAP 2 200 100 800 600 1600');
  mock.emitLine(`IMG 2 ${expectedJpg.toString('base64')}`);
  assert.deepEqual(await cap2, expectedJpg);
  assert.equal(desktopCalls, 0);

  service.dispose();
  assert.equal(mock.disposed, true);
});

test('CaptureService falls back cleanly to desktopCapturer when worker fails or exits', async () => {
  const mock = createMockWorkerTransport();
  const fallbackBytes = Buffer.from('fallback-jpeg');
  let desktopCalls = 0;

  const service = new CaptureService({
    desktopCapturer: {
      getSources: async () => {
        desktopCalls += 1;
        return [{
          display_id: '1',
          thumbnail: {
            getSize: () => ({ width: 1280, height: 800 }),
            crop: () => ({
              getSize: () => ({ width: 1280, height: 800 }),
              resize: () => ({ toJPEG: () => fallbackBytes }),
              toJPEG: () => fallbackBytes,
            }),
            resize: () => ({ toJPEG: () => fallbackBytes }),
            toJPEG: () => fallbackBytes,
          },
        }];
      },
    },
    screen: createMockScreen(),
    createTransport: () => mock.transport,
  });

  const capPromise = service.capture({ captureMode: 'fullscreen' });
  mock.emitError('worker spawn failed');

  const buf = await capPromise;
  assert.deepEqual(buf, fallbackBytes);
  assert.equal(desktopCalls, 1);
});

test('win32CaptureWorker.ps1 uses high-quality bicubic scaling and JPEG quality 85', () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'win32CaptureWorker.ps1'), 'utf8');
  assert.match(script, /CopyFromScreen/);
  assert.match(script, /HighQualityBicubic/);
  assert.match(script, /SetProcessDpiAwarenessContext/);
  assert.match(script, /Encoder\.Quality,\s*85L/);
});

