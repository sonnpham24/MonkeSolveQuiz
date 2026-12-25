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

test('AutoClickEngine arms 500ms hold at 100 CPS, tracks active clicks, and disarms cleanly', async () => {
  const mock = createMockTransport();
  const states = [];
  const engine = new AutoClickEngine({
    createTransport: () => mock.transport,
    onState: (s) => states.push(s),
  });

  const armPromise = engine.arm(DEFAULT_AUTO_CLICK_CONFIG);
  mock.emitLine('READY');
  assert.equal(await armPromise, true);
  assert.deepEqual(mock.sent, ['ARM 500 10']);
  assert.equal(engine.getState().armed, true);

  mock.emitLine('ACTIVE 1');
  assert.equal(engine.getState().running, true);

  mock.emitLine('ACTIVE 0');
  assert.equal(engine.getState().running, false);

  assert.equal(engine.disarm(), true);
  assert.equal(engine.getState().armed, false);
  assert.equal(mock.sent.at(-1), 'DISARM');

  engine.dispose();
  assert.equal(mock.disposed, true);
});

test('AutoClickEngine disarm cancels pending arm before worker READY', async () => {
  const mock = createMockTransport();
  const engine = new AutoClickEngine({ createTransport: () => mock.transport });

  const pendingArm = engine.arm(DEFAULT_AUTO_CLICK_CONFIG);
  assert.equal(engine.getState().armed, true);

  assert.equal(engine.disarm(), true);
  assert.equal(engine.getState().armed, false);

  mock.emitLine('READY');
  assert.equal(await pendingArm, false);
  assert.deepEqual(mock.sent, ['DISARM']);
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

  const armPromise = engine.arm(DEFAULT_AUTO_CLICK_CONFIG);
  secondMock.emitLine('READY');
  assert.equal(await armPromise, true);
  assert.deepEqual(secondMock.sent, ['ARM 500 10']);
});
