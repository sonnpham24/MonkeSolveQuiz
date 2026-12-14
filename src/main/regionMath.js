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
  const numX = Number(x);
  const numY = Number(y);
  if (!workArea || workArea.width <= 0 || workArea.height <= 0) {
    return {
      x: Math.round(Number.isFinite(numX) ? numX : 0),
      y: Math.round(Number.isFinite(numY) ? numY : 0),
    };
  }
  const w = Math.max(1, overlaySize?.width || 240);
  const h = Math.max(1, overlaySize?.height || 64);
  const minX = workArea.x;
  const minY = workArea.y;
  const maxX = Math.max(minX, workArea.x + workArea.width - w);
  const maxY = Math.max(minY, workArea.y + workArea.height - h);

  const rawX = Number.isFinite(numX) ? numX : minX;
  const rawY = Number.isFinite(numY) ? numY : minY;

  return {
    x: Math.round(Math.min(maxX, Math.max(minX, rawX))),
    y: Math.round(Math.min(maxY, Math.max(minY, rawY))),
  };
}

function computeCornerPosition(corner = 'br', overlaySize = { width: 320, height: 72 }, workArea = null, pad = 24) {
  if (!workArea || workArea.width <= 0 || workArea.height <= 0) {
    return { x: 32, y: 32 };
  }
  const w = Math.max(1, overlaySize?.width || 320);
  const h = Math.max(1, overlaySize?.height || 72);
  const c = ['tl', 'tr', 'bl', 'br'].includes(corner) ? corner : 'br';

  const rawX = c.includes('r') ? workArea.x + workArea.width - w - pad : workArea.x + pad;
  const rawY = c.includes('b') ? workArea.y + workArea.height - h - pad : workArea.y + pad;
  return clampOverlayPosition(rawX, rawY, { width: w, height: h }, workArea);
}

function resolveOverlayPosition(overlayConfig, workArea, dragBounds = workArea, height = null) {
  const hasCustomCoords = overlayConfig?.x !== null && overlayConfig?.x !== undefined && overlayConfig?.y !== null && overlayConfig?.y !== undefined;
  const size = {
    width: overlayConfig?.maxWidth || 320,
    height: height || (hasCustomCoords ? 48 : 72),
  };
  if (hasCustomCoords) {
    return clampOverlayPosition(overlayConfig.x, overlayConfig.y, size, dragBounds || workArea);
  }
  return computeCornerPosition(overlayConfig?.corner || 'br', size, workArea);
}

module.exports = {
  normalizeDragRect,
  isValidRegion,
  computeCropRect,
  clampOverlayPosition,
  computeCornerPosition,
  resolveOverlayPosition,
};

