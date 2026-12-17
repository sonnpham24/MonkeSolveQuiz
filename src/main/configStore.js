const fs = require('fs');
const path = require('path');
const { DEFAULT_AUTO_CLICK_CONFIG, sanitizeAutoClickConfig } = require('./clickConfig');

const DEFAULT_CONFIG = Object.freeze({
  apiKey: '',
  secondaryApiKey: '',
  model: 'gemini-2.5-flash',
  secondaryModel: 'gemini-3.5-flash-lite',
  useSearchGrounding: false,
  captureMode: 'fullscreen',
  captureRegion: null,
  overlay: {
    corner: 'br',
    x: null,
    y: null,
    opacity: 0.30,
    fontSize: 14,
    maxWidth: 320,
    excludeFromCapture: true,
    autoCopy: true,
  },
  hotkeys: {
    solve: 'F5',
    toggleVisibility: 'CommandOrControl+Shift+H',
    toggleMove: 'CommandOrControl+Shift+M',
  },
  autoClick: { ...DEFAULT_AUTO_CLICK_CONFIG },
});

function clamp(value, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function clampNullableInt(value, min, max, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.min(max, Math.max(min, num)));
}

function normalizeOverlayCorner(corner, fallback = 'br') {
  return ['tl', 'tr', 'bl', 'br', 'custom'].includes(corner) ? corner : fallback;
}

function normalizeHotkey(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function normalizeRegion(region) {
  if (!region || typeof region !== 'object') return null;
  const x = Number(region.x);
  const y = Number(region.y);
  const width = Number(region.width);
  const height = Number(region.height);
  if (![x, y, width, height].every(Number.isFinite) || width < 24 || height < 24) {
    return null;
  }
  return {
    displayId: region.displayId ?? null,
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function sanitizeConfig(raw = {}) {
  const overlayRaw = raw.overlay && typeof raw.overlay === 'object' ? raw.overlay : {};
  const hotkeysRaw = raw.hotkeys && typeof raw.hotkeys === 'object' ? raw.hotkeys : {};
  const region = normalizeRegion(raw.captureRegion);
  const captureMode = raw.captureMode === 'region' && region ? 'region' : 'fullscreen';

  return {
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : DEFAULT_CONFIG.apiKey,
    secondaryApiKey: typeof raw.secondaryApiKey === 'string'
      ? raw.secondaryApiKey.trim()
      : DEFAULT_CONFIG.secondaryApiKey,
    model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : DEFAULT_CONFIG.model,
    secondaryModel: typeof raw.secondaryModel === 'string' && raw.secondaryModel.trim()
      ? raw.secondaryModel.trim()
      : DEFAULT_CONFIG.secondaryModel,
    useSearchGrounding: typeof raw.useSearchGrounding === 'boolean'
      ? raw.useSearchGrounding
      : DEFAULT_CONFIG.useSearchGrounding,
    captureMode,
    captureRegion: region,
    overlay: {
      corner: normalizeOverlayCorner(overlayRaw.corner, DEFAULT_CONFIG.overlay.corner),
      x: clampNullableInt(overlayRaw.x, -10000, 10000, DEFAULT_CONFIG.overlay.x),
      y: clampNullableInt(overlayRaw.y, -10000, 10000, DEFAULT_CONFIG.overlay.y),
      opacity: Number(clamp(overlayRaw.opacity, 0.1, 0.95, DEFAULT_CONFIG.overlay.opacity).toFixed(2)),
      fontSize: Math.round(clamp(overlayRaw.fontSize, 11, 24, DEFAULT_CONFIG.overlay.fontSize)),
      maxWidth: Math.round(clamp(overlayRaw.maxWidth, 180, 560, DEFAULT_CONFIG.overlay.maxWidth)),
      excludeFromCapture: typeof overlayRaw.excludeFromCapture === 'boolean'
        ? overlayRaw.excludeFromCapture
        : DEFAULT_CONFIG.overlay.excludeFromCapture,
      autoCopy: typeof overlayRaw.autoCopy === 'boolean'
        ? overlayRaw.autoCopy
        : DEFAULT_CONFIG.overlay.autoCopy,
    },
    hotkeys: {
      solve: normalizeHotkey(hotkeysRaw.solve, DEFAULT_CONFIG.hotkeys.solve),
      toggleVisibility: normalizeHotkey(hotkeysRaw.toggleVisibility, DEFAULT_CONFIG.hotkeys.toggleVisibility),
      toggleMove: normalizeHotkey(hotkeysRaw.toggleMove, DEFAULT_CONFIG.hotkeys.toggleMove),
    },
    autoClick: sanitizeAutoClickConfig(raw.autoClick),
  };
}

function mergeConfig(base, patch) {
  return sanitizeConfig({
    ...base,
    ...patch,
    overlay: {
      ...(base.overlay || {}),
      ...((patch && patch.overlay) || {}),
    },
    hotkeys: {
      ...(base.hotkeys || {}),
      ...((patch && patch.hotkeys) || {}),
    },
    autoClick: {
      ...(base.autoClick || {}),
      ...((patch && patch.autoClick) || {}),
    },
  });
}

class ConfigStore {
  constructor({ filePath, safeStorage = null }) {
    this.filePath = filePath;
    this.safeStorage = safeStorage;
  }

  canEncrypt() {
    try {
      return Boolean(this.safeStorage && this.safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  decryptSecret(stored, encryptedProp, plainProp) {
    if (stored[encryptedProp] && this.canEncrypt()) {
      try {
        const buf = Buffer.from(stored[encryptedProp], 'base64');
        return this.safeStorage.decryptString(buf);
      } catch {
        return '';
      }
    }
    return typeof stored[plainProp] === 'string' ? stored[plainProp] : '';
  }

  encryptSecret(target, plainValue, encryptedProp, plainProp) {
    if (plainValue && this.canEncrypt()) {
      const encrypted = this.safeStorage.encryptString(plainValue);
      target[encryptedProp] = Buffer.from(encrypted).toString('base64');
      delete target[plainProp];
    } else {
      delete target[encryptedProp];
    }
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) {
        return sanitizeConfig();
      }
      const rawText = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(rawText);
      const apiKey = this.decryptSecret(parsed, 'encryptedApiKey', 'apiKey');
      const secondaryApiKey = this.decryptSecret(parsed, 'encryptedSecondaryApiKey', 'secondaryApiKey');
      return sanitizeConfig({ ...parsed, apiKey, secondaryApiKey });
    } catch {
      return sanitizeConfig();
    }
  }

  save(patch) {
    const current = this.load();
    const next = mergeConfig(current, patch);
    const toPersist = { ...next };

    this.encryptSecret(toPersist, next.apiKey, 'encryptedApiKey', 'apiKey');
    this.encryptSecret(toPersist, next.secondaryApiKey, 'encryptedSecondaryApiKey', 'secondaryApiKey');

    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(toPersist, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
    return next;
  }
}

module.exports = {
  DEFAULT_CONFIG,
  ConfigStore,
  sanitizeConfig,
  mergeConfig,
  normalizeRegion,
};

