const el = {
  tabQuizBtn: document.getElementById('tabQuizBtn'),
  tabClickerBtn: document.getElementById('tabClickerBtn'),
  panelQuiz: document.getElementById('panelQuiz'),
  panelClicker: document.getElementById('panelClicker'),

  apiKeyInput: document.getElementById('apiKeyInput'),
  toggleKeyBtn: document.getElementById('toggleKeyBtn'),
  testKeyBtn: document.getElementById('testKeyBtn'),
  keyStatus: document.getElementById('keyStatus'),
  secondaryApiKeyInput: document.getElementById('secondaryApiKeyInput'),
  toggleSecondaryKeyBtn: document.getElementById('toggleSecondaryKeyBtn'),
  testSecondaryKeyBtn: document.getElementById('testSecondaryKeyBtn'),
  secondaryKeyStatus: document.getElementById('secondaryKeyStatus'),
  modelSelect: document.getElementById('modelSelect'),
  secondaryModelSelect: document.getElementById('secondaryModelSelect'),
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

  acModeCps: document.getElementById('acModeCps'),
  acModeInterval: document.getElementById('acModeInterval'),
  acRateInput: document.getElementById('acRateInput'),
  acRateSummary: document.getElementById('acRateSummary'),
  acClickSingle: document.getElementById('acClickSingle'),
  acClickDouble: document.getElementById('acClickDouble'),
  acRepeatInfinite: document.getElementById('acRepeatInfinite'),
  acRepeatCount: document.getElementById('acRepeatCount'),
  acRepeatInput: document.getElementById('acRepeatInput'),
  acPosCursor: document.getElementById('acPosCursor'),
  acPosFixed: document.getElementById('acPosFixed'),
  acPickPointBtn: document.getElementById('acPickPointBtn'),
  acFixedX: document.getElementById('acFixedX'),
  acFixedY: document.getElementById('acFixedY'),
  acHotkeyInput: document.getElementById('acHotkeyInput'),
  acStatusBadge: document.getElementById('acStatusBadge'),
  acClickCount: document.getElementById('acClickCount'),
  acProfileSummary: document.getElementById('acProfileSummary'),
  acError: document.getElementById('acError'),
  acToggleBtn: document.getElementById('acToggleBtn'),
};

let currentConfig = null;
let previewCorner = 'br';
let updaterState = { status: 'idle' };
let autoClickState = { running: false, clicks: 0, error: null };
let cachedPrimaryWorkArea = null;

function formatAcceleratorLabel(acc) {
  return (acc || '').replace(/CommandOrControl/g, 'Ctrl');
}

function setActiveTab(tab) {
  const isQuiz = tab === 'quiz';
  el.tabQuizBtn.classList.toggle('is-active', isQuiz);
  el.tabClickerBtn.classList.toggle('is-active', !isQuiz);
  el.panelQuiz.hidden = !isQuiz;
  el.panelClicker.hidden = isQuiz;
}

el.tabQuizBtn.addEventListener('click', () => setActiveTab('quiz'));
el.tabClickerBtn.addEventListener('click', () => setActiveTab('clicker'));

function updatePreview() {
  const opacity = Number(el.opacityRange.value) / 100;
  const fontSize = Number(el.fontSizeRange.value);
  const maxWidth = Number(el.maxWidthRange.value);
  el.previewOverlay.style.opacity = String(opacity);
  el.previewOverlay.style.fontSize = `${Math.min(18, fontSize)}px`;
  el.previewOverlay.style.maxWidth = `${Math.round(maxWidth * 0.58)}px`;
  el.previewOverlay.className = `preview-overlay pos-${previewCorner}`;
}

function updateRateSummary(ac) {
  if (!ac) return;
  if (ac.rateMode === 'interval') {
    const ms = Math.max(10, Math.min(3_600_000, Math.round(Number(ac.intervalMs) || 10)));
    const cps = Math.round((1000 / ms) * 100) / 100;
    el.acRateSummary.textContent = `≈ ${cps} CPS`;
  } else {
    const cps = Math.max(0.01, Math.min(100, Number(ac.cps) || 100));
    const ms = Math.max(10, Math.round(1000 / cps));
    el.acRateSummary.textContent = `${ms} ms`;
  }
}

