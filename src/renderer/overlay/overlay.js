const card = document.getElementById('overlayCard');
const dragBar = document.getElementById('dragBar');
const lockBtn = document.getElementById('lockBtn');
const answerText = document.getElementById('answerText');

let dragging = false;
let activePointerId = null;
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

dragBar.addEventListener('pointerdown', (ev) => {
  if (ev.target === lockBtn) return;
  dragging = true;
  activePointerId = ev.pointerId;
  dragOffset = { x: ev.screenX - window.screenX, y: ev.screenY - window.screenY };
  dragBar.setPointerCapture?.(ev.pointerId);
});

dragBar.addEventListener('pointermove', (ev) => {
  if (!dragging || ev.pointerId !== activePointerId || !window.monkeOverlay) return;
  window.monkeOverlay.moveTo(ev.screenX - dragOffset.x, ev.screenY - dragOffset.y);
});

function stopDrag(ev) {
  if (!dragging) return;
  if (ev?.pointerId !== undefined && dragBar.hasPointerCapture?.(ev.pointerId)) {
    dragBar.releasePointerCapture(ev.pointerId);
  }
  dragging = false;
  activePointerId = null;
  window.monkeOverlay?.finishMove();
}

dragBar.addEventListener('pointerup', stopDrag);
dragBar.addEventListener('pointercancel', stopDrag);
dragBar.addEventListener('lostpointercapture', stopDrag);

lockBtn.addEventListener('click', () => {
  window.monkeOverlay?.lockOverlay();
});

if (window.monkeOverlay) {
  window.monkeOverlay.onConfig(applyConfig);
  window.monkeOverlay.onState(applyState);
  window.monkeOverlay.notifyReady();
}
