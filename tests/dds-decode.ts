/** Small independent DXT5 decoder used only to validate generated textures. */
export interface DecodedDdsLevel {
  width: number;
  height: number;
  rgba: Uint8Array;
}

function expand565(value: number): [number, number, number] {
  const r = (value >> 11) & 31;
  const g = (value >> 5) & 63;
  const b = value & 31;
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
}

export function decodeDds(bytes: Uint8Array): DecodedDdsLevel[] {
  if (bytes.length < 128 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'DDS ') {
    throw new Error('Not a DDS');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const height = view.getUint32(12, true);
  const width = view.getUint32(16, true);
  const mips = view.getUint32(28, true);
  let offset = 128;
  const levels: DecodedDdsLevel[] = [];
  for (let mip = 0; mip < mips; mip++) {
    const w = Math.max(1, width >> mip);
    const h = Math.max(1, height >> mip);
    const out = new Uint8Array(w * h * 4);
    for (let by = 0; by < h; by += 4) {
      for (let bx = 0; bx < w; bx += 4) {
        const block = offset;
        offset += 16;
        const c0 = view.getUint16(block + 8, true);
        const c1 = view.getUint16(block + 10, true);
        const bits = view.getUint32(block + 12, true);
        const e0 = expand565(c0);
        const e1 = expand565(c1);
        const palette = [
          e0,
          e1,
          [0, 1, 2].map((c) => Math.round((2 * e0[c] + e1[c]) / 3)),
          [0, 1, 2].map((c) => Math.round((e0[c] + 2 * e1[c]) / 3)),
        ];
        for (let py = 0; py < 4; py++) {
          for (let px = 0; px < 4; px++) {
            const x = bx + px;
            const y = by + py;
            if (x >= w || y >= h) continue;
            const color = palette[(bits >> (2 * (py * 4 + px))) & 3];
            const p = (y * w + x) * 4;
            out[p] = color[0];
            out[p + 1] = color[1];
            out[p + 2] = color[2];
            const a0 = bytes[block];
            const a1 = bytes[block + 1];
            out[p + 3] = a0 === a1 ? a0 : 0;
          }
        }
      }
    }
    levels.push({ width: w, height: h, rgba: out });
  }
  if (offset !== bytes.length) throw new Error(`DDS trailing bytes: ${bytes.length - offset}`);
  return levels;
}

