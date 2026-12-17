const test = require('node:test');
const assert = require('node:assert/strict');

const { AppStateController } = require('../src/main/appState');
const { DEFAULT_CONFIG, mergeConfig } = require('../src/main/configStore');

function createHarness(initialOverrides = {}) {
  let stored = mergeConfig(DEFAULT_CONFIG, { apiKey: 'test-key', ...initialOverrides });
  const events = [];
  const overlayStates = [];
  const clipboardWrites = [];

  const configStore = {
    load: () => stored,
    save: (patch) => {
      stored = mergeConfig(stored, patch);
      return stored;
    },
  };

  const windowManager = {
    hideLauncher: () => events.push('hideLauncher'),
    showLauncher: () => events.push('showLauncher'),
    showOverlay: (cfg) => events.push(['showOverlay', cfg.excludeFromCapture]),
    hideOverlay: () => events.push('hideOverlay'),
    applyOverlayConfig: (cfg) => events.push(['applyOverlayConfig', cfg]),
    setOverlayLocked: (locked) => events.push(['setOverlayLocked', locked]),
    sendOverlayState: (state) => overlayStates.push(state),
  };

  const hotkeyManager = {
    registerAll: () => ({ ok: true, failures: [] }),
    unregisterAll: () => events.push('unregisterAll'),
  };

  const trayManager = {
    ensureCreated: () => events.push('trayCreated'),
    refresh: (s) => events.push(['trayRefresh', s]),
  };

  const clipboard = {
    writeText: (txt) => clipboardWrites.push(txt),
  };

  return { events, overlayStates, clipboardWrites, configStore, windowManager, hotkeyManager, trayManager, clipboard };
}

test('AppStateController blocks startActive when API key is missing', () => {
  const h = createHarness({ apiKey: '' });
  const ctrl = new AppStateController({
    ...h,
    captureService: { capture: async () => Buffer.from('img') },
    solver: { solveQuizImage: async () => ({ status: 'ok', answer: 'A' }) },
  });

  const res = ctrl.startActive();
  assert.equal(res.ok, false);
  assert.equal(ctrl.mode, 'setup');
});

test('AppStateController auto-copies solved answer and toggles unlock/visibility', async () => {
  const h = createHarness();
  const ctrl = new AppStateController({
    ...h,
    captureService: { capture: async () => Buffer.from('img') },
    solver: { solveQuizImage: async () => ({ status: 'ok', type: 'single_choice', answer: 'B. Titan' }) },
  });

  assert.equal(ctrl.startActive().ok, true);
  assert.equal(ctrl.mode, 'active');

  await ctrl.solveCurrentScreen();
  assert.deepEqual(h.clipboardWrites, ['B. Titan']);
  assert.equal(h.overlayStates.at(-1).text, 'B. Titan');
  assert.equal(h.overlayStates.at(-1).status, 'answered');

  assert.equal(ctrl.toggleOverlayUnlock(), true);
  assert.equal(h.overlayStates.at(-1).unlocked, true);

  assert.equal(ctrl.toggleOverlayVisibility(), false);
  assert.ok(h.events.includes('hideOverlay'));

  ctrl.openSetup();
  assert.equal(ctrl.mode, 'setup');
  assert.ok(h.events.includes('unregisterAll'));
  assert.ok(h.events.includes('showLauncher'));
});

test('AppStateController aborts earlier solve when triggered again mid-flight', async () => {
  const h = createHarness();
  let callIndex = 0;
  let notifyFirstSolverEntered = null;
  const firstEntered = new Promise((r) => { notifyFirstSolverEntered = r; });

  const solver = {
    solveQuizImage: ({ signal }) => new Promise((resolve, reject) => {
      const idx = ++callIndex;
      if (idx === 1) {
        notifyFirstSolverEntered();
        signal.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      } else {
        resolve({ status: 'ok', type: 'numeric', answer: '30' });
      }
    }),
  };

  const ctrl = new AppStateController({
    ...h,
    captureService: { capture: async () => Buffer.from('img') },
    solver,
  });

  ctrl.startActive();
  const first = ctrl.solveCurrentScreen();
  await firstEntered;
  const second = ctrl.solveCurrentScreen();
  await Promise.all([first, second]);

  assert.deepEqual(h.clipboardWrites, ['30']);
  assert.equal(h.overlayStates.at(-1).text, '30');
});

test('AppStateController does not auto-copy on no_question or when autoCopy is disabled', async () => {
  const h = createHarness({ overlay: { autoCopy: false } });
  const ctrl = new AppStateController({
    ...h,
    captureService: { capture: async () => Buffer.from('img') },
    solver: { solveQuizImage: async () => ({ status: 'ok', answer: 'Paris' }) },
  });

  ctrl.startActive();
  await ctrl.solveCurrentScreen();
  assert.deepEqual(h.clipboardWrites, []);
});

