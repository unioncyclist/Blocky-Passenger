import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode as decodePng, encode as encodePng } from 'fast-png';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildPatch } from '../src/patch/build';
import { planPool, slotDigests } from '../src/pool/plan';
import { ddsForTests, encodeDds } from '../src/skin/dds';
import { inspectSkin, layoutForTests } from '../src/skin/layout';
import { sha256Hex } from '../src/skin/hash';
import { MAX_FILES, type SkinIssueCode, type PatchSkinInput } from '../src/types';
import { decodeDds } from './dds-decode';

const fixtureRoot = join(fileURLToPath(new URL('.', import.meta.url)), 'fixtures');
function fixture(name: string): Uint8Array {
  return Uint8Array.from(readFileSync(join(fixtureRoot, name)));
}
const names = ['skin-a-classic.png', 'skin-b-legacy.png', 'skin-c-classic.png'];

async function valid(name: string): Promise<PatchSkinInput> {
  const result = await inspectSkin(fixture(name));
  if (!result.ok) throw new Error(`${name}: ${result.issue.code}`);
  return {
    id: name,
    digest: result.skin.digest,
    atlas: result.skin.atlas,
  };
}

async function rejected(name: string): Promise<SkinIssueCode> {
  const result = await inspectSkin(fixture(name));
  if (result.ok) throw new Error(`${name} unexpectedly accepted`);
  return result.issue.code;
}

