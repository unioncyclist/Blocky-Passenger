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

const HEAD_FACES = [
  [8, 0, 8, 8], // top
  [16, 0, 8, 8], // bottom
  [0, 8, 8, 8], // right
  [8, 8, 8, 8], // front
  [16, 8, 8, 8], // left
  [24, 8, 8, 8], // back
];
const TORSO_FACES = [
  [20, 16, 8, 4], // top
  [28, 16, 8, 4], // bottom
  [16, 20, 4, 12], // right
  [20, 20, 8, 12], // front
  [28, 20, 4, 12], // left
  [32, 20, 8, 12], // back
];
const LIMB_RELATIVE = {
  right: [0, 4, 4, 12],
  front: [4, 4, 4, 12],
  left: [8, 4, 4, 12],
  back: [12, 4, 4, 12],
  top: [4, 0, 4, 4],
  bottom: [8, 0, 4, 4],
};
const classicLimb = (x, y) =>
  Object.values(LIMB_RELATIVE).map(([dx, dy, w, h]) => [x + dx, y + dy, w, h]);
const classicParts = {
  armRight: classicLimb(40, 16),
  armLeft: classicLimb(32, 48),
  legRight: classicLimb(0, 16),
  legLeft: classicLimb(16, 48),
};
const overlayHead = [32, 0, 32, 16];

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

function put(image, x, y, [r, g, b, a]) {
  const p = (y * WIDTH + x) * 4;
  image[p] = r;
  image[p + 1] = g;
  image[p + 2] = b;
  image[p + 3] = a;
}

function fill(image, [x, y, w, h], paint) {
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      put(image, x + xx, y + yy, paint(xx, yy));
    }
  }
}

function noise(colorA, colorB, period = 4) {
  const a = rgba(colorA);
  const b = rgba(colorB);
  return (x, y) => (((x >> 1) + (y >> 1)) % period < 2 ? a : b);
}

function paintHead(image, palette) {
  fill(image, HEAD_FACES[0], () => rgba(palette.hair));
  fill(image, HEAD_FACES[1], () => rgba(palette.skin));
  for (const face of [HEAD_FACES[2], HEAD_FACES[4], HEAD_FACES[5]]) {
    fill(image, face, (_x, y) => rgba(y < 3 ? palette.hair : palette.skin));
  }
  fill(image, HEAD_FACES[3], (_x, y) => rgba(y < 2 ? palette.hair : palette.skin));
  for (const x of [9, 10, 13, 14]) put(image, x, 11, rgba('#17202a'));
  for (const x of [10, 11, 12, 13]) put(image, x, 14, rgba('#7b241c'));
}

function paintTorso(image, palette) {
  fill(image, TORSO_FACES[0], noise(palette.shirt, palette.accent, 4));
  fill(image, TORSO_FACES[1], () => rgba(palette.pants));
  for (const face of [TORSO_FACES[2], TORSO_FACES[3], TORSO_FACES[4], TORSO_FACES[5]]) {
    fill(image, face, (x, y) =>
      y >= 3 && y <= 5 ? noise(palette.accent, palette.skin, 4)(x, y) : rgba(palette.shirt),
    );
  }
}

function paintArm(image, faces, palette) {
  for (const face of faces) {
    fill(image, face, (x, y) => {
      if (face[3] === 12 && y >= 10) return rgba(palette.shoe);
      return noise(palette.arm, palette.accent, 6)(x, y);
    });
  }
}

function paintLeg(image, faces, palette) {
  for (const face of faces) {
    fill(image, face, (x, y) => {
      if (face[3] === 12 && y >= 9) return rgba(palette.shoe);
      return noise(palette.pants, palette.arm, 8)(x, y);
    });
  }
}

/**
 * Paint every real Classic face, leaving all unused atlas padding transparent,
 * as it is in ordinary Minecraft skins. Legacy input stores only the shared
 * head/torso and the right limbs; the converter generates the left side.
 */
function classicAtlas(palette, { legacy = false, overlay = false } = {}) {
  const height = legacy ? LEGACY_HEIGHT : CLASSIC_HEIGHT;
  const image = blank(height);
  paintHead(image, palette);
  paintTorso(image, palette);
  paintArm(image, classicParts.armRight, palette);
  paintLeg(image, classicParts.legRight, palette);
  if (!legacy) {
    paintArm(image, classicParts.armLeft, palette);
    paintLeg(image, classicParts.legLeft, palette);
  }
  if (overlay && !legacy) {
    fill(image, overlayHead, noise('#f7dc6f', '#b9770e', 2));
  }
  return image;
}

