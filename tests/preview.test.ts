import { describe, expect, it } from 'vitest';
import {
  PREVIEW_MODEL,
  previewPlaneSize,
  type PreviewBlock,
} from '../src/preview';

const faceNames = ['front', 'back', 'right', 'left', 'top', 'bottom'] as const;

describe('block-character preview geometry', () => {
  it.each(PREVIEW_MODEL.map((block) => [block] as const))(
    'uses real box-face dimensions for a %# block',
    (block: PreviewBlock) => {
      for (const face of faceNames) {
        const plane = previewPlaneSize(block.width, block.height, block.depth, face);
        if (face === 'top' || face === 'bottom') {
          expect(plane).toEqual({ width: block.width, height: block.depth });
        } else if (face === 'left' || face === 'right') {
          expect(plane).toEqual({ width: block.depth, height: block.height });
        } else {
          expect(plane).toEqual({ width: block.width, height: block.height });
        }
        expect(plane.width).toBeGreaterThan(0);
        expect(plane.height).toBeGreaterThan(0);
      }
    },
  );

  it('keeps neck and crotch caps flush with torso depth instead of using torso height', () => {
    const torso = PREVIEW_MODEL.find((block) => block.width === 8 && block.height === 12);
    expect(torso).toBeDefined();
    if (!torso) return;
    expect(previewPlaneSize(torso.width, torso.height, torso.depth, 'top').height).toBe(4);
    expect(previewPlaneSize(torso.width, torso.height, torso.depth, 'bottom').height).toBe(4);
    expect(previewPlaneSize(torso.width, torso.height, torso.depth, 'top').height).not.toBe(12);
  });
});