describe('PNG validation and skin normalization', () => {
  it('accepts a classic 64 x 64 skin and strips an opaque overlay', async () => {
    const result = await inspectSkin(fixture(names[0]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.skin.profile).toBe('classic64');
    expect(result.skin.upgradedLegacy).toBe(false);
    expect(result.skin.ignoredOutsideBase).toBe(true);
    expect(result.skin.atlas).toHaveLength(64 * 64 * 4);
    expect(result.skin.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(result.skin.atlas[3]).toBe(255);
    // The overlay in the source was yellow; its last texel is not retained.
    const p = (15 * 64 + 63) * 4;
    expect([...result.skin.atlas.subarray(p, p + 3)]).not.toEqual([0xf7, 0xdc, 0x6f]);
  });

  it('upgrades a legacy skin and mirrors the left limb faces', async () => {
    const sourceResult = await inspectSkin(fixture(names[1]));
    expect(sourceResult.ok).toBe(true);
    if (!sourceResult.ok) return;
    expect(sourceResult.skin.profile).toBe('legacy32');
    expect(sourceResult.skin.upgradedLegacy).toBe(true);
    expect(sourceResult.skin.ignoredOutsideBase).toBe(false);

    const source = decodePng(fixture(names[1]));
    const atlas = sourceResult.skin.atlas;
    const faces = layoutForTests.classicFaces;
    const fromRight: Record<keyof typeof faces, keyof typeof faces> = {
      front: 'front',
      back: 'back',
      top: 'top',
      bottom: 'bottom',
      left: 'right',
      right: 'left',
    };
    for (const limb of [
      { srcX: 40, srcY: 16, dstX: 32, dstY: 48 }, // arm
      { srcX: 0, srcY: 16, dstX: 16, dstY: 48 }, // leg
    ]) {
      for (const [dstName, srcName] of Object.entries(fromRight)) {
        const dstFace = faces[dstName as keyof typeof faces];
        const srcFace = faces[srcName];
        for (let y = 0; y < dstFace.h; y++) {
          for (let x = 0; x < dstFace.w; x++) {
            const sx = limb.srcX + srcFace.x + (srcFace.w - 1 - x);
            const sy = limb.srcY + srcFace.y + y;
            const dx = limb.dstX + dstFace.x + x;
            const dy = limb.dstY + dstFace.y + y;
            const sourceP = (sy * 64 + sx) * 4;
            const targetP = (dy * 64 + dx) * 4;
            expect(atlas[targetP]).toBe(source.data[sourceP]);
            expect(atlas[targetP + 1]).toBe(source.data[sourceP + 1]);
            expect(atlas[targetP + 2]).toBe(source.data[sourceP + 2]);
            expect(atlas[targetP + 3]).toBe(255);
          }
        }
      }
    }
  });

  it('does not let the legacy conversion alter the copied face texels', async () => {
    const input = decodePng(fixture(names[1]));
    const result = await inspectSkin(fixture(names[1]));
    if (!result.ok) throw new Error('legacy fixture rejected');
    for (const rect of layoutForTests.legacyParts.flat()) {
      for (let y = 0; y < rect.h; y++) {
        for (let x = 0; x < rect.w; x++) {
          const p = ((rect.y + y) * 64 + rect.x + x) * 4;
          expect([...result.skin.atlas.subarray(p, p + 3)]).toEqual([
            input.data[p],
            input.data[p + 1],
            input.data[p + 2],
          ]);
        }
      }
    }
  });

  it('accepts transparent atlas padding in a classic skin without filling holes in the artwork', async () => {
    const raw = decodePng(fixture(names[0]));
    expect(raw.data[(16 * 64 + 40) * 4 + 3]).toBe(0); // unused arm padding
    expect(raw.data[(4 * 64 + 4) * 4 + 3]).toBe(0); // unused head padding
    const result = await inspectSkin(fixture(names[0]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.skin.profile).toBe('classic64');
    expect(result.skin.atlas[(16 * 64 + 40) * 4 + 3]).toBe(255); // bled opaque
  });

  it('accepts a Slim skin and expands each arm face to Classic 4-pixel widths', async () => {
    const raw = decodePng(fixture('skin-d-slim.png'));
    expect(raw.data[(16 * 64 + 40) * 4 + 3]).toBe(0);
    const result = await inspectSkin(fixture('skin-d-slim.png'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.skin.profile).toBe('slim64');
    expect(result.skin.upgradedLegacy).toBe(false);
    expect(result.skin.ignoredOutsideBase).toBe(true);
    const stretch = [0, 1, 1, 2];
    for (const origin of [layoutForTests.armOrigins.right, layoutForTests.armOrigins.left]) {
      for (const face of layoutForTests.slimToClassicArm) {
        for (let y = 0; y < face.dst.h; y++) {
          for (let x = 0; x < face.dst.w; x++) {
            const sx = origin.x + face.src.x + (face.stretch ? stretch[x] : x);
            const sy = origin.y + face.src.y + y;
            const dx = origin.x + face.dst.x + x;
            const dy = origin.y + face.dst.y + y;
            const sourceP = (sy * 64 + sx) * 4;
            const targetP = (dy * 64 + dx) * 4;
            expect([...result.skin.atlas.subarray(targetP, targetP + 3)]).toEqual([
              raw.data[sourceP],
              raw.data[sourceP + 1],
              raw.data[sourceP + 2],
            ]);
            expect(result.skin.atlas[targetP + 3]).toBe(255);
          }
        }
      }
    }
  });

  it('rejects missing helper pixels as incomplete arms and transparent body faces as transparent base', async () => {
    expect(await rejected('incomplete-arms.png')).toBe('incomplete-arms');
    expect(await rejected('transparent-rejected.png')).toBe('transparent-base');
  });

  it('rejects wrong dimensions, corrupt CRC, APNG and non-PNG files', async () => {
    expect(await rejected('wrong-size.png')).toBe('dimensions');
    expect(await rejected('corrupt-crc.png')).toBe('invalid-png');
    expect(await rejected('animated-rejected.png')).toBe('animated-png');
    expect(await inspectSkin(new TextEncoder().encode('not a png'))).toEqual({
      ok: false,
      issue: { code: 'not-png' },
    });
  });

  it('normalizes 16-bit RGBA samples to the same opaque appearance', async () => {
    const eight = await inspectSkin(fixture(names[0]));
    const decoded = decodePng(fixture(names[0]));
    const sixteen = new Uint16Array(decoded.data.length);
    for (let i = 0; i < sixteen.length; i++) sixteen[i] = decoded.data[i] * 257;
    const png16 = encodePng({
      width: 64,
      height: 64,
      data: sixteen,
      depth: 16,
      channels: 4,
    });
    const result = await inspectSkin(png16);
    expect(eight.ok).toBe(true);
    if (!eight.ok || !result.ok) throw new Error('16-bit fixture rejected');
    expect(result.skin.digest).toBe(eight.skin.digest);
  });
});

describe('BC3 DDS output', () => {
  it('matches the shipped header shape and produces nine decodable mips', async () => {
    const { atlas } = await valid(names[0]);
    const dds = encodeDds(atlas);
    const view = new DataView(dds.buffer, dds.byteOffset, dds.byteLength);
    expect(dds).toHaveLength(87536);
    expect(String.fromCharCode(...dds.subarray(0, 4))).toBe('DDS ');
    expect(view.getUint32(4, true)).toBe(124);
    expect(view.getUint32(8, true)).toBe(ddsForTests.DDS_FLAGS);
    expect(view.getUint32(12, true)).toBe(256);
    expect(view.getUint32(16, true)).toBe(256);
    expect(view.getUint32(20, true)).toBe(0);
    expect(view.getUint32(28, true)).toBe(9);
    expect(view.getUint32(76, true)).toBe(32);
    expect(view.getUint32(80, true)).toBe(4);
    expect(view.getUint32(84, true)).toBe(ddsForTests.FOURCC_DXT5);
    expect(view.getUint32(108, true)).toBe(ddsForTests.DDS_CAPS);
    const levels = decodeDds(dds);
    expect(levels.map((level) => [level.width, level.height])).toEqual([
      [256, 256], [128, 128], [64, 64], [32, 32], [16, 16], [8, 8], [4, 4], [2, 2], [1, 1],
    ]);
    // Every opaque base texel survives BC3 compression with bounded error.
    const top = levels[0];
    let maxError = 0;
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const source = ((y >> 2) * 64 + (x >> 2)) * 4;
        const output = (y * 256 + x) * 4;
        expect(top.rgba[output + 3]).toBe(255);
        for (let c = 0; c < 3; c++) {
          maxError = Math.max(maxError, Math.abs(top.rgba[output + c] - atlas[source + c]));
        }
      }
    }
    expect(maxError).toBeLessThanOrEqual(24);
  });

  it('refuses to encode transparent input or an atlas of the wrong size', async () => {
    const { atlas } = await valid(names[0]);
    const transparent = atlas.slice();
    transparent[7] = 0;
    expect(() => encodeDds(transparent)).toThrow(/opaque/i);
    expect(() => encodeDds(atlas.subarray(0, 4))).toThrow(/64 x 64/i);
  });
});

describe('slot allocation and probability', () => {
  it.each([
    [1, [32]],
    [2, [16, 16]],
    [3, [11, 11, 10]],
    [4, [8, 8, 8, 8]],
    [5, [7, 7, 6, 6, 6]],
    [31, [2, 1]],
    [32, [1]],
  ])('divides 32 slots for %i appearances', (count, expected) => {
    const appearances = Array.from({ length: count }, (_, index) => ({
      id: `skin-${index}`,
      digest: index.toString(16).padStart(64, '0'),
    }));
    const plan = planPool(appearances);
    const counts = plan.items.map((item) => item.slotCount);
    expect(counts.slice(0, expected.length)).toEqual(expected);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(MAX_FILES);
    expect(slotDigests(plan)).toHaveLength(32);
    expect(new Set(slotDigests(plan)).size).toBe(count);
    expect(new Set(plan.items.flatMap((item) => item.slots)).size).toBe(32);
    for (const item of plan.items) {
      expect(item.probability).toBeCloseTo(item.slotCount / 32, 12);
      expect(item.slots).toHaveLength(item.slotCount);
    }
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
  });

  it('is independent of upload order and gives remainder slots by digest', () => {
    const appearances = names.map((_, index) => ({
      id: `id-${index}`,
      digest: String(index + 1).repeat(64),
    }));
    const a = planPool(appearances);
    const b = planPool([...appearances].reverse());
    expect(b.items).toEqual(a.items);
    expect(a.items[0].digest).toBe('1'.repeat(64));
    expect(a.items[0].slotCount).toBe(11);
    expect(a.items[2].slotCount).toBe(10);
  });

  it('rejects empty, duplicate and over-capacity pools', () => {
    expect(() => planPool([])).toThrow(RangeError);
    expect(() =>
      planPool([
        { id: 'a', digest: 'a'.repeat(64) },
        { id: 'b', digest: 'a'.repeat(64) },
      ]),
    ).toThrow(RangeError);
    expect(() =>
      planPool(Array.from({ length: 33 }, (_, index) => ({
        id: `${index}`,
        digest: `${index}`.padStart(64, '0'),
      }))),
    ).toThrow(RangeError);
  });
});

describe('lightweight SCS patch', () => {
  it('contains exactly the manifest, description and 32 stored DDS paths', async () => {
    const skins = await Promise.all(names.map(valid));
    const patch = await buildPatch(skins);
    expect(patch.appearanceCount).toBe(3);
    expect(patch.contentId).toMatch(/^[0-9a-f]{12}$/);
    expect(patch.filename).toBe(`BlockyPassenger-Custom-${patch.contentId}.scs`);
    expect(patch.packageVersion).toBe(`bp-custom-web-1.0-${patch.contentId}`);
    expect(patch.plan.items.map((item) => item.slotCount).sort((a, b) => b - a)).toEqual([11, 11, 10]);
    const entries = unzipSync(patch.bytes);
    const keys = Object.keys(entries).sort();
    expect(keys).toHaveLength(34);
    expect(keys).toContain('manifest.sii');
    expect(keys).toContain('description.txt');
    for (let slot = 1; slot <= 32; slot++) {
      const name = `material/blocky/skin_${String(slot).padStart(2, '0')}.dds`;
      expect(keys).toContain(name);
      expect(entries[name]).toHaveLength(87536);
      expect(String.fromCharCode(...entries[name].subarray(0, 4))).toBe('DDS ');
    }
    const manifest = new TextDecoder().decode(entries['manifest.sii']);
    expect(manifest).toContain(`package_version: "${patch.packageVersion}"`);
    expect(manifest).toContain('mod_package : .latest');
    expect(manifest).not.toContain('blocky_passenger_custom_skins');
    expect(manifest).not.toContain('skin-a-classic');
    const description = new TextDecoder().decode(entries['description.txt']);
    expect(description).toContain('3840534418');
    expect(description).toContain('Blocky Passenger 1.0');
    // Stored entries (method 0), no encryption.
    const view = new DataView(patch.bytes.buffer, patch.bytes.byteOffset, patch.bytes.byteLength);
    expect(view.getUint16(8, true)).toBe(0);
    expect(patch.bytes.length).toBeLessThan(2_900_000);
  });

  it('is deterministic for equal normalized appearances regardless of upload order', async () => {
    const a = await buildPatch(await Promise.all(names.map(valid)));
    const b = await buildPatch((await Promise.all([...names].reverse().map(valid))));
    expect(b.filename).toBe(a.filename);
    expect(b.packageVersion).toBe(a.packageVersion);
    expect(b.bytes).toEqual(a.bytes);
  });

  it('changes identity when one uploaded appearance changes', async () => {
    const original = await valid(names[0]);
    const changed = { ...original, atlas: original.atlas.slice() };
    changed.atlas[(20 * 64 + 24) * 4 + 1] ^= 0x40;
    changed.digest = await sha256Hex(changed.atlas);
    const a = await buildPatch(await Promise.all(names.map(valid)));
    const b = await buildPatch([changed, await valid(names[1]), await valid(names[2])]);
    expect(b.contentId).not.toBe(a.contentId);
    expect(b.filename).not.toBe(a.filename);
  });
});
