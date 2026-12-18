import type { NormalizedSkin, SkinInspection } from '../types';
import { sha256Hex } from './hash';
import { decodeStaticPng, InspectionError, issue } from './png';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface NamedRect extends Rect {
  readonly name: LimbFaceName;
}

const HEAD_FACES: readonly Rect[] = [
  { x: 8, y: 0, w: 8, h: 8 }, // top
  { x: 16, y: 0, w: 8, h: 8 }, // bottom
  { x: 0, y: 8, w: 8, h: 8 }, // right
  { x: 8, y: 8, w: 8, h: 8 }, // front
  { x: 16, y: 8, w: 8, h: 8 }, // left
  { x: 24, y: 8, w: 8, h: 8 }, // back
];

const TORSO_FACES: readonly Rect[] = [
  { x: 20, y: 16, w: 8, h: 4 }, // top
  { x: 28, y: 16, w: 8, h: 4 }, // bottom
  { x: 16, y: 20, w: 4, h: 12 }, // right
  { x: 20, y: 20, w: 8, h: 12 }, // front
  { x: 28, y: 20, w: 4, h: 12 }, // left
  { x: 32, y: 20, w: 8, h: 12 }, // back
];

type LimbFaceName = 'right' | 'front' | 'left' | 'back' | 'top' | 'bottom';

/**
 * Classic limbs use 4 x 12 x 4 cuboids. Only the six rectangles touched by the
 * cube are base texels; the other cells inside a 16 x 16 atlas box are unused
 * padding and are commonly transparent in real Minecraft skins.
 */
const CLASSIC_LIMB_FACES: Record<LimbFaceName, NamedRect> = {
  right: { x: 0, y: 4, w: 4, h: 12, name: 'right' },
  front: { x: 4, y: 4, w: 4, h: 12, name: 'front' },
  left: { x: 8, y: 4, w: 4, h: 12, name: 'left' },
  back: { x: 12, y: 4, w: 4, h: 12, name: 'back' },
  top: { x: 4, y: 0, w: 4, h: 4, name: 'top' },
  bottom: { x: 8, y: 0, w: 4, h: 4, name: 'bottom' },
};

/**
 * Slim limbs use 3 x 12 x 4 cuboids. Their face rectangles are packed from the
 * same atlas origin with narrower top/bottom/front/back faces. The remaining
 * cells are unused padding, not transparent holes in the artwork.
 */
const SLIM_LIMB_FACES: Record<LimbFaceName, NamedRect> = {
  right: { x: 0, y: 4, w: 4, h: 12, name: 'right' },
  front: { x: 4, y: 4, w: 3, h: 12, name: 'front' },
  left: { x: 7, y: 4, w: 4, h: 12, name: 'left' },
  back: { x: 11, y: 4, w: 3, h: 12, name: 'back' },
  top: { x: 4, y: 0, w: 3, h: 4, name: 'top' },
  bottom: { x: 7, y: 0, w: 3, h: 4, name: 'bottom' },
};

const ARM_ORIGINS = {
  right: { x: 40, y: 16 },
  left: { x: 32, y: 48 },
} as const;
const LEG_ORIGINS = {
  right: { x: 0, y: 16 },
  left: { x: 16, y: 48 },
} as const;

const LEFT_FROM_RIGHT: readonly (readonly [LimbFaceName, LimbFaceName])[] = [
  ['front', 'front'],
  ['back', 'back'],
  ['top', 'top'],
  ['bottom', 'bottom'],
  ['left', 'right'],
  ['right', 'left'],
];

/**
 * Slim -> Classic texture approximation for one arm. A 3-pixel-wide face is
 * expanded to 4 pixels with the source columns [0, 1, 1, 2], keeping both outer
 * edges and duplicating the middle. Depth-4 sides keep their pixels and only
 * move to their Classic atlas position. This changes artwork width, not the
 * in-game model geometry.
 */
