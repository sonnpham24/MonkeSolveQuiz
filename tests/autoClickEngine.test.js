const test = require('node:test');
const assert = require('node:assert/strict');

const { AutoClickEngine } = require('../src/main/autoClickEngine');
const { DEFAULT_AUTO_CLICK_CONFIG } = require('../src/main/clickConfig');

function createMockTransport() {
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

test('AutoClickEngine starts, updates click count, and stops cleanly', async () => {
  const mock = createMockTransport();
  const states = [];
  const engine = new AutoClickEngine({
    createTransport: () => mock.transport,
    onState: (s) => states.push(s),
  });

  const startPromise = engine.start({
    ...DEFAULT_AUTO_CLICK_CONFIG,
    clickType: 'double',
    repeatMode: 'count',
    repeatCount: 50,
    positionMode: 'fixed',
    fixedX: 400,
    fixedY: 300,
  });

  mock.emitLine('READY');
  const started = await startPromise;

  assert.equal(started, true);
  assert.deepEqual(mock.sent, ['START 10 1 50 1 400 300']);

  mock.emitLine('COUNT 25');
  assert.equal(engine.getState().clicks, 25);

  mock.emitLine('DONE 50');
  assert.equal(engine.getState().running, false);
  assert.equal(engine.getState().clicks, 50);

  engine.dispose();
  assert.equal(mock.disposed, true);
});

test('AutoClickEngine toggle stops loop if cancelled before worker READY', async () => {
  const mock = createMockTransport();
  const engine = new AutoClickEngine({ createTransport: () => mock.transport });

  const pendingStart = engine.toggle(DEFAULT_AUTO_CLICK_CONFIG);
  assert.equal(engine.getState().running, true);

  // User presses F6 again before worker finishes compiling.
  await engine.toggle(DEFAULT_AUTO_CLICK_CONFIG);
  assert.equal(engine.getState().running, false);

  mock.emitLine('READY');
  const started = await pendingStart;
  assert.equal(started, false);
  assert.deepEqual(mock.sent, ['STOP']);
});

test('AutoClickEngine rejects invalid config without spawning worker', async () => {
  let spawnCount = 0;
  const engine = new AutoClickEngine({
    createTransport: () => {
      spawnCount += 1;
      return createMockTransport().transport;
    },
  });

  const ok = await engine.start({ ...DEFAULT_AUTO_CLICK_CONFIG, cps: 999 });
  assert.equal(ok, false);
  assert.equal(spawnCount, 0);
  assert.match(engine.getState().error, /CPS/);
});

test('AutoClickEngine prewarm compiles early and recovers if first boot errors', async () => {
  let attempt = 0;
  let secondMock = null;
  const engine = new AutoClickEngine({
    createTransport: () => {
      attempt += 1;
      const mock = createMockTransport();
      if (attempt === 1) {
        queueMicrotask(() => mock.emitError('transient boot error'));
      } else {
        secondMock = mock;
      }
      return mock.transport;
    },
  });

  assert.equal(await engine.prewarm(), false);

  const startPromise = engine.start(DEFAULT_AUTO_CLICK_CONFIG);
  secondMock.emitLine('READY');
  assert.equal(await startPromise, true);
  assert.deepEqual(secondMock.sent, ['START 10 0 0 0 0 0']);
});

