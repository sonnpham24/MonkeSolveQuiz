const { computeCropRect } = require('./regionMath');

class CaptureService {
  constructor({ desktopCapturer, screen }) {
    this.desktopCapturer = desktopCapturer;
    this.screen = screen;
  }

  resolveTargetDisplay(config) {
    const displays = this.screen.getAllDisplays();
    if (config.captureMode === 'region' && config.captureRegion) {
      const byId = displays.find((d) => String(d.id) === String(config.captureRegion.displayId));
      if (byId) return byId;
      return this.screen.getDisplayNearestPoint({
        x: config.captureRegion.x + Math.round(config.captureRegion.width / 2),
        y: config.captureRegion.y + Math.round(config.captureRegion.height / 2),
      });
    }
    const cursor = this.screen.getCursorScreenPoint();
    return this.screen.getDisplayNearestPoint(cursor) || this.screen.getPrimaryDisplay();
  }

  async capture(config) {
    const targetDisplay = this.resolveTargetDisplay(config);
    const scale = targetDisplay.scaleFactor || 1;
    const reqWidth = Math.max(1, Math.round(targetDisplay.bounds.width * scale));
    const reqHeight = Math.max(1, Math.round(targetDisplay.bounds.height * scale));

    const sources = await this.desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: reqWidth, height: reqHeight },
      fetchWindowIcons: false,
    });

    if (!sources || sources.length === 0) {
      throw new Error('Không truy cập được màn hình để chụp');
    }

    const matchedSource =
      sources.find((s) => String(s.display_id) === String(targetDisplay.id)) || sources[0];

    let image = matchedSource.thumbnail;
    const imageSize = image.getSize();
    if (imageSize.width <= 0 || imageSize.height <= 0) {
      throw new Error('Ảnh chụp màn hình không hợp lệ');
    }

    const cropRect = computeCropRect({
      captureMode: config.captureMode,
      captureRegion: config.captureRegion,
      displayBounds: targetDisplay.bounds,
      imageSize,
    });

    if (cropRect) {
      image = image.crop(cropRect);
    }

    // Keep text sharp while capping extreme 4K full-screen payloads for fast upload.
    const croppedSize = image.getSize();
    const maxEdge = 1600;
    if (croppedSize.width > maxEdge || croppedSize.height > maxEdge) {
      if (croppedSize.width >= croppedSize.height) {
        image = image.resize({ width: maxEdge });
      } else {
        image = image.resize({ height: maxEdge });
      }
    }

    return image.toJPEG(82);
  }
}

module.exports = {
  CaptureService,
};

