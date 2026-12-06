// Generates PWA PNG icons without external dependencies.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function render(size, { rounded, scale }) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const r = size * 0.22;
  // checkmark in unit coords, scaled around center for maskable safe zone
  const pt = (x, y) => [size * (0.5 + (x - 0.5) * scale), size * (0.5 + (y - 0.5) * scale)];
  const [x1, y1] = pt(0.27, 0.52), [x2, y2] = pt(0.44, 0.69), [x3, y3] = pt(0.74, 0.34);
  const half = size * 0.055 * scale;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const i = y * (size * 4 + 1) + 1 + x * 4;
      let a = 255;
      if (rounded) {
        const cx = Math.min(Math.max(x, r), size - r), cy = Math.min(Math.max(y, r), size - r);
        const d = Math.hypot(x - cx, y - cy);
        a = d <= r - 0.5 ? 255 : d >= r + 0.5 ? 0 : Math.round((r + 0.5 - d) * 255);
      }
      const t = (x + y) / (2 * size);
      let R = Math.round(79 + (99 - 79) * t), G = Math.round(70 + (102 - 70) * t), B = Math.round(229 + (241 - 229) * t);
      const d = Math.min(distToSegment(x, y, x1, y1, x2, y2), distToSegment(x, y, x2, y2, x3, y3));
      const k = d <= half - 0.5 ? 1 : d >= half + 0.5 ? 0 : half + 0.5 - d;
      R = Math.round(R + (255 - R) * k); G = Math.round(G + (255 - G) * k); B = Math.round(B + (255 - B) * k);
      raw[i] = R; raw[i + 1] = G; raw[i + 2] = B; raw[i + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

writeFileSync('public/pwa-192.png', render(192, { rounded: true, scale: 1 }));
writeFileSync('public/pwa-512.png', render(512, { rounded: true, scale: 1 }));
writeFileSync('public/pwa-maskable-512.png', render(512, { rounded: false, scale: 0.8 }));
writeFileSync('public/apple-touch-icon.png', render(180, { rounded: false, scale: 0.9 }));
console.log('icons written');