function renderAutoClickConfig(ac) {
  if (!ac) return;
  const isInterval = ac.rateMode === 'interval';
  el.acModeCps.checked = !isInterval;
  el.acModeInterval.checked = isInterval;
  el.acRateInput.min = isInterval ? '10' : '0.01';
  el.acRateInput.max = isInterval ? '3600000' : '100';
  el.acRateInput.step = isInterval ? '1' : 'any';
  el.acRateInput.value = String(isInterval ? ac.intervalMs : ac.cps);
  updateRateSummary(ac);

  el.acClickSingle.checked = ac.clickType !== 'double';
  el.acClickDouble.checked = ac.clickType === 'double';

  const isCount = ac.repeatMode === 'count';
  el.acRepeatInfinite.checked = !isCount;
  el.acRepeatCount.checked = isCount;
  el.acRepeatInput.disabled = !isCount;
  el.acRepeatInput.value = String(ac.repeatCount ?? 100);

  const isFixed = ac.positionMode === 'fixed';
  el.acPosCursor.checked = !isFixed;
  el.acPosFixed.checked = isFixed;
  el.acFixedX.value = String(ac.fixedX ?? 0);
  el.acFixedY.value = String(ac.fixedY ?? 0);

  const acKeyLabel = formatAcceleratorLabel(ac.hotkey || 'F6');
  el.acHotkeyInput.value = acKeyLabel;

  const rateText = isInterval ? `${ac.intervalMs} ms` : `${ac.cps} CPS`;
  const clickText = ac.clickType === 'double' ? 'Đúp' : 'Đơn';
  const posText = isFixed ? `(${ac.fixedX}, ${ac.fixedY})` : 'Theo con trỏ';
  el.acProfileSummary.textContent = `${rateText} · ${clickText} · ${posText}`;
  renderAutoClickState(autoClickState);
}

function renderAutoClickState(state) {
  if (!state) return;
  autoClickState = state;
  el.acClickCount.textContent = String(state.clicks ?? 0);
  el.acError.textContent = state.error || '';
  el.acStatusBadge.textContent = state.running ? 'Đang chạy' : 'Đang dừng';
  el.acStatusBadge.classList.toggle('ac-status-running', Boolean(state.running));

  const acKey = formatAcceleratorLabel(currentConfig?.autoClick?.hotkey || el.acHotkeyInput.value || 'F6');
  el.acToggleBtn.textContent = state.running ? `Dừng AutoClick (${acKey})` : `Bắt đầu AutoClick (${acKey})`;
}

function computeCornerCoords(corner, maxWidth, workArea) {
  const pad = 24;
  const width = maxWidth || 320;
  const approxH = 72;
  const x = corner.includes('r')
    ? workArea.x + workArea.width - width - pad
    : workArea.x + pad;
  const y = corner.includes('b')
    ? workArea.y + workArea.height - approxH - pad
    : workArea.y + pad;
  return { x: Math.round(x), y: Math.round(y) };
}

function updateCornerButtons(activeCorner) {
  document.querySelectorAll('[data-corner]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.corner === activeCorner);
  });
}

function inferCornerFromCoords(x, y, workArea) {
  if (x === null || y === null || !workArea) return 'br';
  const midX = workArea.x + workArea.width / 2;
  const midY = workArea.y + workArea.height / 2;
  const h = x >= midX ? 'r' : 'l';
  const v = y >= midY ? 'b' : 't';
  return `${v}${h}`;
}

function ensureSelectOption(selectEl, value, label = value) {
  if (!value) return;
  const exists = Array.from(selectEl.options).some((opt) => opt.value === value);
  if (!exists) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    selectEl.appendChild(opt);
  }
}

