import { ADVERSITY_ABILITY_ID } from "./npc-units";
import type { GuixuAffixId, UnitState } from "./types";

/**
 * Guixu affix parameters, modeled on the "traits" of Fantasy Westward Journey's Guixu. Affixes are fixed by the kind of
 * Guixu proof; descriptions live in `guixu-catalog.ts`.
 * All values are WEGO settings. The reference game only publishes the effect text (one source gave 20% for jibian).
 */
export { GUIXU_AFFIX_DETAILS } from "./guixu-catalog";

/** juedou (Duel): +10% per round, capped at +100%. */
export const GUIXU_DUEL_STEP_BPS = 1_000;
export const GUIXU_DUEL_CAP_BPS = 10_000;
/** ansha (Assassination): +10% per fallen ally, capped at +50%. */
export const GUIXU_ASSASSIN_STEP_BPS = 1_000;
export const GUIXU_ASSASSIN_CAP_BPS = 5_000;
/** jibian (Mutation): +10% per stage already cleared. */
export const GUIXU_MUTATION_STEP_BPS = 1_000;
/** jizhan (Fierce Battle): +5% per 10% HP lost, i.e. half the lost fraction. */
export const GUIXU_FRENZY_PER_LOST_BPS = 5_000;
/** yingbian (Adapt): +15% per round the variant persists, capped at +75%. */
export const GUIXU_MUTANT_STEP_BPS = 1_500;
export const GUIXU_MUTANT_CAP_BPS = 7_500;
/** Round count of the yingbian marker status: it counts down from here; rounds elapsed = start value - remaining + 1. */
export const GUIXU_MUTANT_STATUS_ROUNDS = 99;
/** zhiming (Fatal): rounds after a knockout during which the unit cannot be revived. */
export const GUIXU_FATAL_REVIVE_BLOCK_ROUNDS = 4;
/** lunhui (Rebirth): ghost countdown and revive HP. */
export const GUIXU_REBIRTH_ROUNDS = 3;
export const GUIXU_REBIRTH_HP_BPS = 3_000;

/** Affixes applied to player-side units; all other affixes go on enemy units. */
const PLAYER_SIDE_AFFIXES: ReadonlySet<GuixuAffixId> = new Set(["zhiming"]);

/** Enemy unit entry: writes all affixes and the cleared stage count; lunhui gives summon-type units ghost, nijing adds Jingqing Jue. */
export function withGuixuEnemyAffixes(unit: UnitState, affixes: readonly GuixuAffixId[], clearedStages: number): UnitState {
  const enemyAffixes = affixes.filter(id => !PLAYER_SIDE_AFFIXES.has(id));
  if (enemyAffixes.length === 0) return unit;
  let next: UnitState = { ...unit, guixuAffixes: [...enemyAffixes], guixuClearedStages: clearedStages };
  if (enemyAffixes.includes("nijing") && next.kind !== "system") {
    next = { ...next, abilityIds: [...new Set([...(next.abilityIds ?? []), ADVERSITY_ABILITY_ID])] } as UnitState;
  }
  if (enemyAffixes.includes("lunhui") && next.kind === "summon") {
    next = {
      ...next,
      traits: [...new Set([...next.traits.filter(trait => trait !== "summon.divineBlessing"), "summon.delayedRevive" as const])],
      revivable: true,
      ghostReviveRounds: GUIXU_REBIRTH_ROUNDS,
      ghostReviveHp: Math.max(1, Math.floor(next.baseStats.maxHp * GUIXU_REBIRTH_HP_BPS / 10_000)),
    };
  }
  return next;
}

/** Player unit entry: writes only the affixes that apply to the player side. */
export function withGuixuPlayerAffixes(unit: UnitState, affixes: readonly GuixuAffixId[]): UnitState {
  const playerAffixes = affixes.filter(id => PLAYER_SIDE_AFFIXES.has(id));
  return playerAffixes.length === 0 ? unit : { ...unit, guixuAffixes: [...playerAffixes] };
}
