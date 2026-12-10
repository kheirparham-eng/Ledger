// Generates assets/ledger.ico (64x64 PNG-compressed ICO) without external tools.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const size = 64;
const raw = Buffer.alloc((size * 4 + 1) * size);
for (let y = 0; y < size; y++) {
  const rowStart = y * (size * 4 + 1);
  raw[rowStart] = 0;
  for (let x = 0; x < size; x++) {
    const i = rowStart + 1 + x * 4;
    const dx = Math.min(x, size - 1 - x), dy = Math.min(y, size - 1 - y);
    const rounded = dx + dy >= 10 || (dx >= 6 && dy >= 6);
    const inside = x >= 6 && x < size - 6 && y >= 6 && y < size - 6;
    const onL = (x >= 22 && x <= 30 && y >= 17 && y <= 48) || (x >= 22 && x <= 44 && y >= 41 && y <= 48);
    if (!inside || !rounded) { raw[i] = 0; raw[i + 1] = 0; raw[i + 2] = 0; raw[i + 3] = 0; continue; }
    const r = onL ? 255 : Math.round(16 + (x / size) * 8);
    const g = onL ? 255 : Math.round(158 - (y / size) * 18);
    const b = onL ? 255 : Math.round(138 - (y / size) * 14);
    raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = 255;
  }
}

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (~c) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4);
const entry = Buffer.alloc(16);
entry[0] = size; entry[1] = size; entry[2] = 0; entry[3] = 0;
entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6);
entry.writeUInt32LE(png.length, 8); entry.writeUInt32LE(22, 12);
const ico = Buffer.concat([header, entry, png]);
const target = path.join(__dirname, '..', 'assets', 'ledger.ico');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, ico);
console.log(`Created ${target} (${ico.length} bytes)`);
