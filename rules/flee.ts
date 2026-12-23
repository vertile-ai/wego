import type { UnitState } from "./types";

/** Automatic low-HP fleeing starts below half HP. */
export const LOW_HP_FLEE_THRESHOLD_BPS = 5_000;
/** Highest automatic flee trigger chance, reached at 1 HP. */
export const MAX_LOW_HP_FLEE_CHANCE_BPS = 3_000;
/** Range from which each flee attempt draws its success rate. */
export const FLEE_SUCCESS_RATE_MIN_BPS = 7_000;
export const FLEE_SUCCESS_RATE_MAX_BPS = 9_000;

/**
 * Computes a summon's automatic low-HP flee trigger chance.
 * 0 at half HP or above; below half HP it grows along the set quadratic curve and reaches 30% at 1 HP.
 */
export function lowHpFleeChanceBps(hp: number, maxHp: number): number {
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0) {
    return 0;
  }

  const currentHp = Math.max(0, Math.min(maxHp, Math.floor(hp)));
  const halfHp = maxHp / 2;
  if (currentHp < 1 || currentHp >= halfHp || halfHp <= 1) {
    return 0;
  }

  const numerator = halfHp - currentHp;
  const denominator = halfHp - 1;
  const chance = Math.round(
    MAX_LOW_HP_FLEE_CHANCE_BPS * numerator * numerator / denominator / denominator,
  );
  return Math.max(0, Math.min(MAX_LOW_HP_FLEE_CHANCE_BPS, chance));
}

/**
 * Whether a unit can flee. Divine beasts and summons with bravery or advanced bravery never flee.
 */
export function canUnitFlee(state: UnitState): boolean {
  if (state.kind === "hero") {
    return true;
  }
  if (state.kind !== "summon") {
    return false;
  }
  return !state.traits.includes("summon.divineBeast")
    && !state.skillIds?.some(id => id === "bravery" || id === "advanced-bravery" || id === "defiant-pride")
    && !state.statuses.some(status => status.statusId === "petCommand");
}

/** Maps one uniform basis-point roll to 70%-90% (both ends inclusive). */
export function fleeSuccessRateBps(rollBps: number): number {
  const boundedRoll = Math.max(0, Math.min(9_999, Math.floor(rollBps)));
  return FLEE_SUCCESS_RATE_MIN_BPS + Math.round(
    (FLEE_SUCCESS_RATE_MAX_BPS - FLEE_SUCCESS_RATE_MIN_BPS) * boundedRoll / 9_999,
  );
}