const SLIM_RELATIVE = {
  right: [0, 4, 4, 12],
  front: [4, 4, 3, 12],
  left: [7, 4, 4, 12],
  back: [11, 4, 3, 12],
  top: [4, 0, 3, 4],
  bottom: [7, 0, 3, 4],
};
const slimLimb = (x, y) =>
  Object.fromEntries(
    Object.entries(SLIM_RELATIVE).map(([name, [dx, dy, w, h]]) => [name, [x + dx, y + dy, w, h]]),
  );

function slimAtlas(palette, withOverlay = false) {
  const image = blank(CLASSIC_HEIGHT);
  paintHead(image, palette);
  paintTorso(image, palette);
  const base = classicAtlas(palette);
  for (const [file, faces] of [
    [base, [HEAD_FACES, TORSO_FACES, classicParts.legRight, classicParts.legLeft]],
  ]) {
    for (const group of faces) {
      for (const rect of group) {
        fill(image, rect, (x, y) => {
          const src = ((rect[1] + y) * WIDTH + rect[0] + x) * 4;
          return [file[src], file[src + 1], file[src + 2], 255];
        });
      }
    }
  }
  for (const [originX, originY] of [[40, 16], [32, 48]]) {
    const parts = slimLimb(originX, originY);
    for (const [name, face] of Object.entries(parts)) {
      fill(image, face, (x, y) => {
        // Slim faces are three pixels wide except the depth-4 sides.
        if (face[2] === 3 && name === 'top') return rgba(palette.arm);
        if (name === 'right' || name === 'left') {
          return (x + (originX % 7)) % 3 === 0 ? rgba(palette.accent) : rgba(palette.arm);
        }
        if (y >= 10) return rgba(palette.shoe);
        return noise(palette.arm, palette.shoulder ?? palette.accent, 5)(x, y);
      });
    }
  }
  if (withOverlay) {
    fill(image, overlayHead, noise('#f7dc6f', '#b9770e', 2));
  }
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
  {
    file: 'skin-a-classic.png',
    skin: '#f2c57c',
    hair: '#603813',
    accent: '#e67e22',
    shirt: '#2874a6',
    arm: '#2e86c1',
    shoulder: '#58a6d8',
    pants: '#34495e',
    shoe: '#17202a',
  },
  {
    file: 'skin-b-legacy.png',
    skin: '#aed6f1',
    hair: '#1b2631',
    accent: '#f4d03f',
    shirt: '#196f3d',
    arm: '#2ecc71',
    shoulder: '#7dcea0',
    pants: '#6e2c00',
    shoe: '#2e4053',
  },
  {
    file: 'skin-c-classic.png',
    skin: '#f9e79f',
    hair: '#7b241c',
    accent: '#ec7063',
    shirt: '#7d3c98',
    arm: '#af7ac5',
    shoulder: '#d2b4de',
    pants: '#1f618d',
    shoe: '#1b2631',
  },
];

const files = {};
for (const [index, palette] of palettes.entries()) {
  const data =
    index === 1
      ? classicAtlas(palette, { legacy: true })
      : classicAtlas(palette, { overlay: true });
  const png = encodePng(data, WIDTH, index === 1 ? LEGACY_HEIGHT : CLASSIC_HEIGHT);
  files[palette.file] = png;
  await writeFile(join(output, palette.file), png);
}

const slim = slimAtlas(palettes[2], true);
await writeFile(
  join(output, 'skin-d-slim.png'),
  encodePng(slim, WIDTH, CLASSIC_HEIGHT),
);

// A real helper face pixel is missing here (not unused atlas padding).
const incomplete = classicAtlas(palettes[0]);
put(incomplete, 44, 20, [0, 0, 0, 0]);
await writeFile(
  join(output, 'incomplete-arms.png'),
  encodePng(incomplete, WIDTH, CLASSIC_HEIGHT),
);

const transparent = classicAtlas(palettes[0]);
put(transparent, 24, 22, [0, 0, 0, 0]);
await writeFile(
  join(output, 'transparent-rejected.png'),
  encodePng(transparent, WIDTH, CLASSIC_HEIGHT),
);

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
  'skin-d-slim.png exercises the Slim-to-Classic arm texture approximation.',
  'Unused atlas padding is transparent, like ordinary Minecraft skins.',
  '',
].join('\n'));

console.log(`Wrote fixtures to ${output}`);
