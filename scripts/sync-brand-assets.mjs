import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const file = (path) => new URL(`../public/${path}`, import.meta.url);
const symbol = await readFile(file('brand/fold-symbol.svg'));
const wordmark = await readFile(file('brand/fold-wordmark-dark.svg'), 'utf8');
const darkInk = 'fill="#252734"';
if (wordmark.split(darkInk).length !== 2) throw new Error('Expected exactly one wordmark ink fill');
await writeFile(file('brand/fold-wordmark-light.svg'), wordmark.replace(darkInk, 'fill="#F5F3EF"'));

for (const path of ['fusion/brand.svg', 'favicon.svg', 'icons/app-icon.svg']) {
  await writeFile(file(path), symbol);
}

const raster = (size) => sharp(symbol, { density: 288 }).resize(size, size).png().toBuffer();
for (const [name, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180]]) {
  await writeFile(file(`icons/${name}`), await raster(size));
}
const maskable = await sharp({ create: { width: 512, height: 512, channels: 4, background: '#EEF0F2' } })
  .composite([{ input: await raster(360), left: 76, top: 76 }]).png().toBuffer();
await writeFile(file('icons/icon-maskable-512.png'), maskable);

// Store individual PNG frames at the shell's native icon sizes.
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = await Promise.all(sizes.map(raster));
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
images.forEach((png, i) => {
  const start = 6 + i * 16;
  header[start] = header[start + 1] = sizes[i] % 256;
  header.writeUInt16LE(1, start + 4);
  header.writeUInt16LE(32, start + 6);
  header.writeUInt32LE(png.length, start + 8);
  header.writeUInt32LE(offset, start + 12);
  offset += png.length;
});
await writeFile(file('icons/app.ico'), Buffer.concat([header, ...images]));
