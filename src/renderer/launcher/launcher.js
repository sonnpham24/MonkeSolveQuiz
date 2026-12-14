const el = {
  apiKeyInput: document.getElementById('apiKeyInput'),
  toggleKeyBtn: document.getElementById('toggleKeyBtn'),
  testKeyBtn: document.getElementById('testKeyBtn'),
  keyStatus: document.getElementById('keyStatus'),
  modelSelect: document.getElementById('modelSelect'),
  searchGroundingToggle: document.getElementById('searchGroundingToggle'),
  modeFullscreen: document.getElementById('modeFullscreen'),
  modeRegion: document.getElementById('modeRegion'),
  selectRegionBtn: document.getElementById('selectRegionBtn'),
  regionSummary: document.getElementById('regionSummary'),
  posSummary: document.getElementById('posSummary'),
  opacityRange: document.getElementById('opacityRange'),
  opacityVal: document.getElementById('opacityVal'),
  fontSizeRange: document.getElementById('fontSizeRange'),
  fontSizeVal: document.getElementById('fontSizeVal'),
  maxWidthRange: document.getElementById('maxWidthRange'),
  maxWidthVal: document.getElementById('maxWidthVal'),
  autoCopyToggle: document.getElementById('autoCopyToggle'),
  excludeCaptureToggle: document.getElementById('excludeCaptureToggle'),
  hkSolve: document.getElementById('hkSolve'),
  hkVisibility: document.getElementById('hkVisibility'),
  hkMove: document.getElementById('hkMove'),
  hotkeyHint: document.getElementById('hotkeyHint'),
  previewOverlay: document.getElementById('previewOverlay'),
  versionBadge: document.getElementById('versionBadge'),
  updateBtn: document.getElementById('updateBtn'),
  startError: document.getElementById('startError'),
  startBtn: document.getElementById('startBtn'),
};

let currentConfig = null;
let previewCorner = 'tl';
let updaterState = { status: 'idle' };

function formatAcceleratorLabel(acc) {
  return (acc || '').replace(/CommandOrControl/g, 'Ctrl');
}

function updatePreview() {
  const opacity = Number(el.opacityRange.value) / 100;
  const fontSize = Number(el.fontSizeRange.value);
  const maxWidth = Number(el.maxWidthRange.value);
  el.previewOverlay.style.opacity = String(opacity);
  el.previewOverlay.style.fontSize = `${Math.min(18, fontSize)}px`;
  el.previewOverlay.style.maxWidth = `${Math.round(maxWidth * 0.58)}px`;
  el.previewOverlay.className = `preview-overlay pos-${previewCorner}`;
}

function renderConfig(cfg) {
  currentConfig = cfg;
  el.apiKeyInput.value = cfg.apiKey || '';
  el.modelSelect.value = cfg.model || 'gemini-2.5-flash';
  el.searchGroundingToggle.checked = Boolean(cfg.useSearchGrounding);

  el.modeFullscreen.checked = cfg.captureMode !== 'region';
  el.modeRegion.checked = cfg.captureMode === 'region';

  if (cfg.captureRegion) {
    el.regionSummary.textContent = `${cfg.captureRegion.width}×${cfg.captureRegion.height}`;
  } else {
    el.regionSummary.textContent = 'Toàn màn hình';
  }

  el.posSummary.textContent = `${cfg.overlay.x}, ${cfg.overlay.y}`;
  const opacityPct = Math.round(cfg.overlay.opacity * 100);
  el.opacityRange.value = String(opacityPct);
  el.opacityVal.textContent = `${opacityPct}%`;

  el.fontSizeRange.value = String(cfg.overlay.fontSize);
  el.fontSizeVal.textContent = `${cfg.overlay.fontSize}px`;

  el.maxWidthRange.value = String(cfg.overlay.maxWidth);
  el.maxWidthVal.textContent = `${cfg.overlay.maxWidth}px`;

  el.autoCopyToggle.checked = Boolean(cfg.overlay.autoCopy);
  el.excludeCaptureToggle.checked = Boolean(cfg.overlay.excludeFromCapture);

  const solveLabel = formatAcceleratorLabel(cfg.hotkeys.solve);
  el.hkSolve.value = solveLabel;
  el.hkVisibility.value = formatAcceleratorLabel(cfg.hotkeys.toggleVisibility);
  el.hkMove.value = formatAcceleratorLabel(cfg.hotkeys.toggleMove);
  el.hotkeyHint.textContent = `Nhấn ${solveLabel} để giải khi đang chạy`;

  updatePreview();
}

