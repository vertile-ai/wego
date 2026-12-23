import { BALANCE_REFERENCE_LEVEL } from "./world/experience-curve";
import { FREE_ATTRIBUTE_POINTS_PER_LEVEL } from "./build";

/**
 * Fortune: the sixth base attribute; it only amplifies "chances that favor yourself" and never touches damage rolls (critical, berserk, pursuit, ...).
 *
 * - It starts at 20 at level 0 like the other five; the starting 20 has no effect, so the battle side only tracks effective fortune = fortune - 20,
 *   i.e. the free points added to fortune. Fortune gets no automatic +1 per level; every point is taken from attack, defense, HP or speed.
 * - Effective fortune first goes through a diminishing curve to give strength g in [0, 1]: the first 100 points give half the effect,
 *   and the last 200 points add only about 15% more, so all-in fortune is possible but a very poor build.
 * - g is then turned into a bonus for three roll categories; at full fortune (495 points):
 *   survival chances double; dodge and acquisition each gain 20 percentage points.
 */
export const MAX_FORTUNE_POINTS = BALANCE_REFERENCE_LEVEL * FREE_ATTRIBUTE_POINTS_PER_LEVEL;
/** Curvature of the curve: g is about 2/3 when effective fortune equals it. */
const FORTUNE_CURVE_POINTS = 165;
const BASIS_POINTS = 10_000;

/** Survival (fortitude, divine blessing, summon divine blessing): chance x (1 + g), doubled at full fortune. */
const SURVIVAL_MAX_BONUS_BPS = 10_000;
/** Dodge: +20 percentage points at full fortune. */
const DODGE_MAX_BONUS_BPS = 2_000;
/** Acquisition (forge passive and divine skill slots): +20 percentage points at full fortune. */
const ACQUISITION_MAX_BONUS_BPS = 2_000;

/** Fortune strength g, in basis points. */
export function fortuneStrengthBps(fortune: number | undefined): number {
  const points = Math.min(MAX_FORTUNE_POINTS, Math.max(0, Math.floor(fortune ?? 0)));
  return Math.floor(
    points * (MAX_FORTUNE_POINTS + FORTUNE_CURVE_POINTS) * BASIS_POINTS
      / (MAX_FORTUNE_POINTS * (points + FORTUNE_CURVE_POINTS)),
  );
}

export function fortuneSurvivalChanceBps(baseChanceBps: number, fortune: number | undefined): number {
  const bonusBps = Math.floor(SURVIVAL_MAX_BONUS_BPS * fortuneStrengthBps(fortune) / BASIS_POINTS);
  return Math.min(BASIS_POINTS, Math.floor(baseChanceBps * (BASIS_POINTS + bonusBps) / BASIS_POINTS));
}

export function fortuneDodgeBonusBps(fortune: number | undefined): number {
  return Math.floor(DODGE_MAX_BONUS_BPS * fortuneStrengthBps(fortune) / BASIS_POINTS);
}

/** Slots with a base chance of 0 never appear from nothing. */
export function fortuneAcquisitionChanceBps(baseChanceBps: number, fortune: number | undefined): number {
  if (baseChanceBps <= 0) return 0;
  const bonusBps = Math.floor(ACQUISITION_MAX_BONUS_BPS * fortuneStrengthBps(fortune) / BASIS_POINTS);
  return Math.min(BASIS_POINTS, baseChanceBps + bonusBps);
}
