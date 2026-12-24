import { pickUniform } from "./draws";

/**
 * Tiered reward pools. Every prize has a hidden value; a prize goes into every tier whose value range contains it
 * (bounds inclusive, so overlapping ranges put a prize in two tiers). A draw first picks uniformly among the tier's
 * slots, where all prizes of one group share a single slot, then uniformly within the group. An activity names a base
 * tier and floats it by a weighted step table, capped at a highest tier.
 *
 * The game supplies the prizes, values, ranges, groups, float table and caps.
 */
export interface TierRange {
  min: number;
  max: number;
}

export interface RewardPoolEntryBase {
  value: number;
  /** Prizes with the same group share one draw slot. */
  group?: string;
}

/**
 * Builds a pool per tier from the entries whose value falls in the tier's range, then appends that tier's `fill`
 * entry, if any (for example silver to even out a tier with an odd number of slots; it never crosses tiers by value).
 */
export function createRewardPools<Tier extends number, Entry extends RewardPoolEntryBase>(options: {
  tiers: readonly Tier[];
  ranges: Readonly<Record<Tier, TierRange>>;
  entries: readonly Entry[];
  fill?: Partial<Record<Tier, Entry>>;
}) {
  const pools = Object.fromEntries(options.tiers.map(tier => {
    const { min, max } = options.ranges[tier];
    const fill = options.fill?.[tier];
    return [tier, [
      ...options.entries.filter(entry => entry.value >= min && entry.value <= max),
      ...(fill === undefined ? [] : [fill]),
    ]];
  })) as unknown as Record<Tier, readonly Entry[]>;

  const slots = new Map(options.tiers.map(tier => {
    const tierSlots: (Entry | Entry[])[] = [];
    const groups = new Map<string, Entry[]>();
    for (const entry of pools[tier]) {
      if (!entry.group) {
        tierSlots.push(entry);
        continue;
      }
      let members = groups.get(entry.group);
      if (!members) {
        members = [];
        groups.set(entry.group, members);
        tierSlots.push(members);
      }
      members.push(entry);
    }
    return [tier, tierSlots];
  }));

  return {
    pool: (tier: Tier): readonly Entry[] => pools[tier],
    /** Uniform over slots (one per group), then uniform within the group. */
    draw(tier: Tier, random: () => number): Entry {
      const tierSlots = slots.get(tier)!;
      if (tierSlots.length === 0) throw new Error(`第${tier}档奖池没有物品。`);
      const slot = pickUniform(tierSlots, random);
      return Array.isArray(slot) ? pickUniform(slot, random) : slot;
    },
  };
}

/** Tiers whose range contains `value`, in the order given. */
export function tiersContaining<Tier extends number>(value: number, tiers: readonly Tier[], ranges: Readonly<Record<Tier, TierRange>>): Tier[] {
  return tiers.filter(tier => value >= ranges[tier].min && value <= ranges[tier].max);
}

/** One row of a float table: move `step` tiers with probability `weight`; weights add up to 1. */
export interface TierFloat {
  step: number;
  weight: number;
}

/** Moves a tier by `step`, never below tier 1 and never above `cap`. */
export function shiftTier<Tier extends number>(base: Tier, step: number, cap: Tier): Tier {
  return Math.max(1, Math.min(cap, base + step)) as Tier;
}

/** Draws the tier for one prize: one roll walks the float table; a roll past the table uses its last row. */
export function floatTier<Tier extends number>(base: Tier, random: () => number, floats: readonly TierFloat[], cap: Tier): Tier {
  let roll = random();
  const float = floats.find(({ weight }) => (roll -= weight) < 0) ?? floats[floats.length - 1]!;
  return shiftTier(base, float.step, cap);
}

/** Every tier a base tier can float to. */
export function floatedTiers<Tier extends number>(base: Tier, floats: readonly TierFloat[], cap: Tier): Tier[] {
  return [...new Set(floats.map(({ step }) => shiftTier(base, step, cap)))];
}

/**
 * A jackpot check made before the normal draw. One roll is compared with the cumulative chances in order; the first
 * prize it falls under is won and its `win` may draw further. Returns undefined when no jackpot hits.
 */
export function rollJackpot<Result>(random: () => number, prizes: readonly { chance: number; win: (random: () => number) => Result }[]): Result | undefined {
  const roll = random();
  let threshold = 0;
  for (const prize of prizes) {
    threshold += prize.chance;
    if (roll < threshold) return prize.win(random);
  }
  return undefined;
}