const SLIM_TO_CLASSIC_ARM: readonly {
  readonly src: Rect;
  readonly dst: Rect;
  readonly stretch: boolean;
}[] = [
  { src: { x: 0, y: 4, w: 4, h: 12 }, dst: { x: 0, y: 4, w: 4, h: 12 }, stretch: false },
  { src: { x: 4, y: 4, w: 3, h: 12 }, dst: { x: 4, y: 4, w: 4, h: 12 }, stretch: true },
  { src: { x: 7, y: 4, w: 4, h: 12 }, dst: { x: 8, y: 4, w: 4, h: 12 }, stretch: false },
  { src: { x: 11, y: 4, w: 3, h: 12 }, dst: { x: 12, y: 4, w: 4, h: 12 }, stretch: true },
  { src: { x: 4, y: 0, w: 3, h: 4 }, dst: { x: 4, y: 0, w: 4, h: 4 }, stretch: true },
  { src: { x: 7, y: 0, w: 3, h: 4 }, dst: { x: 8, y: 0, w: 4, h: 4 }, stretch: true },
];

function limbFaces(
  layout: Record<LimbFaceName, NamedRect>,
  origin: { readonly x: number; readonly y: number },
): Rect[] {
  return Object.values(layout).map((face) => ({
    x: origin.x + face.x,
    y: origin.y + face.y,
    w: face.w,
    h: face.h,
  }));
}

const CLASSIC_ARMS: readonly (readonly Rect[])[] = [
  limbFaces(CLASSIC_LIMB_FACES, ARM_ORIGINS.right),
  limbFaces(CLASSIC_LIMB_FACES, ARM_ORIGINS.left),
];
const SLIM_ARMS: readonly (readonly Rect[])[] = [
  limbFaces(SLIM_LIMB_FACES, ARM_ORIGINS.right),
  limbFaces(SLIM_LIMB_FACES, ARM_ORIGINS.left),
];
const CLASSIC_LEGS: readonly (readonly Rect[])[] = [
  limbFaces(CLASSIC_LIMB_FACES, LEG_ORIGINS.right),
  limbFaces(CLASSIC_LIMB_FACES, LEG_ORIGINS.left),
];
const NON_ARM_CLASSIC: readonly (readonly Rect[])[] = [
  HEAD_FACES,
  TORSO_FACES,
  ...CLASSIC_LEGS,
];
const CLASSIC_PARTS: readonly (readonly Rect[])[] = [...NON_ARM_CLASSIC, ...CLASSIC_ARMS];
const SLIM_PARTS: readonly (readonly Rect[])[] = [...NON_ARM_CLASSIC, ...SLIM_ARMS];
const LEGACY_PARTS: readonly (readonly Rect[])[] = [
  HEAD_FACES,
  TORSO_FACES,
  limbFaces(CLASSIC_LIMB_FACES, ARM_ORIGINS.right),
  limbFaces(CLASSIC_LIMB_FACES, LEG_ORIGINS.right),
];

const CLASSIC_ALL: readonly Rect[] = CLASSIC_PARTS.flat();

function copyRect(
  src: Uint8Array,
  srcWidth: number,
  dst: Uint8Array,
  dstWidth: number,
  rect: Rect,
): void {
  for (let y = 0; y < rect.h; y++) {
    const srcStart = ((rect.y + y) * srcWidth + rect.x) * 4;
    const dstStart = ((rect.y + y) * dstWidth + rect.x) * 4;
    dst.set(src.subarray(srcStart, srcStart + rect.w * 4), dstStart);
  }
}

