const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const SVG_PATH = path.join(__dirname, '..', 'frontend', 'assets', 'icons', 'icon.svg');
const OUT_DIR = path.join(__dirname, '..', 'frontend', 'assets', 'icons');
const FAVICON_PATH = path.join(__dirname, '..', 'frontend', 'assets', 'favicons', 'favicon.ico');

// Build a multi-resolution ICO file wrapping PNG buffers (16x16, 32x32, 48x48)
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type: 1 = ICO
  header.writeUInt16LE(images.length, 4);

  const dirSize = 16 * images.length;
  let offset = 6 + dirSize;
  const entries = [];

  for (const img of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(img.size >= 256 ? 0 : img.size, 0);
    entry.writeUInt8(img.size >= 256 ? 0 : img.size, 1);
    entry.writeUInt8(0, 2); // Color palette
    entry.writeUInt8(0, 3); // Reserved
    entry.writeUInt16LE(1, 4); // Color planes
    entry.writeUInt16LE(32, 6); // Bits per pixel
    entry.writeUInt32LE(img.buffer.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += img.buffer.length;
    entries.push(entry);
  }

  return Buffer.concat([header, ...entries, ...images.map((i) => i.buffer)]);
}

async function generateIcons() {
  const svgBuffer = fs.readFileSync(SVG_PATH);

  const sizes = [
    { name: 'icon-192x192.png', width: 192, height: 192 },
    { name: 'icon-512x512.png', width: 512, height: 512 },
  ];

  for (const size of sizes) {
    await sharp(svgBuffer)
      .resize(size.width, size.height)
      .png()
      .toFile(path.join(OUT_DIR, size.name));
    console.log(`Created ${size.name} (${size.width}x${size.height})`);
  }

  const icoSizes = [16, 32, 48];
  const icoImages = await Promise.all(
    icoSizes.map(async (size) => ({
      size,
      buffer: await sharp(svgBuffer).resize(size, size).png().toBuffer(),
    }))
  );

  fs.mkdirSync(path.dirname(FAVICON_PATH), { recursive: true });
  fs.writeFileSync(FAVICON_PATH, buildIco(icoImages));
  console.log(`Created favicon.ico (${icoSizes.join(', ')}px)`);
  console.log('Done!');
}

generateIcons().catch((err) => {
  console.error(err);
  process.exit(1);
});
