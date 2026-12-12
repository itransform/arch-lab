// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
//
// 生成安卓旧设备图标与启动图 PNG（原创墨绿米白柱廊图案）。
// 二进制 PNG 不进 Git 快照，构建前运行：node scripts/generate-android-assets.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const GREEN = [31, 92, 77, 255];
const CREAM = [244, 241, 233, 255];
const PAPER = [244, 241, 233, 255];

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(width, height, pixelAt) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixelAt(x / width, y / height);
      const i = rowStart + 1 + x * 4;
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 柱廊图案：坐标归一化 0..1，前景色 fg、背景色 bg。 */
function iconPixel(fg, bg) {
  return (x, y) => {
    const inTriangle = y > 0.22 && y < 0.39 && Math.abs(x - 0.5) < (y - 0.22) * 1.55;
    const inBeam = x > 0.26 && x < 0.74 && y > 0.425 && y < 0.47;
    const inColumn = y > 0.51 && y < 0.71 &&
      [0.30, 0.467, 0.635].some((cx) => x > cx && x < cx + 0.065);
    const inBase = x > 0.24 && x < 0.76 && y > 0.74 && y < 0.785;
    return inTriangle || inBeam || inColumn || inBase ? fg : bg;
  };
}

const densities = [
  ['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192],
];
for (const [density, size] of densities) {
  const dir = join(root, 'android/app/src/main/res', `mipmap-${density}`);
  mkdirSync(dir, { recursive: true });
  const icon = encodePng(size, size, iconPixel(CREAM, GREEN));
  writeFileSync(join(dir, 'ic_launcher.png'), icon);
  writeFileSync(join(dir, 'ic_launcher_round.png'), icon);
  const fgSize = Math.round(size * 2.25);
  writeFileSync(
    join(dir, 'ic_launcher_foreground.png'),
    encodePng(fgSize, fgSize, iconPixel(CREAM, [0, 0, 0, 0])),
  );
}

const splashes = [
  ['drawable', 480, 320], ['drawable-port-mdpi', 320, 480],
  ['drawable-port-hdpi', 480, 800], ['drawable-port-xhdpi', 720, 1280],
  ['drawable-port-xxhdpi', 960, 1600], ['drawable-port-xxxhdpi', 1280, 1920],
  ['drawable-land-mdpi', 480, 320], ['drawable-land-hdpi', 800, 480],
  ['drawable-land-xhdpi', 1280, 720], ['drawable-land-xxhdpi', 1600, 960],
  ['drawable-land-xxxhdpi', 1920, 1280],
];
for (const [dirName, w, h] of splashes) {
  const dir = join(root, 'android/app/src/main/res', dirName);
  mkdirSync(dir, { recursive: true });
  const side = Math.min(w, h) * 0.42;
  const pixel = (x, y) => {
    const px = (x * w - (w - side) / 2) / side;
    const py = (y * h - (h - side) / 2) / side;
    if (px < 0 || px > 1 || py < 0 || py > 1) return PAPER;
    return iconPixel(CREAM, GREEN)(px, py);
  };
  writeFileSync(join(dir, 'splash.png'), encodePng(w, h, pixel));
}
console.log('安卓图标与启动图已生成。');
