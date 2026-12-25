const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ConfigStore, DEFAULT_CONFIG, sanitizeConfig } = require('../src/main/configStore');

function makeTempConfigPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'monke-cfg-'));
  return { dir, filePath: path.join(dir, 'config.json') };
}

test('ConfigStore returns defaults when config file does not exist', () => {
  const { dir, filePath } = makeTempConfigPath();
  try {
    const store = new ConfigStore({ filePath });
    const cfg = store.load();
    assert.deepEqual(cfg, DEFAULT_CONFIG);
    assert.equal(cfg.useSearchGrounding, false);
    assert.equal(cfg.hotkeys.solve, 'F5');
    assert.equal(cfg.autoClick.enabled, true);
    assert.equal(cfg.autoClick.holdMs, 500);
    assert.equal(cfg.autoClick.cps, 100);
    assert.equal(cfg.autoClick.hotkey, undefined);
    assert.equal(cfg.overlay.corner, 'br');
    assert.equal(cfg.overlay.x, null);
    assert.equal(cfg.overlay.y, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ConfigStore recovers safely from corrupted JSON file', () => {
  const { dir, filePath } = makeTempConfigPath();
  try {
    fs.writeFileSync(filePath, '{not valid json', 'utf8');
    const store = new ConfigStore({ filePath });
    const cfg = store.load();
    assert.equal(cfg.model, DEFAULT_CONFIG.model);
    assert.equal(cfg.overlay.opacity, DEFAULT_CONFIG.overlay.opacity);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ConfigStore encrypts API key via safeStorage and hides plaintext on disk', () => {
  const { dir, filePath } = makeTempConfigPath();
  const fakeSafeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (str) => Buffer.from(`enc:${str}`, 'utf8'),
    decryptString: (buf) => buf.toString('utf8').replace(/^enc:/, ''),
  };

  try {
    const store = new ConfigStore({ filePath, safeStorage: fakeSafeStorage });
    store.save({ apiKey: 'AIzaTestSecret123' });

    const diskRaw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    assert.equal(diskRaw.apiKey, undefined);
    assert.ok(typeof diskRaw.encryptedApiKey === 'string' && diskRaw.encryptedApiKey.length > 0);

    const loaded = store.load();
    assert.equal(loaded.apiKey, 'AIzaTestSecret123');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ConfigStore preserves sibling fields and clamps out-of-range overlay values', () => {
  const { dir, filePath } = makeTempConfigPath();
  try {
    const store = new ConfigStore({ filePath });
    store.save({
      apiKey: 'key-1',
      overlay: { opacity: 2.5, fontSize: 5, maxWidth: 9999, x: 150, y: 200 },
    });
    const updated = store.save({
      overlay: { excludeFromCapture: false },
    });

    assert.equal(updated.apiKey, 'key-1');
    assert.equal(updated.overlay.opacity, 0.95);
    assert.equal(updated.overlay.fontSize, 11);
    assert.equal(updated.overlay.maxWidth, 560);
    assert.equal(updated.overlay.x, 150);
    assert.equal(updated.overlay.y, 200);
    assert.equal(updated.overlay.excludeFromCapture, false);
    assert.equal(updated.overlay.autoCopy, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sanitizeConfig falls back to fullscreen if captureRegion is too small', () => {
  const cfg = sanitizeConfig({
    captureMode: 'region',
    captureRegion: { displayId: 1, x: 10, y: 10, width: 10, height: 10 },
  });
  assert.equal(cfg.captureMode, 'fullscreen');
  assert.equal(cfg.captureRegion, null);
});

test('ConfigStore persists full overlay customization across new store instances', () => {
  const { dir, filePath } = makeTempConfigPath();
  try {
    const firstRun = new ConfigStore({ filePath });
    firstRun.save({
      overlay: {
        corner: 'tr',
        x: 1560,
        y: 24,
        opacity: 0.65,
        fontSize: 18,
        maxWidth: 420,
        autoCopy: false,
        excludeFromCapture: false,
      },
    });

    const nextRun = new ConfigStore({ filePath });
    const reloaded = nextRun.load();
    assert.deepEqual(reloaded.overlay, {
      corner: 'tr',
      x: 1560,
      y: 24,
      opacity: 0.65,
      fontSize: 18,
      maxWidth: 420,
      autoCopy: false,
      excludeFromCapture: false,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ConfigStore persists Mouse4/Mouse5 solve hotkey across restarts', () => {
  const { dir, filePath } = makeTempConfigPath();
  try {
    const first = new ConfigStore({ filePath });
    first.save({ hotkeys: { solve: 'CommandOrControl+Mouse4' } });

    const second = new ConfigStore({ filePath });
    assert.equal(second.load().hotkeys.solve, 'CommandOrControl+Mouse4');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ConfigStore encrypts secondaryApiKey cleanly and clears stale ciphertext when emptied', () => {
  const { dir, filePath } = makeTempConfigPath();
  const mockSafeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (txt) => Buffer.from(`enc:${txt}`, 'utf8'),
    decryptString: (buf) => buf.toString('utf8').replace(/^enc:/, ''),
  };
  try {
    const store = new ConfigStore({ filePath, safeStorage: mockSafeStorage });
    store.save({ apiKey: 'primary-secret', secondaryApiKey: 'backup-secret', secondaryModel: 'gemini-3-flash' });

    const raw = fs.readFileSync(filePath, 'utf8');
    assert.equal(raw.includes('backup-secret'), false);
    assert.equal(store.load().secondaryApiKey, 'backup-secret');
    assert.equal(store.load().secondaryModel, 'gemini-3-flash');

    store.save({ secondaryApiKey: '' });
    const parsedAfterClear = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    assert.equal(parsedAfterClear.encryptedSecondaryApiKey, undefined);
    assert.equal(store.load().secondaryApiKey, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sanitizeConfig migrates legacy autoClick config and respects enabled flag', () => {
  const migrated = sanitizeConfig({
    autoClick: { rateMode: 'cps', cps: 45, clickType: 'double', hotkey: 'F6', enabled: false },
  });
  assert.deepEqual(migrated.autoClick, {
    enabled: false,
    holdMs: 500,
    cps: 100,
    intervalMs: 10,
  });
});

