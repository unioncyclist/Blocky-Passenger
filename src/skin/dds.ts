/**
 * Opaque BC3/DXT5 writer with the same container shape as the shipped
 * Blocky Passenger 1.0 textures: 256 x 256, nine mip levels, 87,536 bytes.
 * The colour endpoint search is done in BC1 RGB565 space and uses all four
 * opaque palette entries, while the alpha block is fixed to opaque 255.
 */

const DDS_HEADER_BYTES = 128;
const DDS_FLAGS = 0x1007;
const DDS_CAPS = 0x401008;
const FOURCC_DXT5 = 0x35545844;
const OUTPUT_SIZE = 256;

function setAscii(target: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) target[offset + i] = text.charCodeAt(i);
}

function makeDdsHeader(): Uint8Array {
  const header = new Uint8Array(DDS_HEADER_BYTES);
  const view = new DataView(header.buffer);
  setAscii(header, 0, 'DDS ');
  view.setUint32(4, 124, true);
  view.setUint32(8, DDS_FLAGS, true);
  view.setUint32(12, OUTPUT_SIZE, true);
  view.setUint32(16, OUTPUT_SIZE, true);
  // Matches the shipped colour maps: no explicit linear-size/pitch field.
  view.setUint32(20, 0, true);
  view.setUint32(24, 0, true);
  view.setUint32(28, 9, true);
  view.setUint32(76, 32, true);
  view.setUint32(80, 4, true);
  view.setUint32(84, FOURCC_DXT5, true);
  view.setUint32(108, DDS_CAPS, true);
  return header;
}

function nearest5(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function to565(r: number, g: number, b: number): number {
  return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
}

function expand565(value: number): [number, number, number] {
  const r5 = (value >> 11) & 31;
  const g6 = (value >> 5) & 63;
  const b5 = value & 31;
  return [(r5 << 3) | (r5 >> 2), (g6 << 2) | (g6 >> 4), (b5 << 3) | (b5 >> 2)];
}

/**
 * Encode one opaque 4 x 4 RGBA block (16 source pixels supplied via offset).
 * Output order is BC3 alpha block then BC1 colour block, both little-endian.
 */
function encodeOpaqueBlock(
  pixels: Uint8Array,
  out: Uint8Array,
  outOffset: number,
  indices: readonly number[],
): void {
  // BC3 alpha block: a0 = a1 = 255, all indices zero.
  out[outOffset] = 255;
  out[outOffset + 1] = 255;
  for (let i = 2; i < 8; i++) out[outOffset + i] = 0;

  let minR = 255;
  let minG = 255;
  let minB = 255;
  let maxR = 0;
  let maxG = 0;
  let maxB = 0;
  for (const index of indices) {
    const p = index * 4;
    const r = pixels[p];
    const g = pixels[p + 1];
    const b = pixels[p + 2];
    if (r < minR) minR = r;
    if (g < minG) minG = g;
    if (b < minB) minB = b;
    if (r > maxR) maxR = r;
    if (g > maxG) maxG = g;
    if (b > maxB) maxB = b;
  }
  let c0 = to565(nearest5(maxR), nearest5(maxG), nearest5(maxB));
  let c1 = to565(nearest5(minR), nearest5(minG), nearest5(minB));
  if (c0 < c1) [c0, c1] = [c1, c0];

  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint16(outOffset + 8, c0, true);
  view.setUint16(outOffset + 10, c1, true);

  if (c0 === c1) {
    view.setUint32(outOffset + 12, 0, true);
    return;
  }

  const e0 = expand565(c0);
  const e1 = expand565(c1);
  const palette = [
    e0,
    e1,
    [0, 1, 2].map((c) => Math.round((2 * e0[c] + e1[c]) / 3)),
    [0, 1, 2].map((c) => Math.round((e0[c] + 2 * e1[c]) / 3)),
  ] as const;

  let bits = 0;
  for (let i = 0; i < 16; i++) {
    const p = indices[i] * 4;
    const r = pixels[p];
    const g = pixels[p + 1];
    const b = pixels[p + 2];
    let best = 0;
    let bestDistance = Infinity;
    for (let k = 0; k < 4; k++) {
      const candidate = palette[k];
      const d =
        (r - candidate[0]) ** 2 +
        (g - candidate[1]) ** 2 +
        (b - candidate[2]) ** 2;
      if (d < bestDistance) {
        bestDistance = d;
        best = k;
      }
    }
    bits |= best << (2 * i);
  }
  view.setUint32(outOffset + 12, bits, true);
}

function encodeLevel(
  rgba: Uint8Array,
  width: number,
  height: number,
  out: Uint8Array,
  outOffset: number,
): number {
  const blocksX = Math.ceil(width / 4);
  const blocksY = Math.ceil(height / 4);
  let offset = outOffset;
  const indices = new Array<number>(16);

  for (let by = 0; by < blocksY; by++) {
    for (let bx = 0; bx < blocksX; bx++) {
      for (let j = 0; j < 4; j++) {
        const y = Math.min(by * 4 + j, height - 1);
        for (let i = 0; i < 4; i++) {
          const x = Math.min(bx * 4 + i, width - 1);
          const pixel = (y * width + x) * 4;
          if (rgba[pixel + 3] !== 255) {
            throw new Error('DDS writer accepts opaque normalized skins only');
          }
          indices[j * 4 + i] = y * width + x;
        }
      }
      encodeOpaqueBlock(rgba, out, offset, indices);
      offset += 16;
    }
  }
  return offset;
}

function downscale2x(src: Uint8Array, width: number, height: number): Uint8Array {
  const w = Math.max(1, Math.trunc(width / 2));
  const h = Math.max(1, Math.trunc(height / 2));
  if (w === width && h === height) return src;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.min(width - 1, x * 2);
      const sy = Math.min(height - 1, y * 2);
      const sx1 = Math.min(width - 1, sx + 1);
      const sy1 = Math.min(height - 1, sy + 1);
      const points = [sy * width + sx, sy * width + sx1, sy1 * width + sx, sy1 * width + sx1];
      const dst = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        out[dst + c] = Math.round(points.reduce((sum, p) => sum + src[p * 4 + c], 0) / 4);
      }
      out[dst + 3] = 255;
    }
  }
  return out;
}

