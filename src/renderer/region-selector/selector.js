const backdrop = document.getElementById('backdrop');
const box = document.getElementById('selectionBox');
const badge = document.getElementById('sizeBadge');
const pointMarker = document.getElementById('pointMarker');
const coordBadge = document.getElementById('coordBadge');
const hintPill = document.getElementById('hintPill');

let displayInfo = { mode: 'region', displayId: null, bounds: { x: 0, y: 0 } };
let start = null;

function updateBox(x1, y1, x2, y2) {
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const width = Math.abs(x2 - x1);
  const height = Math.abs(y2 - y1);

  box.hidden = false;
  box.style.left = `${left}px`;
  box.style.top = `${top}px`;
  box.style.width = `${width}px`;
  box.style.height = `${height}px`;
  badge.textContent = `${Math.round(width)}×${Math.round(height)}`;
  return { left, top, width, height };
}

backdrop.addEventListener('mousedown', (ev) => {
  if (displayInfo.mode === 'point') {
    if (ev.button === 0) {
      window.monkeSelector?.complete({
        x: Math.round(displayInfo.bounds.x + ev.clientX),
        y: Math.round(displayInfo.bounds.y + ev.clientY),
      });
    } else {
      window.monkeSelector?.complete(null);
    }
    return;
  }

  start = { x: ev.clientX, y: ev.clientY };
  updateBox(start.x, start.y, start.x, start.y);
});

backdrop.addEventListener('mousemove', (ev) => {
  if (displayInfo.mode === 'point') {
    pointMarker.hidden = false;
    pointMarker.style.left = `${ev.clientX}px`;
    pointMarker.style.top = `${ev.clientY}px`;
    coordBadge.textContent = `${Math.round(displayInfo.bounds.x + ev.clientX)}, ${Math.round(displayInfo.bounds.y + ev.clientY)}`;
    return;
  }
  if (!start) return;
  updateBox(start.x, start.y, ev.clientX, ev.clientY);
});

backdrop.addEventListener('mouseup', (ev) => {
  if (displayInfo.mode === 'point' || !start) return;
  const rect = updateBox(start.x, start.y, ev.clientX, ev.clientY);
  start = null;

  if (rect.width < 24 || rect.height < 24) {
    box.hidden = true;
    return;
  }

  window.monkeSelector?.complete({
    displayId: displayInfo.displayId,
    x: Math.round(displayInfo.bounds.x + rect.left),
    y: Math.round(displayInfo.bounds.y + rect.top),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  });
});

backdrop.addEventListener('contextmenu', (ev) => {
  ev.preventDefault();
  if (displayInfo.mode === 'point') {
    window.monkeSelector?.complete(null);
  }
});

window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    window.monkeSelector?.complete(null);
  }
});

if (window.monkeSelector) {
  window.monkeSelector.onInit((info) => {
    if (!info) return;
    displayInfo = {
      mode: info.mode || 'region',
      displayId: info.displayId ?? null,
      bounds: info.bounds || { x: 0, y: 0 },
    };
    if (displayInfo.mode === 'point') {
      box.hidden = true;
      hintPill.textContent = 'Click chuột trái để chọn tọa độ AutoClick. Chuột phải hoặc Esc để hủy.';
    }
  });
}
