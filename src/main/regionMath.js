function normalizeDragRect(startX, startY, endX, endY) {
  const x1 = Number(startX);
  const y1 = Number(startY);
  const x2 = Number(endX);
  const y2 = Number(endY);
  if (![x1, y1, x2, y2].every(Number.isFinite)) {
    return null;
  }
  return {
    x: Math.round(Math.min(x1, x2)),
    y: Math.round(Math.min(y1, y2)),
    width: Math.round(Math.abs(x2 - x1)),
    height: Math.round(Math.abs(y2 - y1)),
  };
}

function isValidRegion(rect, minSize = 24) {
  return Boolean(
    rect
    && Number.isFinite(rect.x)
    && Number.isFinite(rect.y)
    && Number.isFinite(rect.width)
    && Number.isFinite(rect.height)
    && rect.width >= minSize
    && rect.height >= minSize
  );
}

function computeCropRect({ captureMode, captureRegion, displayBounds, imageSize }) {
  if (captureMode !== 'region' || !isValidRegion(captureRegion)) {
    return null;
  }
  if (
    !displayBounds
    || !imageSize
    || displayBounds.width <= 0
    || displayBounds.height <= 0
    || imageSize.width <= 0
    || imageSize.height <= 0
  ) {
    return null;
  }

  const scaleX = imageSize.width / displayBounds.width;
  const scaleY = imageSize.height / displayBounds.height;

  const relX = (captureRegion.x - displayBounds.x) * scaleX;
  const relY = (captureRegion.y - displayBounds.y) * scaleY;
  const rawW = captureRegion.width * scaleX;
  const rawH = captureRegion.height * scaleY;

  const left = Math.max(0, Math.min(imageSize.width - 1, Math.round(relX)));
  const top = Math.max(0, Math.min(imageSize.height - 1, Math.round(relY)));
  const right = Math.max(left + 1, Math.min(imageSize.width, Math.round(relX + rawW)));
  const bottom = Math.max(top + 1, Math.min(imageSize.height, Math.round(relY + rawH)));

  const width = right - left;
  const height = bottom - top;
  if (width < 12 || height < 12) {
    return null;
  }

  return { x: left, y: top, width, height };
}

function clampOverlayPosition(x, y, overlaySize, workArea) {
  if (!workArea || workArea.width <= 0 || workArea.height <= 0) {
    return { x: Math.round(x), y: Math.round(y) };
  }
  const w = Math.max(1, overlaySize?.width || 240);
  const h = Math.max(1, overlaySize?.height || 64);
  const minX = workArea.x;
  const minY = workArea.y;
  const maxX = Math.max(minX, workArea.x + workArea.width - w);
  const maxY = Math.max(minY, workArea.y + workArea.height - h);

  return {
    x: Math.round(Math.min(maxX, Math.max(minX, Number(x) || minX))),
    y: Math.round(Math.min(maxY, Math.max(minY, Number(y) || minY))),
  };
}

module.exports = {
  normalizeDragRect,
  isValidRegion,
  computeCropRect,
  clampOverlayPosition,
};

