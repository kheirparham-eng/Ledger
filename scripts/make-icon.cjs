// Generates assets/ledger.ico — a teal badge with the Persian letter "ل" (Ledger).
//
// Windows and electron-builder need at least one 256x256 frame (CI failed with
// "Icon must be at least 256x256 pixels, provided: 64x64"), and Explorer/taskbar
// benefit from the smaller sizes too. Everything is drawn from scratch in code,
// so no image tools or binaries are required: the design is evaluated in a
// 64-unit coordinate space at 4x supersampling and box-downsampled, which gives
// clean anti-aliased edges at every size.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SIZES = [16, 32, 48, 64, 128, 256];
const SS = 4; // supersampling factor
const DESIGN = 64; // the artwork is laid out on a 64x64 grid

/** Renders one frame as RGBA bytes. */
function render(size) {
  const big = size * SS;
  const bigBuf = Buffer.alloc(big * big * 4);
  for (let y = 0; y < big; y++) {
    const v = ((y + 0.5) * DESIGN) / big;
    for (let x = 0; x < big; x++) {
      const u = ((x + 0.5) * DESIGN) / big;
      // badge: a plain square inset by 6 units on every side
      if (!(u >= 6 && u < 58 && v >= 6 && v < 58)) continue;
      const onL = (u >= 22 && u < 31 && v >= 17 && v < 49) // stem
        || (u >= 22 && u < 45 && v >= 41 && v < 49); // foot
      const i = (y * big + x) * 4;
      bigBuf[i] = onL ? 255 : Math.round(16 + (u / DESIGN) * 8);
      bigBuf[i + 1] = onL ? 255 : Math.round(158 - (v / DESIGN) * 18);
      bigBuf[i + 2] = onL ? 255 : Math.round(138 - (v / DESIGN) * 14);
      bigBuf[i + 3] = 255;
    }
  }
  // box-filter downsample to the target size
  const out = Buffer.alloc(size * size * 4);
  const n = SS * SS;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * big + (x * SS + sx)) * 4;
          r += bigBuf[i]; g += bigBuf[i + 1]; b += bigBuf[i + 2]; a += bigBuf[i + 3];
        }
      }
      const o = (y * size + x) * 4;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
      out[o + 3] = Math.round(a / n);
    }
  }
  return out;
}

function crc32(buf) {
  let crc = ~0;
  for (const byte of buf) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (~crc) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(rgba, size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const frames = SIZES.map((size) => ({ size, png: encodePng(render(size), size) }));

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(frames.length, 4);

let offset = 6 + 16 * frames.length;
const entries = [];
for (const frame of frames) {
  const entry = Buffer.alloc(16);
  entry[0] = frame.size >= 256 ? 0 : frame.size; // 0 means 256
  entry[1] = frame.size >= 256 ? 0 : frame.size;
  entry[2] = 0; // palette colours
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4); // colour planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(frame.png.length, 8);
  entry.writeUInt32LE(offset, 12);
  entries.push(entry);
  offset += frame.png.length;
}

const ico = Buffer.concat([header, ...entries, ...frames.map((f) => f.png)]);
const target = path.join(__dirname, '..', 'assets', 'ledger.ico');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, ico);
console.log(`Created ${target} (${ico.length} bytes) with frames: ${SIZES.join(', ')}`);