function copyMirroredFace(
  src: Uint8Array,
  srcOriginX: number,
  srcOriginY: number,
  srcFace: Rect,
  dst: Uint8Array,
  dstOriginX: number,
  dstOriginY: number,
  dstFace: Rect,
): void {
  for (let y = 0; y < dstFace.h; y++) {
    for (let x = 0; x < dstFace.w; x++) {
      const sx = srcOriginX + srcFace.x + (srcFace.w - 1 - x);
      const sy = srcOriginY + srcFace.y + y;
      const dx = dstOriginX + dstFace.x + x;
      const dy = dstOriginY + dstFace.y + y;
      dst.set(src.subarray((sy * 64 + sx) * 4, (sy * 64 + sx) * 4 + 4), (dy * 64 + dx) * 4);
    }
  }
}

/**
 * Convert a 64 x 32 legacy atlas to the modern 64 x 64 layout. Only real face
 * texels are copied; unused atlas padding stays behind for the bleed step.
 */
export function convertLegacyAtlas(raw: Uint8Array): Uint8Array {
  const dst = new Uint8Array(64 * 64 * 4);
  for (const part of LEGACY_PARTS) {
    for (const face of part) copyRect(raw, 64, dst, 64, face);
  }
  for (const [dstName, srcName] of LEFT_FROM_RIGHT) {
    const srcFace = CLASSIC_LIMB_FACES[srcName];
    const dstFace = CLASSIC_LIMB_FACES[dstName];
    copyMirroredFace(
      raw,
      ARM_ORIGINS.right.x,
      ARM_ORIGINS.right.y,
      srcFace,
      dst,
      ARM_ORIGINS.left.x,
      ARM_ORIGINS.left.y,
      dstFace,
    );
    copyMirroredFace(
      raw,
      LEG_ORIGINS.right.x,
      LEG_ORIGINS.right.y,
      srcFace,
      dst,
      LEG_ORIGINS.left.x,
      LEG_ORIGINS.left.y,
      dstFace,
    );
  }
  return dst;
}

function convertSlimAtlas(raw: Uint8Array): Uint8Array {
  const dst = new Uint8Array(64 * 64 * 4);
  for (const part of NON_ARM_CLASSIC) {
    for (const face of part) copyRect(raw, 64, dst, 64, face);
  }
  const stretchColumns = [0, 1, 1, 2];
  for (const origin of [ARM_ORIGINS.right, ARM_ORIGINS.left]) {
    for (const face of SLIM_TO_CLASSIC_ARM) {
      for (let y = 0; y < face.dst.h; y++) {
        for (let x = 0; x < face.dst.w; x++) {
          const sx = origin.x + face.src.x + (face.stretch ? stretchColumns[x] : x);
          const sy = origin.y + face.src.y + y;
          const dx = origin.x + face.dst.x + x;
          const dy = origin.y + face.dst.y + y;
          dst.set(raw.subarray((sy * 64 + sx) * 4, (sy * 64 + sx) * 4 + 4), (dy * 64 + dx) * 4);
        }
      }
    }
  }
  return dst;
}

/**
 * Grow already-valid classic-layout base colour outward into unused atlas texels.
 * This changes no face pixel; it prevents mip/filter seams at face borders. Alpha
 * is forced opaque because the passenger material is opaque.
 */
export function bleedAndOpaque(atlas: Uint8Array): Uint8Array {
  const size = 64 * 64;
  const filled = new Uint8Array(size);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  for (const rect of CLASSIC_ALL) {
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      for (let x = rect.x; x < rect.x + rect.w; x++) {
        const index = y * 64 + x;
        filled[index] = 1;
        queue[tail++] = index;
      }
    }
  }
  while (head < tail) {
    const current = queue[head++];
    const cx = current % 64;
    const cy = Math.floor(current / 64);
    for (const next of [
      cx + 1 < 64 ? current + 1 : -1,
      cx > 0 ? current - 1 : -1,
      cy + 1 < 64 ? current + 64 : -1,
      cy > 0 ? current - 64 : -1,
    ]) {
      if (next < 0 || filled[next]) continue;
      filled[next] = 1;
      atlas.copyWithin(next * 4, current * 4, current * 4 + 4);
      queue[tail++] = next;
    }
  }
  for (let i = 3; i < atlas.length; i += 4) atlas[i] = 255;
  return atlas;
}

