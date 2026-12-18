import { zipSync } from 'fflate';
import { planPool, slotDigests } from '../pool/plan';
import { encodeDds } from '../skin/dds';
import { sha256Hex } from '../skin/hash';
import {
  SUPPORTED_BASE,
  type GeneratedPatch,
  type PatchSkinInput,
} from '../types';

const PATCH_FORMAT = 'bp-custom-skin-patch/2';
const FIXED_ZIP_TIME = new Date(2026, 0, 1, 0, 0, 0);

function slotFilename(slot: number): string {
  return `${SUPPORTED_BASE.ddsPrefix}${String(slot).padStart(2, '0')}${SUPPORTED_BASE.ddsSuffix}`;
}

function manifest(packageVersion: string, contentId: string): string {
  return [
    'SiiNunit',
    '{',
    // SCS unit names are dot-separated tokens of at most 12 characters.
    // `.latest` is the same valid package unit the shipped mod's manifest uses.
    'mod_package : .latest',
    '{',
    `\tpackage_version: "${packageVersion}"`,
    `\tdisplay_name: "Blocky Passenger Custom Skins ${contentId}"`,
    '\tauthor: "unioncyclist"',
    '\tcategory[]: "models"',
    '\tdescription_file: "description.txt"',
    '}',
    '}',
    '',
  ].join('\r\n');
}

function description(contentId: string, appearanceCount: number): string {
  return [
    `Blocky Passenger custom skin patch ${contentId}`,
    '',
    'Requires Blocky Passenger 1.0 from Steam Workshop (item 3840534418).',
    'Keep the original mod enabled. Enable this patch at a higher priority than the original.',
    'Enable only one generated custom-skin patch at a time.',
    `Custom appearances in this pool: ${appearanceCount}.`,
    'This local patch replaces the 32 base-colour texture files only. It does not include models, animations, materials or built-in skins.',
    'Disabling this patch restores the original skins. Completely exit and restart ETS2 after changing mods.',
    '',
    '方块乘客自定义皮肤补丁',
    '',
    '需要 Steam 创意工坊的 Blocky Passenger 1.0（工坊条目 3840534418）。',
    '保持原模组启用，并让这个补丁的优先级高于原模组。',
    '同一时间只启用一个生成的自定义皮肤补丁。',
    `此补丁池包含 ${appearanceCount} 种自定义外观。`,
    '这是本地补丁，只替换 32 个基础颜色贴图；不包含模型、动画、材质或内置皮肤。',
    '停用补丁即可恢复原皮肤。更改模组后请完全退出并重新启动 ETS2。',
    '',
  ].join('\r\n');
}

/**
 * Deterministic browser-side build. No original Workshop bytes are used:
 * the archive contains only our manifest, description and encoded uploads at
 * the 32 paths already owned by the installed original mod.
 */
export async function buildPatch(skins: readonly PatchSkinInput[]): Promise<GeneratedPatch> {
  if (skins.length < 1 || skins.length > SUPPORTED_BASE.slotCount) {
    throw new RangeError('Expected between 1 and 32 distinct skins');
  }
  const plan = planPool(skins.map(({ id, digest }) => ({ id, digest })));
  const orderedDigests = slotDigests(plan);
  const identity = JSON.stringify({
    format: PATCH_FORMAT,
    workshopId: SUPPORTED_BASE.workshopId,
    baseVersion: SUPPORTED_BASE.packageVersion,
    slotCount: SUPPORTED_BASE.slotCount,
    slots: orderedDigests,
  });
  const contentId = (await sha256Hex(identity)).slice(0, 12);
  const packageVersion = `bp-custom-web-1.0-${contentId}`;

  const byDigest = new Map<string, Uint8Array>();
  for (const skin of skins) {
    if (byDigest.has(skin.digest)) throw new Error('Duplicate appearance passed to the patch builder');
    byDigest.set(skin.digest, encodeDds(skin.atlas));
  }

  const entries: Record<string, [Uint8Array, { level: 0; mtime: Date }]> = {};
  entries['manifest.sii'] = [
    new TextEncoder().encode(manifest(packageVersion, contentId)),
    { level: 0, mtime: FIXED_ZIP_TIME },
  ];
  entries['description.txt'] = [
    new TextEncoder().encode(description(contentId, skins.length)),
    { level: 0, mtime: FIXED_ZIP_TIME },
  ];
  orderedDigests.forEach((digest, index) => {
    const bytes = byDigest.get(digest);
    if (!bytes) throw new Error(`No encoded texture for slot ${index + 1}`);
    entries[slotFilename(index + 1)] = [bytes, { level: 0, mtime: FIXED_ZIP_TIME }];
  });

  // BC3 data is already compressed; Store avoids wasted CPU and keeps the
  // archive structure simple enough to inspect deterministically.
  const bytes = zipSync(entries, { level: 0, mtime: FIXED_ZIP_TIME });
  const filename = `BlockyPassenger-Custom-${contentId}.scs`;
  return { bytes, filename, packageVersion, contentId, plan, appearanceCount: skins.length };
}