function populateModelSelect(selectEl, models, preferredValue, preferLite = false) {
  if (!Array.isArray(models) || models.length === 0) {
    return { changed: false, value: selectEl.value };
  }
  const prev = preferredValue || selectEl.value;
  selectEl.innerHTML = '';
  for (const m of models) {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.id;
    selectEl.appendChild(opt);
  }
  const hasPrev = models.some((m) => m.id === prev);
  if (hasPrev) {
    selectEl.value = prev;
    return { changed: false, value: prev };
  }
  const fallback = (preferLite && models.find((m) => m.id.includes('flash') && m.id.includes('lite')))
    || models.find((m) => m.id.includes('flash'))
    || models[0];
  selectEl.value = fallback.id;
  return { changed: fallback.id !== prev, value: fallback.id };
}

async function syncModelsForKey({ keyVal, selectEl, modelField, preferLite = false }) {
  if (!window.monkeLauncher?.listModels || !keyVal) return;
  const listed = await window.monkeLauncher.listModels({ apiKey: keyVal });
  if (!listed?.ok || !Array.isArray(listed.models) || listed.models.length === 0) return;
  const res = populateModelSelect(selectEl, listed.models, selectEl.value, preferLite);
  if (res.changed) {
    await patchConfig({ [modelField]: res.value });
  }
}

function renderConfig(cfg) {
  currentConfig = cfg;
  el.apiKeyInput.value = cfg.apiKey || '';
  el.secondaryApiKeyInput.value = cfg.secondaryApiKey || '';
  const primaryModel = cfg.model || 'gemini-2.5-flash';
  const secondaryModel = cfg.secondaryModel || 'gemini-3.1-flash-lite';
  ensureSelectOption(el.modelSelect, primaryModel);
  ensureSelectOption(el.secondaryModelSelect, secondaryModel);
  el.modelSelect.value = primaryModel;
  el.secondaryModelSelect.value = secondaryModel;
  el.searchGroundingToggle.checked = Boolean(cfg.useSearchGrounding);

  el.modeFullscreen.checked = cfg.captureMode !== 'region';
  el.modeRegion.checked = cfg.captureMode === 'region';

  if (cfg.captureRegion) {
    el.regionSummary.textContent = `${cfg.captureRegion.width}×${cfg.captureRegion.height}`;
  } else {
    el.regionSummary.textContent = 'Toàn màn hình';
  }

  const savedCorner = cfg.overlay.corner || 'br';
  if (['tl', 'tr', 'bl', 'br'].includes(savedCorner)) {
    previewCorner = savedCorner;
    updateCornerButtons(savedCorner);
  } else {
    previewCorner = inferCornerFromCoords(cfg.overlay.x, cfg.overlay.y, cachedPrimaryWorkArea);
    updateCornerButtons(null);
  }

  if (cfg.overlay.x !== null && cfg.overlay.y !== null) {
    el.posSummary.textContent = `${cfg.overlay.x}, ${cfg.overlay.y}`;
  } else {
    el.posSummary.textContent = 'Dưới phải';
  }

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
  const acLabel = formatAcceleratorLabel(cfg.autoClick?.hotkey || 'F6');
  el.hkSolve.value = solveLabel;
  el.hkVisibility.value = formatAcceleratorLabel(cfg.hotkeys.toggleVisibility);
  el.hkMove.value = formatAcceleratorLabel(cfg.hotkeys.toggleMove);
  el.hotkeyHint.textContent = `Phím giải: ${solveLabel} · AutoClick: ${acLabel}`;

  renderAutoClickConfig(cfg.autoClick);
  updatePreview();
}

async function patchConfig(patch) {
  if (!window.monkeLauncher) return;
  const res = await window.monkeLauncher.saveConfig(patch);
  if (res && res.config) {
    renderConfig(res.config);
  }
}

function collectModifiers(ev) {
  const mods = [];
  if (ev.ctrlKey || ev.metaKey) mods.push('CommandOrControl');
  if (ev.altKey) mods.push('Alt');
  if (ev.shiftKey) mods.push('Shift');
  return mods;
}

