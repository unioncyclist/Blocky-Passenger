import { convertIndexedToRgb, decode, hasPngSignature } from 'fast-png';
import type { SkinInspection, SkinIssueCode } from '../types';

interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

class InspectionError extends Error {
  constructor(
    readonly code: SkinIssueCode,
    readonly details?: { width?: number; height?: number },
  ) {
    super(code);
  }
}

interface PngHeader {
  width: number;
  height: number;
  animated: boolean;
}

function be32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[offset + i]);
  return out;
}

/**
 * Validate dimensions and animation before asking a decoder to allocate pixel
 * buffers. This keeps malformed "decompression bomb" PNGs out of the worker.
 */
function readHeader(bytes: Uint8Array): PngHeader {
  if (!hasPngSignature(bytes)) throw new InspectionError('not-png');
  if (bytes.length < 33) throw new InspectionError('invalid-png');

  let offset = 8;
  let header: { width: number; height: number } | undefined;
  let animated = false;
  let sawIend = false;
  let chunkIndex = 0;

  while (offset + 12 <= bytes.length) {
    const length = be32(bytes, offset);
    if (length > 0x7fffffff || offset + 12 + length > bytes.length) {
      throw new InspectionError('invalid-png');
    }
    const type = ascii(bytes, offset + 4, 4);
    if (chunkIndex === 0 && type !== 'IHDR') throw new InspectionError('invalid-png');
    if (type === 'IHDR') {
      if (header || length !== 13) throw new InspectionError('invalid-png');
      header = {
        width: be32(bytes, offset + 8),
        height: be32(bytes, offset + 12),
      };
      if (header.width === 0 || header.height === 0) {
        throw new InspectionError('invalid-png');
      }
      if (!(
        (header.width === 64 && header.height === 64) ||
        (header.width === 64 && header.height === 32)
      )) {
        throw new InspectionError('dimensions', header);
      }
    } else if (type === 'acTL') {
      animated = true;
    } else if (type === 'IEND') {
      sawIend = true;
      break;
    }
    offset += 12 + length;
    chunkIndex++;
  }

  if (!header || !sawIend) throw new InspectionError('invalid-png');
  return { ...header, animated };
}

function toRgba8(decoded: ReturnType<typeof decode>): RgbaImage {
  const { width, height, depth, channels } = decoded;
  if (!(depth === 8 || depth === 16)) {
    throw new InspectionError('unsupported-png');
  }

  let raw: ArrayLike<number>;
  let paletteChannels = channels;
  let rgba: Uint8Array;
  const pixels = width * height;

  if (decoded.palette) {
    const converted = convertIndexedToRgb(decoded);
    raw = converted;
    paletteChannels = decoded.palette[0]?.length ?? 3;
    rgba = new Uint8Array(pixels * 4);
    for (let i = 0; i < pixels; i++) {
      const src = i * paletteChannels;
      const dst = i * 4;
      rgba[dst] = converted[src];
      rgba[dst + 1] = converted[src + 1 < converted.length ? src + 1 : src];
      rgba[dst + 2] = converted[src + 2 < converted.length ? src + 2 : src];
      rgba[dst + 3] =
        paletteChannels >= 4 ? converted[src + 3] : 255;
    }
    return { width, height, data: rgba };
  }

  raw = decoded.data as ArrayLike<number>;
  const unit = depth === 16 ? 257 : 1;
  const trns = decoded.transparency ?? new Uint16Array(0);

  const expected = pixels * paletteChannels;
  if (raw.length !== expected) throw new InspectionError('invalid-png');
  rgba = new Uint8Array(pixels * 4);

  for (let i = 0; i < pixels; i++) {
    const src = i * paletteChannels;
    const dst = i * 4;
    const r = raw[src];
    const g = paletteChannels >= 3 ? raw[src + 1] : r;
    const b = paletteChannels >= 3 ? raw[src + 2] : r;
    const a =
      paletteChannels === 4
        ? raw[src + 3]
        : paletteChannels === 2
          ? raw[src + 1]
          : 255;
    rgba[dst] = Math.round(r / unit);
    rgba[dst + 1] = Math.round(g / unit);
    rgba[dst + 2] = Math.round(b / unit);
    rgba[dst + 3] = Math.round(a / unit);

    // tRNS is only used with non-alpha colour types. Palette alpha is already
    // present in fast-png's converted palette entries.
    if (decoded.transparency?.length) {
      if (paletteChannels === 1 && raw[src] === trns[0]) rgba[dst + 3] = 0;
      if (
        paletteChannels === 3 &&
        trns.length >= 3 &&
        raw[src] === trns[0] &&
        raw[src + 1] === trns[1] &&
        raw[src + 2] === trns[2]
      ) {
        rgba[dst + 3] = 0;
      }
    }
  }
  return { width, height, data: rgba };
}

/**
 * Decode only static PNG. Colour-profile and ancillary metadata are not written
 * to the patch; the raw PNG samples are what Minecraft and this converter use.
 */
export function decodeStaticPng(bytes: Uint8Array): RgbaImage {
  try {
    const header = readHeader(bytes);
    if (header.animated) throw new InspectionError('animated-png');
    const decoded = decode(bytes, { checkCrc: true });
    if (decoded.width !== header.width || decoded.height !== header.height) {
      throw new InspectionError('invalid-png');
    }
    return toRgba8(decoded);
  } catch (error) {
    if (error instanceof InspectionError) throw error;
    throw new InspectionError('invalid-png');
  }
}

export function issue(code: SkinIssueCode, details?: { width?: number; height?: number }): SkinInspection {
  return { ok: false, issue: { code, ...details } };
}

export { InspectionError };