/**
 * Upscale the 64 x 64 normalized pixel-art atlas with nearest filtering,
 * generate eight box-filtered lower mips, then encode all nine levels.
 */
export function encodeDds(atlas64: Uint8Array): Uint8Array {
  if (atlas64.length !== 64 * 64 * 4) throw new Error('Expected a 64 x 64 RGBA atlas');
  for (let i = 3; i < atlas64.length; i += 4) {
    if (atlas64[i] !== 255) throw new Error('Expected an opaque normalized atlas');
  }

  const base = new Uint8Array(OUTPUT_SIZE * OUTPUT_SIZE * 4);
  for (let y = 0; y < OUTPUT_SIZE; y++) {
    for (let x = 0; x < OUTPUT_SIZE; x++) {
      const from = ((Math.floor(y / 4) * 64) + Math.floor(x / 4)) * 4;
      const to = (y * OUTPUT_SIZE + x) * 4;
      base.set(atlas64.subarray(from, from + 4), to);
    }
  }

  const levels: Array<{ data: Uint8Array; width: number; height: number }> = [
    { data: base, width: OUTPUT_SIZE, height: OUTPUT_SIZE },
  ];
  while (levels[levels.length - 1].width > 1 || levels[levels.length - 1].height > 1) {
    const previous = levels[levels.length - 1];
    const width = Math.max(1, Math.trunc(previous.width / 2));
    const height = Math.max(1, Math.trunc(previous.height / 2));
    levels.push({ data: downscale2x(previous.data, previous.width, previous.height), width, height });
  }
  if (levels.length !== 9) throw new Error('Expected nine DDS mip levels');

  let dataBytes = 0;
  for (const level of levels) {
    dataBytes += Math.ceil(level.width / 4) * Math.ceil(level.height / 4) * 16;
  }
  const out = new Uint8Array(DDS_HEADER_BYTES + dataBytes);
  out.set(makeDdsHeader(), 0);
  let offset = DDS_HEADER_BYTES;
  for (const level of levels) {
    offset = encodeLevel(level.data, level.width, level.height, out, offset);
  }
  if (offset !== out.length) throw new Error('Unexpected DDS output length');
  return out;
}

export const ddsForTests = { DDS_HEADER_BYTES, DDS_FLAGS, DDS_CAPS, FOURCC_DXT5 };