function isOpaque(data: Uint8Array, parts: readonly (readonly Rect[])[]): boolean {
  for (const rects of parts) {
    for (const rect of rects) {
      for (let y = rect.y; y < rect.y + rect.h; y++) {
        for (let x = rect.x; x < rect.x + rect.w; x++) {
          if (data[(y * 64 + x) * 4 + 3] !== 255) return false;
        }
      }
    }
  }
  return true;
}

function inAnyRect(x: number, y: number, rects: readonly Rect[]): boolean {
  return rects.some((rect) => x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h);
}

/** True when any pixel outside the real base faces carries nonzero alpha. */
function hasOpaqueOutside(data: Uint8Array, used: readonly Rect[], height: number): boolean {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < 64; x++) {
      if (data[(y * 64 + x) * 4 + 3] === 0) continue;
      if (!inAnyRect(x, y, used)) return true;
    }
  }
  return false;
}

/**
 * Validate and normalize one PNG. Transparent unused atlas padding is ignored.
 * A complete Slim arm atlas is accepted and texture-expanded onto the current
 * Classic-width model; transparent holes in real base faces are rejected.
 */
export async function inspectSkin(bytes: Uint8Array): Promise<SkinInspection> {
  try {
    const image = decodeStaticPng(bytes);
    if (image.width !== 64) return issue('dimensions', { width: image.width, height: image.height });
    const legacy = image.height === 32;

    let profile: NormalizedSkin['profile'];
    let used: readonly Rect[];
    let atlas: Uint8Array;

    if (legacy) {
      const bodyComplete = isOpaque(image.data, [HEAD_FACES, TORSO_FACES, CLASSIC_LEGS[0]]);
      const armComplete = isOpaque(image.data, [CLASSIC_ARMS[0]]);
      if (!bodyComplete) return issue('transparent-base');
      if (!armComplete) return issue('incomplete-arms');
      profile = 'legacy32';
      used = LEGACY_PARTS.flat();
      atlas = convertLegacyAtlas(image.data);
    } else {
      const bodyComplete = isOpaque(image.data, NON_ARM_CLASSIC);
      if (!bodyComplete) return issue('transparent-base');
      const classicArmsComplete = isOpaque(image.data, CLASSIC_ARMS);
      const slimArmsComplete = isOpaque(image.data, SLIM_ARMS);
      if (classicArmsComplete) {
        profile = 'classic64';
        used = CLASSIC_ALL;
        atlas = new Uint8Array(64 * 64 * 4);
        for (const part of CLASSIC_PARTS) {
          for (const face of part) copyRect(image.data, 64, atlas, 64, face);
        }
      } else if (slimArmsComplete) {
        profile = 'slim64';
        used = SLIM_PARTS.flat();
        atlas = convertSlimAtlas(image.data);
      } else {
        return issue('incomplete-arms');
      }
    }

    const ignoredOutsideBase = hasOpaqueOutside(
      image.data,
      used,
      legacy ? 32 : 64,
    );
    bleedAndOpaque(atlas);
    const digest = await sha256Hex(atlas);
    return {
      ok: true,
      skin: {
        atlas,
        digest,
        profile,
        upgradedLegacy: legacy,
        ignoredOutsideBase,
      },
    };
  } catch (error) {
    if (error instanceof InspectionError) return issue(error.code, error.details);
    return issue('invalid-png');
  }
}

export const layoutForTests = {
  classicParts: CLASSIC_PARTS,
  slimParts: SLIM_PARTS,
  legacyParts: LEGACY_PARTS,
  classicFaces: CLASSIC_LIMB_FACES,
  slimFaces: SLIM_LIMB_FACES,
  armOrigins: ARM_ORIGINS,
  legOrigins: LEG_ORIGINS,
  slimToClassicArm: SLIM_TO_CLASSIC_ARM,
};