async function patchConfig(patch) {
  if (!window.monkeLauncher) return;
  const res = await window.monkeLauncher.saveConfig(patch);
  if (res && res.config) {
    renderConfig(res.config);
  }
}

function eventToAccelerator(ev) {
  const mods = [];
  if (ev.ctrlKey || ev.metaKey) mods.push('CommandOrControl');
  if (ev.altKey) mods.push('Alt');
  if (ev.shiftKey) mods.push('Shift');

  const key = ev.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(key)) return null;

  let normalized = key;
  if (key === ' ') normalized = 'Space';
  else if (key.length === 1) normalized = key.toUpperCase();
  else if (key.startsWith('Arrow')) normalized = key.replace('Arrow', '');

  if (mods.length === 0 && !/^F\d{1,2}$/.test(normalized)) {
    return null;
  }
  return [...mods, normalized].join('+');
}

function bindHotkeyField(inputEl, hotkeyName) {
  inputEl.addEventListener('keydown', async (ev) => {
    ev.preventDefault();
    if (ev.key === 'Escape') {
      inputEl.blur();
      return;
    }
    const acc = eventToAccelerator(ev);
    if (!acc) return;
    await patchConfig({ hotkeys: { [hotkeyName]: acc } });
    inputEl.blur();
  });
}

el.toggleKeyBtn.addEventListener('click', () => {
  const isHidden = el.apiKeyInput.type === 'password';
  el.apiKeyInput.type = isHidden ? 'text' : 'password';
  el.toggleKeyBtn.textContent = isHidden ? 'Ẩn' : 'Hiện';
});

el.apiKeyInput.addEventListener('change', () => {
  patchConfig({ apiKey: el.apiKeyInput.value.trim() });
});

el.testKeyBtn.addEventListener('click', async () => {
  if (!window.monkeLauncher) return;
  const apiKey = el.apiKeyInput.value.trim();
  const model = el.modelSelect.value;
  await patchConfig({ apiKey, model });
  el.keyStatus.className = 'status-line';
  el.keyStatus.textContent = 'Đang kiểm tra...';
  const result = await window.monkeLauncher.testKey({ apiKey, model });
  el.keyStatus.className = `status-line ${result.ok ? 'status-line--ok' : 'status-line--err'}`;
  el.keyStatus.textContent = result.message;
});

el.modelSelect.addEventListener('change', () => {
  patchConfig({ model: el.modelSelect.value });
});

el.searchGroundingToggle.addEventListener('change', () => {
  patchConfig({ useSearchGrounding: el.searchGroundingToggle.checked });
});

el.modeFullscreen.addEventListener('change', () => {
  if (el.modeFullscreen.checked) patchConfig({ captureMode: 'fullscreen' });
});

el.modeRegion.addEventListener('change', async () => {
  if (el.modeRegion.checked) {
    if (!currentConfig?.captureRegion && window.monkeLauncher) {
      const updated = await window.monkeLauncher.selectRegion();
      renderConfig(updated);
    } else {
      patchConfig({ captureMode: 'region' });
    }
  }
});

el.selectRegionBtn.addEventListener('click', async () => {
  if (!window.monkeLauncher) return;
  const updated = await window.monkeLauncher.selectRegion();
  if (updated) renderConfig(updated);
});

