const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DEFAULT_CPS,
  DEFAULT_INTERVAL_MS,
  DEFAULT_HOLD_MS,
  DEFAULT_AUTO_CLICK_CONFIG,
  sanitizeAutoClickConfig,
} = require('../src/main/clickConfig');

test('DEFAULT_AUTO_CLICK_CONFIG uses 100 CPS at cursor with 500ms left-mouse hold', () => {
  assert.equal(DEFAULT_AUTO_CLICK_CONFIG.enabled, true);
  assert.equal(DEFAULT_AUTO_CLICK_CONFIG.cps, DEFAULT_CPS);
  assert.equal(DEFAULT_AUTO_CLICK_CONFIG.cps, 100);
  assert.equal(DEFAULT_AUTO_CLICK_CONFIG.intervalMs, DEFAULT_INTERVAL_MS);
  assert.equal(DEFAULT_AUTO_CLICK_CONFIG.intervalMs, 10);
  assert.equal(DEFAULT_AUTO_CLICK_CONFIG.holdMs, DEFAULT_HOLD_MS);
  assert.equal(DEFAULT_AUTO_CLICK_CONFIG.holdMs, 500);
});

test('sanitizeAutoClickConfig preserves enabled boolean and keeps fixed hold/CPS defaults', () => {
  const disabled = sanitizeAutoClickConfig({ enabled: false, cps: 10, holdMs: 9999, hotkey: 'F6' });
  assert.deepEqual(disabled, {
    enabled: false,
    holdMs: 500,
    cps: 100,
    intervalMs: 10,
  });

  const fallback = sanitizeAutoClickConfig({ enabled: 'bad' });
  assert.equal(fallback.enabled, true);
});
