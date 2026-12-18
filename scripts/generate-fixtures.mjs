// Synthetic test skins only. These are not copies of the mod's built-in skins.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encode } from 'fast-png';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'tests', 'fixtures');
await mkdir(output, { recursive: true });

const WIDTH = 64;
const LEGACY_HEIGHT = 32;
const CLASSIC_HEIGHT = 64;

const base = {
  head: [0, 0, 32, 16],
  torso: [16, 16, 24, 16],
  rightArm: [40, 16, 16, 16],
  rightLeg: [0, 16, 16, 16],
  leftLeg: [16, 48, 16, 16],
  leftArm: [32, 48, 16, 16],
  overlay: [32, 0, 32, 16],
};

function rgba(hex, alpha = 255) {
  const value = hex.replace('#', '');
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
    alpha,
  ];
}

function blank(height) {
  return new Uint8Array(WIDTH * height * 4);
}

function put(image, height, x, y, [r, g, b, a]) {
  const p = (y * WIDTH + x) * 4;
  image[p] = r;
  image[p + 1] = g;
  image[p + 2] = b;
  image[p + 3] = a;
}

function fill(image, height, [x, y, w, h], paint) {
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      put(image, height, x + xx, y + yy, paint(xx, yy));
    }
  }
}

function noise(colorA, colorB, period = 4) {
  const a = rgba(colorA);
  const b = rgba(colorB);
  return (x, y) => (((x >> 1) + (y >> 1)) % period < 2 ? a : b);
}

function drawClassicBase(image, height, palette, mirroredLegacy = false) {
  for (const rect of [base.head, base.torso, base.rightArm, base.rightLeg]) {
    fill(image, height, rect, () => rgba(palette.skin));
  }
  if (!mirroredLegacy) {
    fill(image, height, base.leftArm, () => rgba(palette.skin));
    fill(image, height, base.leftLeg, () => rgba(palette.skin));
  }

  // Face: hair above, two dark eyes and a small smile on the front face at (8,8).
  fill(image, height, [8, 8, 8, 8], (_x, y) =>
    y < 2 ? rgba(palette.hair) : rgba(palette.skin),
  );
  for (const x of [9, 10, 13, 14]) put(image, height, x, 11, rgba('#17202a'));
  for (const x of [10, 11, 12, 13]) put(image, height, x, 14, rgba('#7b241c'));

  // Torso stripes (front face is x20..27, y20..31, in the same 64-space).
  fill(image, height, [20, 20, 8, 12], (_x, y) =>
    y >= 3 && y <= 5 ? rgba(palette.accent) : rgba(palette.shirt),
  );
  // Right arm front x44..47, y20..31; right leg front x4..7, y20..31.
  fill(image, height, [44, 20, 4, 12], noise(palette.arm, palette.accent, 6));
  fill(image, height, [4, 20, 4, 12], (_x, y) => rgba(y >= 9 ? palette.shoe : palette.pants));
  // Give classic fixtures matching, non-mirrored pixels on the left limbs too,
  // so the preview screenshot represents a finished two-armed/legged skin.
  if (!mirroredLegacy) {
    fill(image, height, [36, 52, 4, 12], noise(palette.arm, palette.accent, 6));
    fill(image, height, [20, 52, 4, 12], (_x, y) => rgba(y >= 9 ? palette.shoe : palette.pants));
  }
}

function classicAtlas(palette, withOverlay = false) {
  const image = blank(CLASSIC_HEIGHT);
  drawClassicBase(image, CLASSIC_HEIGHT, palette);
  if (withOverlay) {
    fill(image, CLASSIC_HEIGHT, base.overlay, noise('#f7dc6f', '#b9770e', 2));
  }
  return image;
}

function legacyAtlas(palette) {
  const image = blank(LEGACY_HEIGHT);
  drawClassicBase(image, LEGACY_HEIGHT, palette, true);
  return image;
}

