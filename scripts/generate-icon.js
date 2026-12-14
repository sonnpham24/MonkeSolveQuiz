const fs = require('fs');
const path = require('path');
const { createMonkeyPngBuffer } = require('../src/main/trayManager');

function createIcoBuffer(sizes = [16, 32, 48, 256]) {
  const images = sizes.map((size) => ({
    size,
    buf: createMonkeyPngBuffer(size),
  }));

  const headerSize = 6;
  const entrySize = 16;
  let offset = headerSize + entrySize * images.length;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(images.length, 4);

  const entries = [];
  for (const img of images) {
    const entry = Buffer.alloc(entrySize);
    const dim = img.size >= 256 ? 0 : img.size;
    entry.writeUInt8(dim, 0); // Width
    entry.writeUInt8(dim, 1); // Height
    entry.writeUInt8(0, 2); // Color palette
    entry.writeUInt8(0, 3); // Reserved
    entry.writeUInt16LE(1, 4); // Color planes
    entry.writeUInt16LE(32, 6); // Bits per pixel
    entry.writeUInt32LE(img.buf.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += img.buf.length;
    entries.push(entry);
  }

  return Buffer.concat([header, ...entries, ...images.map((i) => i.buf)]);
}

function writeBuildIcons(outDir = path.join(__dirname, '..', 'build')) {
  fs.mkdirSync(outDir, { recursive: true });
  const icoPath = path.join(outDir, 'icon.ico');
  const pngPath = path.join(outDir, 'icon.png');
  fs.writeFileSync(icoPath, createIcoBuffer([16, 32, 48, 256]));
  fs.writeFileSync(pngPath, createMonkeyPngBuffer(256));
  return { icoPath, pngPath };
}

if (require.main === module) {
  const res = writeBuildIcons();
  console.log('Generated build icons:', res.icoPath, res.pngPath);
}

module.exports = {
  createIcoBuffer,
  writeBuildIcons,
};