test('AppStateController toggles AutoClick in active stealth mode without altering Quiz Overlay', async () => {
  const h = createHarness();
  let autoClickRunning = false;
  let toggleCount = 0;

  const autoClickEngine = {
    getState: () => ({ running: autoClickRunning, clicks: 0, error: null }),
    toggle: async () => {
      toggleCount += 1;
      autoClickRunning = !autoClickRunning;
      return autoClickRunning;
    },
    start: async () => true,
    stop: () => {
      const was = autoClickRunning;
      autoClickRunning = false;
      return was;
    },
  };

  const ctrl = new AppStateController({
    ...h,
    captureService: { capture: async () => Buffer.from('img') },
    solver: { solveQuizImage: async () => ({ status: 'ok', answer: 'A' }) },
    autoClickEngine,
  });

  ctrl.startActive();
  const overlayCountBefore = h.overlayStates.length;

  await ctrl.toggleAutoClick();
  assert.equal(toggleCount, 1);
  assert.equal(autoClickRunning, true);
  assert.equal(h.overlayStates.length, overlayCountBefore);

  ctrl.openSetup();
  assert.equal(autoClickRunning, false);
});

test('AppStateController saves overlay bounds when locking after drag', () => {
  const h = createHarness();
  let savedBounds = { x: 888, y: 555, width: 320, height: 72 };
  const launcherConfigs = [];
  h.windowManager.getOverlayBounds = () => savedBounds;
  h.windowManager.sendLauncherConfig = (cfg) => launcherConfigs.push(cfg);

  const ctrl = new AppStateController({
    ...h,
    captureService: { capture: async () => Buffer.from('img') },
    solver: { solveQuizImage: async () => ({ status: 'ok', answer: 'A' }) },
  });

  ctrl.startActive();
  assert.equal(ctrl.toggleOverlayUnlock(), true);
  assert.equal(ctrl.toggleOverlayUnlock(), false);

  const persisted = ctrl.getConfig().overlay;
  assert.equal(persisted.x, 888);
  assert.equal(persisted.y, 555);
  assert.equal(persisted.corner, 'custom');
  assert.equal(launcherConfigs.at(-1).overlay.x, 888);
});

test('AppStateController caches config, prewarms workers on startActive, and toggles F6 while F5 solves', async () => {
  const h = createHarness();
  let loadCalls = 0;
  const origLoad = h.configStore.load;
  h.configStore.load = () => {
    loadCalls += 1;
    return origLoad();
  };

  let capturePrewarmed = 0;
  let clickPrewarmed = 0;
  let resolveCapture = null;
  let clickRunning = false;

  const ctrl = new AppStateController({
    ...h,
    captureService: {
      prewarm: async () => { capturePrewarmed += 1; return true; },
      capture: () => new Promise((r) => { resolveCapture = r; }),
    },
    solver: { solveQuizImage: async () => ({ status: 'ok', answer: 'C. Mars' }) },
    autoClickEngine: {
      prewarm: async () => { clickPrewarmed += 1; return true; },
      getState: () => ({ running: clickRunning, clicks: 0, error: null }),
      toggle: async () => { clickRunning = !clickRunning; return clickRunning; },
      stop: () => { clickRunning = false; return true; },
    },
  });

  ctrl.startActive();
  assert.equal(capturePrewarmed, 1);
  assert.equal(clickPrewarmed, 1);
  assert.equal(loadCalls, 1);

  const solvePromise = ctrl.solveCurrentScreen();
  assert.equal(loadCalls, 1);

  // User presses F6 immediately while F5 is waiting for capture/solver
  await ctrl.toggleAutoClick();
  assert.equal(clickRunning, true);

  resolveCapture(Buffer.from('img'));
  await solvePromise;
  assert.equal(h.overlayStates.at(-1).text, 'C. Mars');
  assert.equal(loadCalls, 1);
});

