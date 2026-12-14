const test = require('node:test');
const assert = require('node:assert/strict');

const { HotkeyManager } = require('../src/main/hotkeyManager');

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

