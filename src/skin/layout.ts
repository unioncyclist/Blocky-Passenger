import type { NormalizedSkin, SkinInspection } from '../types';
import { sha256Hex } from './hash';
import { decodeStaticPng, InspectionError, issue } from './png';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly name?: string;
  readonly arm?: boolean;
}

const HEAD: Rect = { x: 0, y: 0, w: 32, h: 16, name: 'head' };
const TORSO: Rect = { x: 16, y: 16, w: 24, h: 16, name: 'torso' };
const RIGHT_ARM: Rect = { x: 40, y: 16, w: 16, h: 16, name: 'right-arm', arm: true };
const LEFT_ARM: Rect = { x: 32, y: 48, w: 16, h: 16, name: 'left-arm', arm: true };
const RIGHT_LEG: Rect = { x: 0, y: 16, w: 16, h: 16, name: 'right-leg' };
const LEFT_LEG: Rect = { x: 16, y: 48, w: 16, h: 16, name: 'left-leg' };

const LEGACY_BASE_RECTS: readonly Rect[] = [HEAD, TORSO, RIGHT_ARM, RIGHT_LEG];
const CLASSIC_BASE_RECTS: readonly Rect[] = [
  HEAD,
  TORSO,
  RIGHT_ARM,
  RIGHT_LEG,
  LEFT_LEG,
  LEFT_ARM,
];

interface FaceRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Faces inside a 16 x 16 arm/leg texture region. In the classic layout the
 * front/back/top/bottom of the left limb keep their face name and are mirrored
 * horizontally; the inner and outer sides swap. A whole-block flip would mix
 * adjacent faces and is deliberately not used here.
 */
const LIMB_FACES = {
  front: { x: 4, y: 4, w: 4, h: 12 },
  back: { x: 12, y: 4, w: 4, h: 12 },
  right: { x: 0, y: 4, w: 4, h: 12 },
  left: { x: 8, y: 4, w: 4, h: 12 },
  top: { x: 4, y: 0, w: 4, h: 4 },
  bottom: { x: 8, y: 0, w: 4, h: 4 },
} as const satisfies Record<string, FaceRect>;

type FaceName = keyof typeof LIMB_FACES;

const LEFT_FROM_RIGHT: readonly (readonly [FaceName, FaceName])[] = [
  ['front', 'front'],
  ['back', 'back'],
  ['top', 'top'],
  ['bottom', 'bottom'],
  ['left', 'right'],
  ['right', 'left'],
];

function inRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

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
  srcFace: FaceRect,
  dst: Uint8Array,
  dstOriginX: number,
  dstOriginY: number,
  dstFace: FaceRect,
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

/** Convert a 64 x 32 legacy atlas to the modern 64 x 64 layout. */
export function convertLegacyAtlas(raw: Uint8Array): Uint8Array {
  const dst = new Uint8Array(64 * 64 * 4);
  for (const rect of LEGACY_BASE_RECTS) copyRect(raw, 64, dst, 64, rect);

  for (const [dstFaceName, srcFaceName] of LEFT_FROM_RIGHT) {
    const srcFace = LIMB_FACES[srcFaceName];
    const dstFace = LIMB_FACES[dstFaceName];
    // Right arm -> left arm, right leg -> left leg.
    copyMirroredFace(raw, RIGHT_ARM.x, RIGHT_ARM.y, srcFace, dst, LEFT_ARM.x, LEFT_ARM.y, dstFace);
    copyMirroredFace(raw, RIGHT_LEG.x, RIGHT_LEG.y, srcFace, dst, LEFT_LEG.x, LEFT_LEG.y, dstFace);
  }
  return dst;
}

/**
 * Grow already-valid base-layer colour outward into unused texels. This does
 * not alter any face pixel; it only prevents mip/filter seams at face borders.
 * Alpha is forced opaque because the passenger material is opaque.
 */
export function bleedAndOpaque(atlas: Uint8Array): Uint8Array {
  const size = 64 * 64;
  const filled = new Uint8Array(size);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  for (const rect of CLASSIC_BASE_RECTS) {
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
    const neighbours = [
      cx + 1 < 64 ? current + 1 : -1,
      cx > 0 ? current - 1 : -1,
      cy + 1 < 64 ? current + 64 : -1,
      cy > 0 ? current - 64 : -1,
    ];
    for (const next of neighbours) {
      if (next < 0 || filled[next]) continue;
      filled[next] = 1;
      atlas.copyWithin(next * 4, current * 4, current * 4 + 4);
      queue[tail++] = next;
    }
  }
  for (let i = 3; i < atlas.length; i += 4) atlas[i] = 255;
  return atlas;
}

function hasTransparency(data: Uint8Array, rects: readonly Rect[]): boolean {
  for (const rect of rects) {
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      for (let x = rect.x; x < rect.x + rect.w; x++) {
        if ((data as Uint8Array)[(y * 64 + x) * 4 + 3] !== 255) return true;
      }
    }
  }
  return false;
}

function hasOpaqueOutside(data: Uint8Array, rects: readonly Rect[], height: number): boolean {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < 64; x++) {
      if (data[(y * 64 + x) * 4 + 3] === 0) continue;
      if (!rects.some((rect) => inRect(x, y, rect))) return true;
    }
  }
  return false;
}

/**
 * Validate and normalize one PNG. Transparent unused/overlay texels are
 * ignored; transparent texels on a base face are never silently filled.
 */
export async function inspectSkin(bytes: Uint8Array): Promise<SkinInspection> {
  try {
    const image = decodeStaticPng(bytes);
    const legacy = image.height === 32;
    const rawWidth = image.width;
    const rects = legacy ? LEGACY_BASE_RECTS : CLASSIC_BASE_RECTS;

    // decodeStaticPng returns width=64 for both accepted sizes. Assert this
    // invariant before interpreting rectangle offsets.
    if (rawWidth !== 64) return issue('dimensions', { width: image.width, height: image.height });

    const armTransparent = rects.some((rect) => rect.arm && hasTransparency(image.data, [rect]));
    const bodyTransparent = rects.some((rect) => !rect.arm && hasTransparency(image.data, [rect]));
    if (armTransparent && bodyTransparent) return issue('transparent-base');
    if (armTransparent) return issue('slim-unsupported');
    if (bodyTransparent) return issue('transparent-base');

    const ignoredOutsideBase = hasOpaqueOutside(image.data, rects, legacy ? 32 : 64);
    const atlas = legacy ? convertLegacyAtlas(image.data) : new Uint8Array(64 * 64 * 4);
    if (!legacy) {
      for (const rect of CLASSIC_BASE_RECTS) copyRect(image.data, 64, atlas, 64, rect);
    }
    bleedAndOpaque(atlas);
    const digest = await sha256Hex(atlas);

    const skin: NormalizedSkin = {
      atlas,
      digest,
      profile: legacy ? 'legacy32' : 'classic64',
      upgradedLegacy: legacy,
      ignoredOutsideBase,
    };
    return { ok: true, skin };
  } catch (error) {
    if (error instanceof InspectionError) return issue(error.code, error.details);
    return issue('invalid-png');
  }
}

export const layoutForTests = {
  legacy: LEGACY_BASE_RECTS,
  classic: CLASSIC_BASE_RECTS,
  faces: LIMB_FACES,
};