test('AppStateController swaps between primary and secondary API key on 503 only for the next solve', async () => {
  const h = createHarness({
    apiKey: 'primary-key',
    secondaryApiKey: 'backup-key',
    model: 'gemini-2.5-flash',
    secondaryModel: 'gemini-2.5-flash-lite',
  });
  const usedCalls = [];
  let nextOutcome = 'ok';

  const makeHttpError = (status, message) => {
    const err = new Error(message);
    err.status = status;
    return err;
  };

  const ctrl = new AppStateController({
    ...h,
    captureService: { capture: async () => Buffer.from('img') },
    solver: {
      solveQuizImage: async ({ apiKey, model }) => {
        usedCalls.push(`${apiKey}:${model}`);
        if (nextOutcome === '503') throw makeHttpError(503, 'Lỗi máy chủ AI (503)');
        if (nextOutcome === '429') throw makeHttpError(429, 'Vượt giới hạn tốc độ (429), thử lại sau');
        return { status: 'ok', answer: `ans-${apiKey}` };
      },
    },
  });

  ctrl.startActive();

  // 1. Primary hits 503 -> does NOT auto-retry same solve; switches to backup + secondaryModel for NEXT solve
  nextOutcome = '503';
  await ctrl.solveCurrentScreen();
  assert.deepEqual(usedCalls, ['primary-key:gemini-2.5-flash']);
  assert.equal(h.overlayStates.at(-1).text, 'Lỗi máy chủ AI (503)');

  // 2. Non-503 error (429) on backup keeps backup active
  nextOutcome = '429';
  await ctrl.solveCurrentScreen();
  assert.deepEqual(usedCalls, ['primary-key:gemini-2.5-flash', 'backup-key:gemini-2.5-flash-lite']);

  // 3. Next solve still uses backup + secondaryModel and succeeds
  nextOutcome = 'ok';
  await ctrl.solveCurrentScreen();
  assert.deepEqual(usedCalls, [
    'primary-key:gemini-2.5-flash',
    'backup-key:gemini-2.5-flash-lite',
    'backup-key:gemini-2.5-flash-lite',
  ]);
  assert.equal(h.overlayStates.at(-1).text, 'ans-backup-key');

  // 4. Backup hits 503 -> does NOT auto-retry; switches back to primary + primary model for NEXT solve
  nextOutcome = '503';
  await ctrl.solveCurrentScreen();
  assert.deepEqual(usedCalls, [
    'primary-key:gemini-2.5-flash',
    'backup-key:gemini-2.5-flash-lite',
    'backup-key:gemini-2.5-flash-lite',
    'backup-key:gemini-2.5-flash-lite',
  ]);
  assert.equal(h.overlayStates.at(-1).text, 'Lỗi máy chủ AI (503)');

  // 5. Next solve uses primary again
  nextOutcome = 'ok';
  await ctrl.solveCurrentScreen();
  assert.equal(usedCalls.at(-1), 'primary-key:gemini-2.5-flash');

  // 6. Entering active mode resets activeKeySlot back to primary
  nextOutcome = '503';
  await ctrl.solveCurrentScreen(); // swaps to secondary
  ctrl.openSetup();
  ctrl.startActive();
  nextOutcome = 'ok';
  await ctrl.solveCurrentScreen();
  assert.equal(usedCalls.at(-1), 'primary-key:gemini-2.5-flash');
});

test('AppStateController keeps primary key on 503 when secondaryApiKey is absent or identical', async () => {
  const h = createHarness({ apiKey: 'only-key', secondaryApiKey: '' });
  const usedKeys = [];

  const ctrl = new AppStateController({
    ...h,
    captureService: { capture: async () => Buffer.from('img') },
    solver: {
      solveQuizImage: async ({ apiKey }) => {
        usedKeys.push(apiKey);
        const err = new Error('Lỗi máy chủ AI (503)');
        err.status = 503;
        throw err;
      },
    },
  });

  ctrl.startActive();
  await ctrl.solveCurrentScreen();
  ctrl.updateConfig({ secondaryApiKey: 'only-key' }); // identical to primary
  await ctrl.solveCurrentScreen();
  assert.deepEqual(usedKeys, ['only-key', 'only-key']);
});

test('AppStateController auto-heals stale 404 secondaryModel in background on startActive', async () => {
  const h = createHarness({
    apiKey: 'primary-key',
    secondaryApiKey: 'new-account-key',
    model: 'gemini-2.5-flash',
    secondaryModel: 'gemini-2.5-flash-lite',
  });
  const launcherUpdates = [];
  h.windowManager.sendLauncherConfig = (cfg) => launcherUpdates.push(cfg);

  const ctrl = new AppStateController({
    ...h,
    captureService: { capture: async () => Buffer.from('img') },
    solver: {
      solveQuizImage: async () => ({ status: 'ok', answer: 'A' }),
      testApiKey: async ({ model }) => {
        if (model === 'gemini-2.5-flash-lite') {
          return { ok: false, notFoundModel: true, suggestedModel: 'gemini-3.1-flash-lite' };
        }
        return { ok: true };
      },
    },
  });

  ctrl.startActive();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(ctrl.getConfig().secondaryModel, 'gemini-3.1-flash-lite');
  assert.equal(launcherUpdates.at(-1).secondaryModel, 'gemini-3.1-flash-lite');
});