function encodePng(data, width, height) {
  return encode({ width, height, data, channels: 4, depth: 8 });
}

function insertChunk(png, type, data) {
  const result = new Uint8Array(png.length + 12 + data.length);
  let source = 0;
  let target = 0;
  // Signature + IHDR (25 bytes).
  result.set(png.subarray(0, 33), target);
  source = 33;
  target = 33;
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, data.length, false);
  result.set(length, target);
  target += 4;
  for (let i = 0; i < 4; i++) result[target + i] = type.charCodeAt(i);
  target += 4;
  result.set(data, target);
  target += data.length;
  const crcInput = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) crcInput[i] = type.charCodeAt(i);
  crcInput.set(data, 4);
  let crc = 0xffffffff;
  for (const byte of crcInput) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  new DataView(result.buffer).setUint32(target, crc, false);
  target += 4;
  result.set(png.subarray(source), target);
  return result;
}

const palettes = [
  { file: 'skin-a-classic.png', skin: '#f2c57c', hair: '#603813', accent: '#e67e22', shirt: '#2874a6', arm: '#2e86c1', pants: '#34495e', shoe: '#17202a' },
  { file: 'skin-b-legacy.png', skin: '#aed6f1', hair: '#1b2631', accent: '#f4d03f', shirt: '#196f3d', arm: '#58d68d', pants: '#6e2c00', shoe: '#2e4053' },
  { file: 'skin-c-classic.png', skin: '#f9e79f', hair: '#7b241c', accent: '#ec7063', shirt: '#7d3c98', arm: '#af7ac5', pants: '#1f618d', shoe: '#1b2631' },
];

const files = {};
for (const [index, palette] of palettes.entries()) {
  const data = index === 1 ? legacyAtlas(palette) : classicAtlas(palette, true);
  const png = encodePng(data, WIDTH, index === 1 ? LEGACY_HEIGHT : CLASSIC_HEIGHT);
  files[palette.file] = png;
  await writeFile(join(output, palette.file), png);
}

// Slim / incomplete arm test: an otherwise complete classic atlas with a
// transparent unused arm texel. No real user asset is included in this repo.
const slim = classicAtlas(palettes[0], false);
for (const [x, y] of [[40, 16], [41, 16], [48, 48], [49, 48]]) {
  put(slim, CLASSIC_HEIGHT, x, y, [0, 0, 0, 0]);
}
await writeFile(join(output, 'slim-rejected.png'), encodePng(slim, WIDTH, CLASSIC_HEIGHT));

const transparent = classicAtlas(palettes[0], false);
put(transparent, CLASSIC_HEIGHT, 24, 22, [0, 0, 0, 0]);
await writeFile(join(output, 'transparent-rejected.png'), encodePng(transparent, WIDTH, CLASSIC_HEIGHT));

const wrongSize = new Uint8Array(128 * 128 * 4).fill(255);
await writeFile(join(output, 'wrong-size.png'), encodePng(wrongSize, 128, 128));

const corrupt = files['skin-a-classic.png'].slice();
corrupt[Math.floor(corrupt.length / 2)] ^= 0xff;
await writeFile(join(output, 'corrupt-crc.png'), corrupt);

const actl = new Uint8Array(8);
new DataView(actl.buffer).setUint32(0, 1, false);
new DataView(actl.buffer).setUint32(4, 0, false);
await writeFile(
  join(output, 'animated-rejected.png'),
  insertChunk(files['skin-a-classic.png'], 'acTL', actl),
);

await writeFile(join(output, 'NOTICE.txt'), [
  'These PNGs are synthetic fixtures generated by scripts/generate-fixtures.mjs.',
  'They are not copied from Blocky Passenger or any third-party skin pack.',
  'skin-a-classic.png, skin-b-legacy.png and skin-c-classic.png are intentionally distinct.',
  '',
].join('\n'));

console.log(`Wrote fixtures to ${output}`);