document.querySelectorAll('[data-corner]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    previewCorner = btn.dataset.corner || 'tl';
    updatePreview();
    if (!window.monkeLauncher || !currentConfig) return;
    const { primaryWorkArea } = await window.monkeLauncher.getDisplays();
    const pad = 24;
    const width = currentConfig.overlay.maxWidth || 320;
    const approxH = 72;
    const x = previewCorner.includes('r')
      ? primaryWorkArea.x + primaryWorkArea.width - width - pad
      : primaryWorkArea.x + pad;
    const y = previewCorner.includes('b')
      ? primaryWorkArea.y + primaryWorkArea.height - approxH - pad
      : primaryWorkArea.y + pad;
    await patchConfig({ overlay: { x, y } });
  });
});

el.opacityRange.addEventListener('input', () => {
  el.opacityVal.textContent = `${el.opacityRange.value}%`;
  updatePreview();
});
el.opacityRange.addEventListener('change', () => {
  patchConfig({ overlay: { opacity: Number(el.opacityRange.value) / 100 } });
});

el.fontSizeRange.addEventListener('input', () => {
  el.fontSizeVal.textContent = `${el.fontSizeRange.value}px`;
  updatePreview();
});
el.fontSizeRange.addEventListener('change', () => {
  patchConfig({ overlay: { fontSize: Number(el.fontSizeRange.value) } });
});

el.maxWidthRange.addEventListener('input', () => {
  el.maxWidthVal.textContent = `${el.maxWidthRange.value}px`;
  updatePreview();
});
el.maxWidthRange.addEventListener('change', () => {
  patchConfig({ overlay: { maxWidth: Number(el.maxWidthRange.value) } });
});

el.autoCopyToggle.addEventListener('change', () => {
  patchConfig({ overlay: { autoCopy: el.autoCopyToggle.checked } });
});

el.excludeCaptureToggle.addEventListener('change', () => {
  patchConfig({ overlay: { excludeFromCapture: el.excludeCaptureToggle.checked } });
});

bindHotkeyField(el.hkSolve, 'solve');
bindHotkeyField(el.hkVisibility, 'toggleVisibility');
bindHotkeyField(el.hkMove, 'toggleMove');

el.startBtn.addEventListener('click', async () => {
  if (!window.monkeLauncher) return;
  el.startError.textContent = '';
  await patchConfig({ apiKey: el.apiKeyInput.value.trim(), model: el.modelSelect.value });
  const res = await window.monkeLauncher.startActive();
  if (res && !res.ok) {
    el.startError.textContent = res.message || 'Không thể khởi chạy chế độ ẩn danh';
  }
});

function renderUpdaterState(state) {
  if (!state) return;
  updaterState = state;
  if (state.currentVersion) {
    el.versionBadge.textContent = `v${state.currentVersion}`;
  }
  el.updateBtn.dataset.state = state.status || 'idle';
  if (state.status === 'downloaded') {
    el.updateBtn.textContent = `Cập nhật v${state.nextVersion || 'mới'}`;
  } else if (state.status === 'downloading' || state.status === 'checking' || state.status === 'up-to-date' || state.status === 'error' || state.status === 'dev-mode') {
    el.updateBtn.textContent = state.message || 'Kiểm tra cập nhật';
  } else {
    el.updateBtn.textContent = 'Kiểm tra cập nhật';
  }
}

el.updateBtn.addEventListener('click', async () => {
  if (!window.monkeLauncher) return;
  if (updaterState.status === 'downloaded') {
    await window.monkeLauncher.installUpdate();
    return;
  }
  const next = await window.monkeLauncher.checkUpdates();
  renderUpdaterState(next);
});

updatePreview();
if (window.monkeLauncher) {
  window.monkeLauncher.getConfig().then(renderConfig);
  window.monkeLauncher.getVersion().then((ver) => {
    if (ver) el.versionBadge.textContent = `v${ver}`;
  });
  window.monkeLauncher.getUpdaterState().then(renderUpdaterState);
  window.monkeLauncher.onUpdaterStatus(renderUpdaterState);
}
