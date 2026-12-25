const zlib = require('zlib');

// Minimal CRC32 + PNG builder so the monkey tray icon works without external binary assets.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createMonkeyPngBuffer(size = 24) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const s = size / 24;

  function setPixel(x, y, r, g, b, a = 255) {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const rowStart = y * (size * 4 + 1) + 1;
    const idx = rowStart + x * 4;
    raw[idx] = r;
    raw[idx + 1] = g;
    raw[idx + 2] = b;
    raw[idx + 3] = a;
  }

  function fillCircle(ox, oy, radius, r, g, b) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - ox;
        const dy = y - oy;
        if (dx * dx + dy * dy <= radius * radius) {
          setPixel(x, y, r, g, b, 255);
        }
      }
    }
  }

  // Ears (#E89A3C), warm espresso head (#231F1B), muzzle (#E89A3C), eyes (#F4F1EA), nose (#161412)
  fillCircle(cx - 7.5 * s, cy - 0.5 * s, 3.2 * s, 232, 154, 60);
  fillCircle(cx + 7.5 * s, cy - 0.5 * s, 3.2 * s, 232, 154, 60);
  fillCircle(cx, cy, 8.2 * s, 35, 31, 27);
  fillCircle(cx, cy + 2.4 * s, 5.2 * s, 232, 154, 60);
  fillCircle(cx - 2.6 * s, cy - 1.5 * s, 1.4 * s, 244, 241, 234);
  fillCircle(cx + 2.6 * s, cy - 1.5 * s, 1.4 * s, 244, 241, 234);
  fillCircle(cx, cy + 1.5 * s, 1.1 * s, 22, 20, 18);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

class TrayManager {
  constructor({ Tray, Menu, nativeImage, app }) {
    this.Tray = Tray;
    this.Menu = Menu;
    this.nativeImage = nativeImage;
    this.app = app;
    this.tray = null;
    this.handlers = null;
  }

  ensureCreated(handlers) {
    this.handlers = handlers;
    if (this.tray) return;
    const icon = this.nativeImage.createFromBuffer(createMonkeyPngBuffer(24));
    this.tray = new this.Tray(icon);
    this.tray.setToolTip('MonkeSolveQuiz');
    this.tray.on('double-click', () => this.handlers?.onOpenSetup?.());
  }

  refresh({ mode, overlayVisible, overlayUnlocked, autoClickEnabled = true }) {
    if (!this.tray) return;
    const isActive = mode === 'active';
    const menu = this.Menu.buildFromTemplate([
      {
        label: 'Mở cài đặt (Setup)',
        click: () => this.handlers?.onOpenSetup?.(),
      },
      { type: 'separator' },
      {
        label: 'Giải câu hỏi ngay',
        enabled: isActive,
        click: () => this.handlers?.onSolve?.(),
      },
      {
        label: 'Giữ chuột trái AutoClick (0.5s)',
        type: 'checkbox',
        checked: Boolean(autoClickEnabled),
        click: () => this.handlers?.onToggleAutoClick?.(),
      },
      {
        label: overlayVisible ? 'Ẩn ô đáp án' : 'Hiện ô đáp án',
        enabled: isActive,
        click: () => this.handlers?.onToggleVisibility?.(),
      },
      {
        label: overlayUnlocked ? 'Khóa vị trí (Click-through)' : 'Mở khóa kéo vị trí',
        enabled: isActive,
        click: () => this.handlers?.onToggleUnlock?.(),
      },
      { type: 'separator' },
      {
        label: 'Thoát MonkeSolveQuiz',
        click: () => this.app.quit(),
      },
    ]);
    this.tray.setContextMenu(menu);
  }

  destroy() {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}

module.exports = {
  createMonkeyPngBuffer,
  TrayManager,
};

