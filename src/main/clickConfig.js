const DEFAULT_CPS = 100;
const DEFAULT_INTERVAL_MS = 10;
const DEFAULT_HOLD_MS = 500;

const DEFAULT_AUTO_CLICK_CONFIG = Object.freeze({
  enabled: true,
  holdMs: DEFAULT_HOLD_MS,
  cps: DEFAULT_CPS,
  intervalMs: DEFAULT_INTERVAL_MS,
});

function sanitizeAutoClickConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_AUTO_CLICK_CONFIG.enabled,
    holdMs: DEFAULT_HOLD_MS,
    cps: DEFAULT_CPS,
    intervalMs: DEFAULT_INTERVAL_MS,
  };
}

module.exports = {
  DEFAULT_CPS,
  DEFAULT_INTERVAL_MS,
  DEFAULT_HOLD_MS,
  DEFAULT_AUTO_CLICK_CONFIG,
  sanitizeAutoClickConfig,
};

