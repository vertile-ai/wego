import type { EquipmentSlot } from "./build";
import { DEFAULT_AFFIX_CHANCE_BPS } from "./equipment-affixes";
import { equipmentPassiveList } from "./equipment-passives";
import type { EquipmentForgeProfile, IndependentPassive } from "./forge";
import type { WeightedOption } from "./probability";
import { rageAbilityIds } from "./rage-abilities";

/**
 * Candidate pools for forging. `forgeEquipment()` only draws with the given chances and weights;
 * the pools are Ruleset data, not knowledge of the forge itself, and this file is that data.
 *
 * The chances follow the documented model shape (Bernoulli plus weighted categorical); the values
 * are a WEGO setting and do not copy the reference game's chance table.
 */

export const DEFAULT_EQUIPMENT_FORGE_PROFILE: EquipmentForgeProfile = {
  rageAbilityChanceBps: 1_600,
  // WEGO setting: the first and second passive chances are doubled, and so is every chance from the third on.
  firstPassiveChanceBps: 4_000,
  secondPassiveChanceBps: 3_000,
  thirdPassiveChanceBps: 2_000,
  laterPassiveDecayBps: 8_000,
  affixChanceBps: DEFAULT_AFFIX_CHANCE_BPS,
};

/** Passives with battle behavior weigh more; the metadata-only ones (yonggu, qizhen) can still roll but take no part in battle. */
const INERT_PASSIVE_WEIGHT = 1;
const ACTIVE_PASSIVE_WEIGHT = 4;

export function passivePoolForSlot(slot: EquipmentSlot): WeightedOption<string>[] {
  return equipmentPassiveList
    .filter((passive) => passive.slots.includes(slot))
    .map((passive) => ({
      value: passive.id,
      weight: passive.inert === undefined ? ACTIVE_PASSIVE_WEIGHT : INERT_PASSIVE_WEIGHT,
    }));
}

/** The two parts forging uses: a weighted passive candidate pool, and passives rolled independently each time (yichengzhang, jiangxin, jianyi, wujibie). */
export function forgePassivePools(slot: EquipmentSlot): { weighted: WeightedOption<string>[]; independent: IndependentPassive[] } {
  const independent = new Map(equipmentPassiveList.filter(passive => passive.forgeChanceBps !== undefined && passive.slots.includes(slot))
    .map(passive => [passive.id as string, passive.forgeChanceBps!]));
  return {
    weighted: passivePoolForSlot(slot).filter(option => !independent.has(option.value)),
    // Rarer passives roll first, so a mutually exclusive pair resolves to the rarer one.
    independent: [...independent].map(([value, chanceBps]) => ({ value, chanceBps })).sort((a, b) => a.chanceBps - b.chanceBps),
  };
}

/** Mutually exclusive passive table, used by the forge to drop conflicting candidates while drawing one by one. */
export function passiveConflicts(): Record<string, readonly string[]> {
  return Object.fromEntries(equipmentPassiveList
    .filter((passive) => passive.conflictsWith !== undefined)
    .map((passive) => [passive.id, passive.conflictsWith!]));
}

/** Rage abilities are open to all six slots, as section 2 of the reference catalog states. */
export function rageAbilityPool(): WeightedOption<string>[] {
  return rageAbilityIds.map((abilityId) => ({ value: abilityId, weight: 1 }));
}