function eventToAccelerator(ev) {
  const key = ev.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(key)) return null;

  const mods = collectModifiers(ev);
  let normalized = key;
  if (key === ' ') normalized = 'Space';
  else if (key.length === 1) normalized = key.toUpperCase();
  else if (key.startsWith('Arrow')) normalized = key.replace('Arrow', '');

  if (mods.length === 0 && !/^F\d{1,2}$/.test(normalized)) {
    return null;
  }
  return [...mods, normalized].join('+');
}

function mouseEventToAccelerator(ev) {
  if (ev.button !== 3 && ev.button !== 4) return null;
  const buttonName = ev.button === 3 ? 'Mouse4' : 'Mouse5';
  return [...collectModifiers(ev), buttonName].join('+');
}

function bindHotkeyField(inputEl, onSelect, { allowMouse = false } = {}) {
  inputEl.addEventListener('focus', () => window.monkeLauncher?.pauseHotkeys());
  inputEl.addEventListener('blur', () => window.monkeLauncher?.resumeHotkeys());
  inputEl.addEventListener('keydown', async (ev) => {
    ev.preventDefault();
    if (ev.key === 'Escape') {
      inputEl.blur();
      return;
    }
    const acc = eventToAccelerator(ev);
    if (!acc) return;
    await onSelect(acc);
    inputEl.blur();
  });

  if (allowMouse) {
    const handleMouseButton = async (ev) => {
      if (document.activeElement !== inputEl) return;
      if (ev.button !== 3 && ev.button !== 4) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.type !== 'mousedown') return;
      const acc = mouseEventToAccelerator(ev);
      if (!acc) return;
      await onSelect(acc);
      inputEl.blur();
    };
    document.addEventListener('mousedown', handleMouseButton, true);
    document.addEventListener('mouseup', handleMouseButton, true);
    document.addEventListener('auxclick', handleMouseButton, true);
  }
}

function bindApiKeyControls({ inputEl, toggleBtn, testBtn, statusEl, fieldName, modelSelectEl, modelField, preferLite = false }) {
  toggleBtn.addEventListener('click', () => {
    const isHidden = inputEl.type === 'password';
    inputEl.type = isHidden ? 'text' : 'password';
    toggleBtn.textContent = isHidden ? 'Ẩn' : 'Hiện';
  });

  inputEl.addEventListener('change', async () => {
    const keyVal = inputEl.value.trim();
    await patchConfig({ [fieldName]: keyVal });
    if (keyVal) {
      await syncModelsForKey({ keyVal, selectEl: modelSelectEl, modelField, preferLite });
    }
  });

  testBtn.addEventListener('click', async () => {
    if (!window.monkeLauncher) return;
    const keyVal = inputEl.value.trim();
    const model = modelSelectEl.value;
    await patchConfig({ [fieldName]: keyVal, [modelField]: model });
    statusEl.className = 'status-line';
    statusEl.textContent = 'Đang kiểm tra...';
    let result = await window.monkeLauncher.testKey({ apiKey: keyVal, model, preferLite });

    if (!result.ok && result.notFoundModel && Array.isArray(result.availableModels) && result.suggestedModel) {
      populateModelSelect(modelSelectEl, result.availableModels, result.suggestedModel, preferLite);
      await patchConfig({ [fieldName]: keyVal, [modelField]: result.suggestedModel });
      if (result.verifiedSuggestion) {
        result = { ok: true, message: `Tự chọn ${result.suggestedModel} · Kết nối ${result.suggestedModel} thành công` };
      } else {
        const retry = await window.monkeLauncher.testKey({ apiKey: keyVal, model: result.suggestedModel, preferLite });
        result = retry.ok
          ? { ok: true, message: `Tự chọn ${result.suggestedModel} · ${retry.message}` }
          : retry;
      }
    } else if (result.ok) {
      syncModelsForKey({ keyVal, selectEl: modelSelectEl, modelField, preferLite });
    }

    statusEl.className = `status-line ${result.ok ? 'status-line--ok' : 'status-line--err'}`;
    statusEl.textContent = result.message;
  });
}

