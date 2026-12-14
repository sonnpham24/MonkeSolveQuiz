const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DEFAULT_AUTO_CLICK_CONFIG,
  cpsToIntervalMs,
  intervalMsToCps,
  validateClickConfig,
  sanitizeAutoClickConfig,
} = require('../src/main/clickConfig');

test('DEFAULT_AUTO_CLICK_CONFIG uses CPS 100 and F6 hotkey', () => {
  assert.equal(DEFAULT_AUTO_CLICK_CONFIG.cps, 100);
  assert.equal(DEFAULT_AUTO_CLICK_CONFIG.intervalMs, 10);
  assert.equal(DEFAULT_AUTO_CLICK_CONFIG.hotkey, 'F6');
});

test('cpsToIntervalMs and intervalMsToCps convert within bounds', () => {
  assert.equal(cpsToIntervalMs(100), 10);
  assert.equal(cpsToIntervalMs(10), 100);
  assert.equal(cpsToIntervalMs(0.01), 100_000);
  assert.equal(cpsToIntervalMs(0), null);
  assert.equal(cpsToIntervalMs(101), null);
  assert.equal(cpsToIntervalMs(Number.NaN), null);

  assert.equal(intervalMsToCps(10), 100);
  assert.equal(intervalMsToCps(100), 10);
  assert.equal(intervalMsToCps(1), 100); // clamped to 10ms min
});

test('validateClickConfig validates rate, repeatCount, and fixed coordinates', () => {
  assert.deepEqual(validateClickConfig(DEFAULT_AUTO_CLICK_CONFIG), {
    valid: true,
    error: null,
    intervalMs: 10,
  });

  assert.equal(validateClickConfig({ ...DEFAULT_AUTO_CLICK_CONFIG, cps: 150 }).valid, false);
  assert.equal(validateClickConfig({ ...DEFAULT_AUTO_CLICK_CONFIG, rateMode: 'interval', intervalMs: 5 }).valid, false);
  assert.equal(validateClickConfig({ ...DEFAULT_AUTO_CLICK_CONFIG, repeatMode: 'count', repeatCount: 0 }).valid, false);
  assert.equal(validateClickConfig({ ...DEFAULT_AUTO_CLICK_CONFIG, positionMode: 'fixed', fixedX: 'bad' }).valid, false);
});

test('sanitizeAutoClickConfig clamps values and preserves valid choices', () => {
  const sanitized = sanitizeAutoClickConfig({
    rateMode: 'interval',
    cps: 999,
    intervalMs: 2,
    clickType: 'double',
    repeatMode: 'count',
    repeatCount: 0,
    positionMode: 'fixed',
    fixedX: 512.7,
    fixedY: 384.2,
    hotkey: 'F7',
  });

  assert.equal(sanitized.rateMode, 'interval');
  assert.equal(sanitized.cps, 100);
  assert.equal(sanitized.intervalMs, 10);
  assert.equal(sanitized.clickType, 'double');
  assert.equal(sanitized.repeatMode, 'count');
  assert.equal(sanitized.repeatCount, 1);
  assert.equal(sanitized.positionMode, 'fixed');
  assert.equal(sanitized.fixedX, 513);
  assert.equal(sanitized.fixedY, 384);
  assert.equal(sanitized.hotkey, 'F7');
});

