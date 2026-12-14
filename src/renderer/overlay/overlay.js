const card = document.getElementById('overlayCard');
const dragBar = document.getElementById('dragBar');
const lockBtn = document.getElementById('lockBtn');
const answerText = document.getElementById('answerText');

let dragging = false;
let dragOffset = { x: 0, y: 0 };

function syncWindowHeight() {
  if (!window.monkeOverlay) return;
  const h = Math.ceil(card.getBoundingClientRect().height) + 4;
  window.monkeOverlay.resizeHeight(h);
}

function applyConfig(cfg) {
  if (!cfg) return;
  document.documentElement.style.setProperty('--overlay-opacity', String(cfg.opacity ?? 0.3));
  document.documentElement.style.setProperty('--overlay-font-size', `${cfg.fontSize ?? 14}px`);
  requestAnimationFrame(syncWindowHeight);
}

function applyState(state) {
  if (!state) return;
  card.dataset.status = state.status || 'idle';
  card.dataset.unlocked = state.unlocked ? 'true' : 'false';
  dragBar.hidden = !state.unlocked;
  answerText.textContent = state.text || '';
  requestAnimationFrame(syncWindowHeight);
}

dragBar.addEventListener('mousedown', (ev) => {
  if (ev.target === lockBtn) return;
  dragging = true;
  dragOffset = { x: ev.screenX - window.screenX, y: ev.screenY - window.screenY };
});

window.addEventListener('mousemove', (ev) => {
  if (!dragging || !window.monkeOverlay) return;
  window.monkeOverlay.moveTo(ev.screenX - dragOffset.x, ev.screenY - dragOffset.y);
});

window.addEventListener('mouseup', () => {
  if (!dragging) return;
  dragging = false;
  window.monkeOverlay?.finishMove();
});

lockBtn.addEventListener('click', () => {
  window.monkeOverlay?.lockOverlay();
});

if (window.monkeOverlay) {
  window.monkeOverlay.onConfig(applyConfig);
  window.monkeOverlay.onState(applyState);
  window.monkeOverlay.notifyReady();
}

