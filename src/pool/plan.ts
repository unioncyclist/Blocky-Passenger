import { POOL_SLOTS, type PoolAppearance, type PoolPlan, type PoolPlanItem } from '../types';

/**
 * Allocate the 32 engine look slots as evenly as integers permit. Upload order
 * has no effect: digest ordering decides which appearances receive a remainder
 * slot. Iterating slot numbers round-robin keeps each appearance's slots spread
 * through the pool without changing any count.
 */
export function planPool(appearances: readonly PoolAppearance[]): PoolPlan {
  if (appearances.length < 1 || appearances.length > POOL_SLOTS) {
    throw new RangeError(`Expected 1 to ${POOL_SLOTS} distinct appearances`);
  }
  const seen = new Set<string>();
  for (const appearance of appearances) {
    if (!appearance.digest || seen.has(appearance.digest)) {
      throw new RangeError('Appearances must have unique, non-empty digests');
    }
    seen.add(appearance.digest);
  }

  const sorted = [...appearances].sort((a, b) =>
    a.digest < b.digest ? -1 : a.digest > b.digest ? 1 : 0,
  );
  const baseCount = Math.floor(POOL_SLOTS / sorted.length);
  const remainder = POOL_SLOTS % sorted.length;
  const counts = sorted.map((_, index) => baseCount + (index < remainder ? 1 : 0));
  const slotsById = new Map<string, number[]>();
  for (const appearance of sorted) slotsById.set(appearance.id, []);

  let nextSlot = 1;
  for (let round = 0; round < Math.ceil(POOL_SLOTS / sorted.length); round++) {
    for (let i = 0; i < sorted.length; i++) {
      if (round < counts[i]) {
        slotsById.get(sorted[i].id)!.push(nextSlot++);
      }
    }
  }
  if (nextSlot !== POOL_SLOTS + 1) throw new Error('Slot allocation did not fill 32 looks');

  const items: PoolPlanItem[] = sorted.map((appearance) => {
    const slots = slotsById.get(appearance.id)!;
    return {
      ...appearance,
      slots,
      slotCount: slots.length,
      probability: slots.length / POOL_SLOTS,
    };
  });
  return { totalSlots: POOL_SLOTS, items };
}

/** Map each 1-based slot to the digest of the appearance occupying it. */
export function slotDigests(plan: PoolPlan): string[] {
  const out = new Array<string>(plan.totalSlots);
  for (const item of plan.items) {
    for (const slot of item.slots) out[slot - 1] = item.digest;
  }
  if (out.some((digest) => !digest)) throw new Error('Pool plan has an empty slot');
  return out;
}
