const path = require('path');
const { computeCropRect, isValidRegion } = require('./regionMath');
const { createPowershellWorker } = require('./psWorkerTransport');

function createCaptureWorkerTransport() {
  return createPowershellWorker(path.join(__dirname, 'win32CaptureWorker.ps1'));
}

class CaptureService {
  constructor({ desktopCapturer, screen, createTransport } = {}) {
    this.desktopCapturer = desktopCapturer;
    this.screen = screen;
    this.createTransport = createTransport === undefined
      ? (process.platform === 'win32' ? createCaptureWorkerTransport : null)
      : createTransport;

    this.transport = null;
    this.readyPromise = null;
    this.disposed = false;
    this.seq = 0;
    this.pending = new Map();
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

  computePhysicalRect(config, targetDisplay) {
    const bounds = targetDisplay.bounds;
    let dipRect = bounds;

    if (config.captureMode === 'region' && isValidRegion(config.captureRegion)) {
      const x1 = Math.max(bounds.x, Math.round(config.captureRegion.x));
      const y1 = Math.max(bounds.y, Math.round(config.captureRegion.y));
      const x2 = Math.min(bounds.x + bounds.width, Math.round(config.captureRegion.x + config.captureRegion.width));
      const y2 = Math.min(bounds.y + bounds.height, Math.round(config.captureRegion.y + config.captureRegion.height));
      if (x2 - x1 >= 12 && y2 - y1 >= 12) {
        dipRect = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
      }
    }

    if (typeof this.screen.dipToScreenRect === 'function') {
      return this.screen.dipToScreenRect(null, dipRect);
    }

    const scale = targetDisplay.scaleFactor || 1;
    return {
      x: Math.round(dipRect.x * scale),
      y: Math.round(dipRect.y * scale),
      width: Math.max(1, Math.round(dipRect.width * scale)),
      height: Math.max(1, Math.round(dipRect.height * scale)),
    };
  }

  ensureWorker() {
    if (!this.createTransport || this.disposed) {
      return Promise.reject(new Error('Capture worker unavailable'));
    }
    if (this.transport && this.readyPromise) {
      return this.readyPromise;
    }

    const transport = this.createTransport();
    this.transport = transport;

    this.readyPromise = new Promise((resolve, reject) => {
      let settled = false;

      const rejectAllPending = (err) => {
        for (const entry of this.pending.values()) {
          entry.reject(err);
        }
        this.pending.clear();
      };

      transport.onLine((line) => {
        if (line === 'READY') {
          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }
        if (line.startsWith('IMG ')) {
          const rest = line.slice(4);
          const spaceIdx = rest.indexOf(' ');
          if (spaceIdx === -1) return;
          const id = rest.slice(0, spaceIdx);
          const b64 = rest.slice(spaceIdx + 1);
          const req = this.pending.get(id);
          if (req) {
            this.pending.delete(id);
            req.resolve(Buffer.from(b64, 'base64'));
          }
          return;
        }
        if (line.startsWith('ERR ')) {
          const rest = line.slice(4);
          const spaceIdx = rest.indexOf(' ');
          const id = spaceIdx === -1 ? rest : rest.slice(0, spaceIdx);
          const msg = spaceIdx === -1 ? 'Capture error' : rest.slice(spaceIdx + 1);
          const req = this.pending.get(id);
          if (req) {
            this.pending.delete(id);
            req.reject(new Error(msg || 'Capture error'));
          }
        }
      });

      transport.onError((msg) => {
        const err = new Error(msg || 'Capture worker error');
        if (!settled) {
          settled = true;
          if (this.transport === transport) {
            this.transport = null;
            this.readyPromise = null;
          }
          reject(err);
        } else {
          rejectAllPending(err);
        }
      });

      transport.onExit(() => {
        if (this.transport === transport) {
          this.transport = null;
          this.readyPromise = null;
        }
        const err = new Error('Capture worker exited');
        if (!settled) {
          settled = true;
          reject(err);
        }
        rejectAllPending(err);
      });
    });

    return this.readyPromise;
  }

  prewarm() {
    if (!this.createTransport || this.disposed) {
      return Promise.resolve(false);
    }
    return this.ensureWorker().then(() => true, () => false);
  }

  async captureViaWorker(physRect, maxEdge = 1600) {
    await this.ensureWorker();
    if (this.disposed || !this.transport) {
      throw new Error('Capture worker disposed');
    }
    const id = String(++this.seq);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.transport.send(
        `CAP ${id} ${Math.round(physRect.x)} ${Math.round(physRect.y)} ${Math.max(1, Math.round(physRect.width))} ${Math.max(1, Math.round(physRect.height))} ${maxEdge}`
      );
    });
  }

  async captureViaDesktopCapturer(config, targetDisplay) {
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

  async capture(config) {
    const targetDisplay = this.resolveTargetDisplay(config);
    if (this.createTransport && !this.disposed) {
      try {
        const physRect = this.computePhysicalRect(config, targetDisplay);
        return await this.captureViaWorker(physRect);
      } catch {
        // Fall back to desktopCapturer when Win32 worker fails or restarts.
      }
    }
    return this.captureViaDesktopCapturer(config, targetDisplay);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const err = new Error('Capture service disposed');
    for (const entry of this.pending.values()) {
      entry.reject(err);
    }
    this.pending.clear();
    if (this.transport) {
      this.transport.dispose();
      this.transport = null;
      this.readyPromise = null;
    }
  }
}

module.exports = {
  CaptureService,
  createCaptureWorkerTransport,
};

