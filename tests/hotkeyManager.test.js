const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { HotkeyManager, parseMouseHotkey } = require('../src/main/hotkeyManager');

function createMockMouseTransport() {
  const sent = [];
  const listeners = { line: [], error: [], exit: [] };
  let disposed = false;
  return {
    sent,
    get disposed() { return disposed; },
    emitLine: (line) => listeners.line.forEach((fn) => fn(line)),
    transport: {
      send: (cmd) => sent.push(cmd),
      onLine: (fn) => listeners.line.push(fn),
      onError: (fn) => listeners.error.push(fn),
      onExit: (fn) => listeners.exit.push(fn),
      dispose: () => { disposed = true; },
    },
  };
}

test('HotkeyManager registers valid shortcuts and unregisters cleanly', () => {
  const active = new Map();
  const mockGlobalShortcut = {
    register: (acc, fn) => {
      active.set(acc, fn);
      return true;
    },
    unregister: (acc) => active.delete(acc),
  };

  const mgr = new HotkeyManager(mockGlobalShortcut);
  const res = mgr.registerAll(
    {
      solve: 'CommandOrControl+Shift+Space',
      toggleVisibility: 'CommandOrControl+Shift+H',
      toggleMove: 'CommandOrControl+Shift+M',
    },
    { solve: () => {}, toggleVisibility: () => {}, toggleMove: () => {} }
  );

  assert.equal(res.ok, true);
  assert.equal(active.size, 3);

  mgr.unregisterAll();
  assert.equal(active.size, 0);
});

test('HotkeyManager reports conflicts and duplicates without dropping valid hotkeys', () => {
  const registered = [];
  const mockGlobalShortcut = {
    register: (acc) => {
      if (acc === 'CommandOrControl+Shift+H') return false;
      registered.push(acc);
      return true;
    },
    unregister: () => {},
  };

  const mgr = new HotkeyManager(mockGlobalShortcut);
  const res = mgr.registerAll(
    {
      solve: 'CommandOrControl+Shift+Space',
      toggleVisibility: 'CommandOrControl+Shift+H',
      toggleMove: 'CommandOrControl+Shift+Space', // duplicate of solve
    },
    { solve: () => {}, toggleVisibility: () => {}, toggleMove: () => {} }
  );

  assert.equal(res.ok, false);
  assert.equal(res.failures.length, 2);
  assert.deepEqual(registered, ['CommandOrControl+Shift+Space']);
});

test('HotkeyManager registers autoClick alongside quiz shortcuts and detects collision', () => {
  const active = new Map();
  const mockGlobalShortcut = {
    register: (acc, fn) => {
      active.set(acc, fn);
      return true;
    },
    unregister: (acc) => active.delete(acc),
  };

  const mgr = new HotkeyManager(mockGlobalShortcut);
  const okRes = mgr.registerAll(
    {
      solve: 'F5',
      toggleVisibility: 'CommandOrControl+Shift+H',
      toggleMove: 'CommandOrControl+Shift+M',
      autoClick: 'F6',
    },
    { solve: () => {}, toggleVisibility: () => {}, toggleMove: () => {}, autoClick: () => {} }
  );
  assert.equal(okRes.ok, true);
  assert.equal(active.size, 4);

  const dupRes = mgr.registerAll(
    { solve: 'F5', autoClick: 'F5' },
    { solve: () => {}, autoClick: () => {} }
  );
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.failures[0].key, 'autoClick');
});

test('parseMouseHotkey parses Mouse 4/5 with optional modifiers and rejects keyboard keys', () => {
  assert.deepEqual(parseMouseHotkey('Mouse4'), { button: 1, ctrl: false, alt: false, shift: false });
  assert.deepEqual(parseMouseHotkey('CommandOrControl+Shift+Mouse5'), { button: 2, ctrl: true, alt: false, shift: true });
  assert.deepEqual(parseMouseHotkey('alt+mouse4'), { button: 1, ctrl: false, alt: true, shift: false });
  assert.equal(parseMouseHotkey('F5'), null);
  assert.equal(parseMouseHotkey('Mouse1'), null);
  assert.equal(parseMouseHotkey('CommandOrControl+Shift+H'), null);
});

test('HotkeyManager binds Mouse 4/5 only for solve, dispatches trigger, swallows on worker, and cleans up', () => {
  const activeKeys = new Map();
  const mockGlobalShortcut = {
    register: (acc, fn) => {
      activeKeys.set(acc, fn);
      return true;
    },
    unregister: (acc) => activeKeys.delete(acc),
  };
  const mockMouse = createMockMouseTransport();
  let solveCalls = 0;

  const mgr = new HotkeyManager(mockGlobalShortcut, {
    createMouseTransport: () => mockMouse.transport,
  });

  const res = mgr.registerAll(
    {
      solve: 'CommandOrControl+Mouse5',
      toggleVisibility: 'CommandOrControl+Shift+H',
      toggleMove: 'CommandOrControl+Shift+M',
      autoClick: 'F6',
    },
    {
      solve: () => { solveCalls += 1; },
      toggleVisibility: () => {},
      toggleMove: () => {},
      autoClick: () => {},
    }
  );

  assert.equal(res.ok, true);
  assert.equal(activeKeys.size, 3);
  mockMouse.emitLine('READY');
  assert.deepEqual(mockMouse.sent, ['SET 2 1 0 0']);

  mockMouse.emitLine('TRIG 1');
  assert.equal(solveCalls, 1);

  mgr.unregisterAll();
  assert.equal(mockMouse.sent.at(-1), 'CLEAR');
  mockMouse.emitLine('TRIG 1');
  assert.equal(solveCalls, 1);

  const rejectNonSolve = mgr.registerAll(
    { solve: 'F5', autoClick: 'Mouse4' },
    { solve: () => {}, autoClick: () => {} }
  );
  assert.equal(rejectNonSolve.ok, false);
  assert.equal(rejectNonSolve.failures[0].reason, 'mouse_only_solve');

  mgr.dispose();
  assert.equal(mockMouse.disposed, true);
});

test('win32MouseHookWorker.ps1 implements WH_MOUSE_LL swallow for XBUTTON1/2', () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'win32MouseHookWorker.ps1'), 'utf8');
  assert.match(script, /WH_MOUSE_LL\s*=\s*14/);
  assert.match(script, /WM_XBUTTONDOWN\s*=\s*0x020B/);
  assert.match(script, /WM_XBUTTONUP\s*=\s*0x020C/);
  assert.match(script, /return\s*\(IntPtr\)1/);
  assert.match(script, /UnhookWindowsHookEx/);
});

