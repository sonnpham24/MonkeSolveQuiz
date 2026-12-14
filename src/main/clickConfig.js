const MIN_INTERVAL_MS = 10;
const MAX_INTERVAL_MS = 3_600_000;
const MIN_CPS = 0.01;
const MAX_CPS = 100;
const DEFAULT_CPS = 100;

const DEFAULT_AUTO_CLICK_CONFIG = Object.freeze({
  rateMode: 'cps', // 'cps' | 'interval'
  cps: DEFAULT_CPS,
  intervalMs: 10,
  clickType: 'single', // 'single' | 'double'
  repeatMode: 'infinite', // 'infinite' | 'count'
  repeatCount: 100,
  positionMode: 'cursor', // 'cursor' | 'fixed'
  fixedX: 0,
  fixedY: 0,
  hotkey: 'F6',
});

function cpsToIntervalMs(cps) {
  const num = Number(cps);
  if (!Number.isFinite(num) || num < MIN_CPS || num > MAX_CPS) {
    return null;
  }
  const raw = Math.round(1000 / num);
  return Math.max(MIN_INTERVAL_MS, Math.min(MAX_INTERVAL_MS, raw));
}

function intervalMsToCps(intervalMs) {
  const num = Math.round(Number(intervalMs));
  if (!Number.isFinite(num)) return DEFAULT_CPS;
  const clamped = Math.max(MIN_INTERVAL_MS, Math.min(MAX_INTERVAL_MS, num));
  return Math.round((1000 / clamped) * 100) / 100;
}

function validateClickConfig(config) {
  if (!config || typeof config !== 'object') {
    return { valid: false, error: 'Cấu hình AutoClicker không hợp lệ', intervalMs: 0 };
  }

  let intervalMs;
  if (config.rateMode === 'interval') {
    const ms = Number(config.intervalMs);
    if (!Number.isInteger(ms) || ms < MIN_INTERVAL_MS || ms > MAX_INTERVAL_MS) {
      return {
        valid: false,
        error: `Khoảng click phải từ ${MIN_INTERVAL_MS} đến ${MAX_INTERVAL_MS.toLocaleString('en-US')} ms`,
        intervalMs: 0,
      };
    }
    intervalMs = ms;
  } else {
    const resolved = cpsToIntervalMs(config.cps);
    if (resolved === null) {
      return {
        valid: false,
        error: `CPS phải trong khoảng ${MIN_CPS} – ${MAX_CPS}`,
        intervalMs: 0,
      };
    }
    intervalMs = resolved;
  }

  if (config.repeatMode === 'count') {
    const cnt = Number(config.repeatCount);
    if (!Number.isInteger(cnt) || cnt < 1) {
      return { valid: false, error: 'Số lần lặp phải từ 1 trở lên', intervalMs: 0 };
    }
  }

  if (config.positionMode === 'fixed') {
    if (!Number.isFinite(Number(config.fixedX)) || !Number.isFinite(Number(config.fixedY))) {
      return { valid: false, error: 'Tọa độ cố định X/Y không hợp lệ', intervalMs: 0 };
    }
  }

  return { valid: true, error: null, intervalMs };
}

function clampNum(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitizeAutoClickConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rateMode = src.rateMode === 'interval' ? 'interval' : 'cps';
  const cps = Number(clampNum(src.cps, MIN_CPS, MAX_CPS, DEFAULT_AUTO_CLICK_CONFIG.cps).toFixed(2));
  const intervalMs = Math.round(
    clampNum(src.intervalMs, MIN_INTERVAL_MS, MAX_INTERVAL_MS, DEFAULT_AUTO_CLICK_CONFIG.intervalMs)
  );
  const hotkey = typeof src.hotkey === 'string' && src.hotkey.trim()
    ? src.hotkey.trim()
    : DEFAULT_AUTO_CLICK_CONFIG.hotkey;

  return {
    rateMode,
    cps,
    intervalMs,
    clickType: src.clickType === 'double' ? 'double' : 'single',
    repeatMode: src.repeatMode === 'count' ? 'count' : 'infinite',
    repeatCount: Math.max(1, Math.round(clampNum(src.repeatCount, 1, 10_000_000, DEFAULT_AUTO_CLICK_CONFIG.repeatCount))),
    positionMode: src.positionMode === 'fixed' ? 'fixed' : 'cursor',
    fixedX: Math.round(clampNum(src.fixedX, -20000, 20000, 0)),
    fixedY: Math.round(clampNum(src.fixedY, -20000, 20000, 0)),
    hotkey,
  };
}

module.exports = {
  MIN_INTERVAL_MS,
  MAX_INTERVAL_MS,
  MIN_CPS,
  MAX_CPS,
  DEFAULT_CPS,
  DEFAULT_AUTO_CLICK_CONFIG,
  cpsToIntervalMs,
  intervalMsToCps,
  validateClickConfig,
  sanitizeAutoClickConfig,
};

