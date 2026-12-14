const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeDragRect,
  isValidRegion,
  computeCropRect,
  clampOverlayPosition,
  computeCornerPosition,
  resolveOverlayPosition,
} = require('../src/main/regionMath');
const { WindowManager } = require('../src/main/windowManager');

test('normalizeDragRect handles drags in all directions', () => {
  assert.deepEqual(normalizeDragRect(10, 20, 110, 120), { x: 10, y: 20, width: 100, height: 100 });
  assert.deepEqual(normalizeDragRect(110, 120, 10, 20), { x: 10, y: 20, width: 100, height: 100 });
  assert.deepEqual(normalizeDragRect(110, 20, 10, 120), { x: 10, y: 20, width: 100, height: 100 });
});

test('isValidRegion enforces minimum dimensions', () => {
  assert.equal(isValidRegion({ x: 0, y: 0, width: 24, height: 24 }), true);
  assert.equal(isValidRegion({ x: 0, y: 0, width: 23, height: 100 }), false);
  assert.equal(isValidRegion(null), false);
});

test('computeCropRect returns null in fullscreen mode', () => {
  const crop = computeCropRect({
    captureMode: 'fullscreen',
    captureRegion: { x: 100, y: 100, width: 300, height: 200 },
    displayBounds: { x: 0, y: 0, width: 1920, height: 1080 },
    imageSize: { width: 1920, height: 1080 },
  });
  assert.equal(crop, null);
});

test('computeCropRect scales coordinates accurately under 150% DPI and multi-monitor offset', () => {
  const crop = computeCropRect({
    captureMode: 'region',
    captureRegion: { x: 2020, y: 100, width: 400, height: 200 },
    displayBounds: { x: 1920, y: 0, width: 1280, height: 720 },
    imageSize: { width: 1920, height: 1080 }, // 1.5x scaling
  });
  assert.deepEqual(crop, { x: 150, y: 150, width: 600, height: 300 });
});

test('computeCropRect clamps regions extending past display bounds', () => {
  const crop = computeCropRect({
    captureMode: 'region',
    captureRegion: { x: 1800, y: 980, width: 400, height: 400 },
    displayBounds: { x: 0, y: 0, width: 1920, height: 1080 },
    imageSize: { width: 1920, height: 1080 },
  });
  assert.deepEqual(crop, { x: 1800, y: 980, width: 120, height: 100 });
});

test('clampOverlayPosition keeps overlay inside monitor workArea', () => {
  const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(clampOverlayPosition(-50, -20, { width: 300, height: 80 }, workArea), { x: 0, y: 0 });
  assert.deepEqual(clampOverlayPosition(1850, 1020, { width: 300, height: 80 }, workArea), { x: 1620, y: 960 });
  assert.deepEqual(clampOverlayPosition(0, 0, { width: 300, height: 80 }, { x: -1920, y: 0, width: 1920, height: 1040 }), { x: -300, y: 0 });
});

test('resolveOverlayPosition defaults to bottom-right when x/y are null', () => {
  const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(
    resolveOverlayPosition({ corner: 'br', x: null, y: null, maxWidth: 320 }, workArea),
    { x: 1576, y: 944 }
  );
  assert.deepEqual(
    computeCornerPosition('tl', { width: 320, height: 72 }, workArea),
    { x: 24, y: 24 }
  );
  assert.deepEqual(
    resolveOverlayPosition({ corner: 'custom', x: 500, y: 300, maxWidth: 320 }, workArea),
    { x: 500, y: 300 }
  );
  // Custom coords dragged below taskbar workArea stay clamped against full dragBounds
  const fullBounds = { x: 0, y: 0, width: 1920, height: 1080 };
  assert.deepEqual(
    resolveOverlayPosition({ corner: 'custom', x: 1600, y: 1032, maxWidth: 320 }, workArea, fullBounds, 48),
    { x: 1600, y: 1032 }
  );
});

test('WindowManager moveOverlayTo and getClampedOverlayPos allow dragging down to display bottom edge', () => {
  const display = {
    id: 1,
    bounds: { x: 0, y: 0, width: 1280, height: 800 },
    workArea: { x: 0, y: 0, width: 1280, height: 752 },
  };
  let winSize = [320, 74];
  let winPos = [100, 100];
  const fakeWin = {
    isDestroyed: () => false,
    getSize: () => winSize,
    setPosition: (x, y) => { winPos = [x, y]; },
  };
  const wm = new WindowManager({
    BrowserWindow: function MockBW() {},
    screen: {
      getPrimaryDisplay: () => display,
      getDisplayNearestPoint: () => display,
    },
  });
  wm.overlayWindow = fakeWin;

  const moved = wm.moveOverlayTo(500, 900);
  assert.deepEqual(moved, { x: 500, y: 726 });
  assert.deepEqual(winPos, [500, 726]);

  winSize = [320, 44];
  const restored = wm.getClampedOverlayPos({ corner: 'custom', x: 500, y: 756, maxWidth: 320 });
  assert.deepEqual(restored, { x: 500, y: 756 });
});