bindApiKeyControls({
  inputEl: el.apiKeyInput,
  toggleBtn: el.toggleKeyBtn,
  testBtn: el.testKeyBtn,
  statusEl: el.keyStatus,
  fieldName: 'apiKey',
  modelSelectEl: el.modelSelect,
  modelField: 'model',
  preferLite: false,
});

bindApiKeyControls({
  inputEl: el.secondaryApiKeyInput,
  toggleBtn: el.toggleSecondaryKeyBtn,
  testBtn: el.testSecondaryKeyBtn,
  statusEl: el.secondaryKeyStatus,
  fieldName: 'secondaryApiKey',
  modelSelectEl: el.secondaryModelSelect,
  modelField: 'secondaryModel',
  preferLite: true,
});

el.modelSelect.addEventListener('change', () => {
  patchConfig({ model: el.modelSelect.value });
});

el.secondaryModelSelect.addEventListener('change', () => {
  patchConfig({ secondaryModel: el.secondaryModelSelect.value });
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
    const corner = btn.dataset.corner || 'br';
    previewCorner = corner;
    updateCornerButtons(corner);
    updatePreview();
    if (!window.monkeLauncher || !currentConfig) return;
    const { primaryWorkArea } = await window.monkeLauncher.getDisplays();
    cachedPrimaryWorkArea = primaryWorkArea;
    const { x, y } = computeCornerCoords(corner, currentConfig.overlay.maxWidth, primaryWorkArea);
    await patchConfig({ overlay: { corner, x, y } });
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
el.maxWidthRange.addEventListener('change', async () => {
  const maxWidth = Number(el.maxWidthRange.value);
  const patch = { maxWidth };
  const corner = currentConfig?.overlay?.corner;
  if (['tl', 'tr', 'bl', 'br'].includes(corner) && window.monkeLauncher) {
    const workArea = cachedPrimaryWorkArea || (await window.monkeLauncher.getDisplays()).primaryWorkArea;
    cachedPrimaryWorkArea = workArea;
    const pos = computeCornerCoords(corner, maxWidth, workArea);
    patch.x = pos.x;
    patch.y = pos.y;
  }
  patchConfig({ overlay: patch });
});

el.autoCopyToggle.addEventListener('change', () => {
  patchConfig({ overlay: { autoCopy: el.autoCopyToggle.checked } });
});

el.excludeCaptureToggle.addEventListener('change', () => {
  patchConfig({ overlay: { excludeFromCapture: el.excludeCaptureToggle.checked } });
});

bindHotkeyField(el.hkSolve, (acc) => patchConfig({ hotkeys: { solve: acc } }), { allowMouse: true });
bindHotkeyField(el.hkVisibility, (acc) => patchConfig({ hotkeys: { toggleVisibility: acc } }));
bindHotkeyField(el.hkMove, (acc) => patchConfig({ hotkeys: { toggleMove: acc } }));
bindHotkeyField(el.acHotkeyInput, (acc) => patchConfig({ autoClick: { hotkey: acc } }));

el.acModeCps.addEventListener('change', () => {
  if (!el.acModeCps.checked || !currentConfig) return;
  const ms = Math.max(10, Math.round(Number(currentConfig.autoClick.intervalMs) || 10));
  const cps = Math.round((1000 / ms) * 100) / 100;
  patchConfig({ autoClick: { rateMode: 'cps', cps } });
});

el.acModeInterval.addEventListener('change', () => {
  if (!el.acModeInterval.checked || !currentConfig) return;
  const cps = Math.max(0.01, Math.min(100, Number(currentConfig.autoClick.cps) || 100));
  const intervalMs = Math.max(10, Math.round(1000 / cps));
  patchConfig({ autoClick: { rateMode: 'interval', intervalMs } });
});

el.acRateInput.addEventListener('change', () => {
  const isInterval = el.acModeInterval.checked;
  const val = Number(el.acRateInput.value);
  if (isInterval) {
    patchConfig({ autoClick: { rateMode: 'interval', intervalMs: val } });
  } else {
    patchConfig({ autoClick: { rateMode: 'cps', cps: val } });
  }
});

el.acClickSingle.addEventListener('change', () => {
  if (el.acClickSingle.checked) patchConfig({ autoClick: { clickType: 'single' } });
});

el.acClickDouble.addEventListener('change', () => {
  if (el.acClickDouble.checked) patchConfig({ autoClick: { clickType: 'double' } });
});

el.acRepeatInfinite.addEventListener('change', () => {
  if (el.acRepeatInfinite.checked) patchConfig({ autoClick: { repeatMode: 'infinite' } });
});

el.acRepeatCount.addEventListener('change', () => {
  if (el.acRepeatCount.checked) patchConfig({ autoClick: { repeatMode: 'count' } });
});

el.acRepeatInput.addEventListener('change', () => {
  patchConfig({ autoClick: { repeatCount: Number(el.acRepeatInput.value) } });
});

el.acPosCursor.addEventListener('change', () => {
  if (el.acPosCursor.checked) patchConfig({ autoClick: { positionMode: 'cursor' } });
});

el.acPosFixed.addEventListener('change', () => {
  if (el.acPosFixed.checked) patchConfig({ autoClick: { positionMode: 'fixed' } });
});

el.acFixedX.addEventListener('change', () => {
  patchConfig({ autoClick: { fixedX: Number(el.acFixedX.value) } });
});

el.acFixedY.addEventListener('change', () => {
  patchConfig({ autoClick: { fixedY: Number(el.acFixedY.value) } });
});

el.acPickPointBtn.addEventListener('click', async () => {
  if (!window.monkeLauncher) return;
  const updated = await window.monkeLauncher.pickClickPoint();
  if (updated) renderConfig(updated);
});

el.acToggleBtn.addEventListener('click', async () => {
  if (!window.monkeLauncher) return;
  await window.monkeLauncher.toggleAutoClick();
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

el.startBtn.addEventListener('click', async () => {
  if (!window.monkeLauncher) return;
  el.startError.textContent = '';
  await patchConfig({
    apiKey: el.apiKeyInput.value.trim(),
    secondaryApiKey: el.secondaryApiKeyInput.value.trim(),
    model: el.modelSelect.value,
    secondaryModel: el.secondaryModelSelect.value,
    useSearchGrounding: el.searchGroundingToggle.checked,
    overlay: {
      opacity: Number(el.opacityRange.value) / 100,
      fontSize: Number(el.fontSizeRange.value),
      maxWidth: Number(el.maxWidthRange.value),
      autoCopy: el.autoCopyToggle.checked,
      excludeFromCapture: el.excludeCaptureToggle.checked,
    },
  });
  const res = await window.monkeLauncher.startActive();
  if (res && !res.ok) {
    el.startError.textContent = res.message || 'Không thể khởi chạy chế độ ẩn danh';
  }
});

updateCornerButtons('br');
updatePreview();
if (window.monkeLauncher) {
  Promise.all([
    window.monkeLauncher.getDisplays(),
    window.monkeLauncher.getConfig(),
  ]).then(([{ primaryWorkArea }, cfg]) => {
    cachedPrimaryWorkArea = primaryWorkArea;
    renderConfig(cfg);
    if (cfg.apiKey) {
      syncModelsForKey({ keyVal: cfg.apiKey, selectEl: el.modelSelect, modelField: 'model', preferLite: false });
    }
    if (cfg.secondaryApiKey) {
      syncModelsForKey({ keyVal: cfg.secondaryApiKey, selectEl: el.secondaryModelSelect, modelField: 'secondaryModel', preferLite: true });
    }
  });
  window.monkeLauncher.onConfigUpdated(renderConfig);
  window.monkeLauncher.getVersion().then((ver) => {
    if (ver) el.versionBadge.textContent = `v${ver}`;
  });
  window.monkeLauncher.getUpdaterState().then(renderUpdaterState);
  window.monkeLauncher.onUpdaterStatus(renderUpdaterState);
  window.monkeLauncher.getAutoClickState().then(renderAutoClickState);
  window.monkeLauncher.onAutoClickState(renderAutoClickState);
}
