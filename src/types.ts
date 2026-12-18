export const MAX_FILES = 32;
export const MAX_FILE_BYTES = 1024 * 1024;
export const POOL_SLOTS = 32;

/** The only Workshop release this web tool is allowed to target until re-tested. */
export const SUPPORTED_BASE = Object.freeze({
  workshopId: '3840534418',
  packageVersion: '1.0',
  slotCount: 32,
  ddsPrefix: 'material/blocky/skin_',
  ddsSuffix: '.dds',
});

export type SkinIssueCode =
  | 'not-png'
  | 'animated-png'
  | 'unsupported-png'
  | 'invalid-png'
  | 'dimensions'
  | 'incomplete-arms'
  | 'transparent-base'
  | 'file-too-large';

export interface SkinIssue {
  code: SkinIssueCode;
  width?: number;
  height?: number;
}

export interface NormalizedSkin {
  atlas: Uint8Array;
  /** SHA-256 of the normalized 64 x 64 base-layer atlas. */
  digest: string;
  profile: 'legacy32' | 'classic64' | 'slim64';
  upgradedLegacy: boolean;
  ignoredOutsideBase: boolean;
}

export type SkinInspection =
  | { ok: true; skin: NormalizedSkin }
  | { ok: false; issue: SkinIssue };

export interface PoolAppearance {
  id: string;
  digest: string;
}

export interface PoolPlanItem extends PoolAppearance {
  /** 1-based replacement slots: 1 maps to skin_01.dds. */
  slots: number[];
  slotCount: number;
  probability: number;
}

export interface PoolPlan {
  totalSlots: number;
  items: PoolPlanItem[];
}

export interface PatchSkinInput extends PoolAppearance {
  /** Normalized 64 x 64 RGBA base-layer atlas. */
  atlas: Uint8Array;
}

export interface GeneratedPatch {
  bytes: Uint8Array;
  filename: string;
  packageVersion: string;
  contentId: string;
  plan: PoolPlan;
  appearanceCount: number;
}

export interface InspectFileInput {
  id: string;
  bytes: Uint8Array;
}

export type WorkerRequest =
  | { type: 'inspect'; requestId: string; files: InspectFileInput[] }
  | {
      type: 'generate';
      requestId: string;
      skins: PatchSkinInput[];
    };

export type WorkerResponse =
  | {
      type: 'inspected';
      requestId: string;
      results: Array<{ id: string; inspection: SkinInspection }>;
    }
  | {
      type: 'generated';
      requestId: string;
      patch: GeneratedPatch;
    }
  | {
      type: 'error';
      requestId: string;
      message: string;
    };
