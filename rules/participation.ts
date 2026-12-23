import type { BattleState } from "./types";

/**
 * Participation: a unit participates if it is **on the field in the final round**, dead or alive.
 *
 * Note that `condition` cannot tell whether a unit is still on the field: a summon's `exited`
 * is the **defeated** state (lethal damage moves it straight to exited and countsAsDefeated is
 * true), and per the spec a defeated summon still participates. A summon called in during battle
 * replaces the old unit in its slot, so the unit left in the slot is the one on the field at the
 * end; summon experience goes to that summon itself (`summonIds`), not to the hero's starting
 * summon. Nascent spirits are awarded separately, by whether they entered the field this battle.
 */

/** Unit ids of our heroes in the scenario, in team slot order. */
const HERO_UNIT_IDS = [
  "ours-seal",
  "ours-support",
  "ours-physical-a",
  "ours-physical-b",
  "ours-magic",
] as const;

/** Unit ids of our summons in the scenario. */
const SUMMON_UNIT_IDS = [
  "ours-summon-a",
  "ours-summon-b",
  "ours-summon-c",
  "ours-summon-d",
  "ours-summon-ghost",
] as const;

export interface BattleParticipation {
  /** Slot indexes of our heroes still on the field in the final round. */
  heroSlots: number[];
  /** Save ids of our summons on the field in the final round; summons not owned by this account, such as temporary partners, have no save and are not listed. */
  summonIds: string[];
  /** Save ids of our nascent spirits that entered the field this battle, filled in from the battle snapshot; a replaced nascent spirit still counts as having appeared. */
  nascentSpiritIds?: string[];
}

export function resolveParticipation(state: BattleState): BattleParticipation {
  const heroSlots: number[] = [];
  HERO_UNIT_IDS.forEach((unitId, slot) => {
    const unit = state.units[unitId];
    if (unit && unit.kind === "hero") {
      heroSlots.push(slot);
    }
  });

  const summonIds = SUMMON_UNIT_IDS.flatMap((unitId) => {
    const unit = state.units[unitId];
    return unit && unit.kind === "summon" && unit.collectionSummonId ? [unit.collectionSummonId] : [];
  });

  return { heroSlots, summonIds };
}
