import type { PlayerRealm } from "./experience-curve";
import { NATIVE_WILD_SPECIES } from "../native-wild-species";
import { MHXY_WILD_SPECIES } from "../mhxy-wild-species";
import { equipmentCatalog, highestEquipmentLevelForLevel } from "../equipment-catalog";
import type { EquipmentDefinition } from "../build";
import type { SummonAptitudeRanges } from "../summon-rules";
import type { SummonSkillId } from "../summon-skill-catalog";
import { getWildSpeciesConfig } from "../config-loader";

/** Monster count range (inclusive) for wild battles by number of fielded heroes, index is hero count minus one; shared by hidden encounters and the visible Fengyao and Xiangyao encounters. */
const WILD_ENEMY_COUNT_BY_PARTY: ReadonlyArray<readonly [number, number]> = [[1, 3], [3, 4], [4, 6], [6, 8], [7, 10]];

export function rollWildEnemyCount(partySize: number, random: () => number): number {
  const [minimum, maximum] = WILD_ENEMY_COUNT_BY_PARTY[Math.min(Math.max(partySize, 1), WILD_ENEMY_COUNT_BY_PARTY.length) - 1]!;
  return minimum + Math.floor(random() * (maximum - minimum + 1));
}

export interface WildSpecies {
  id: string;
  name: string;
  modelId: string;
  carryLevel: number;
  /** Carry realm: summons on an ascended tier require the player to be ascended (tribulation passed also counts); non-ascended tiers of the same carry level leave it empty. */
  requiredRealm?: PlayerRealm;
  role?: "spell";
  skillIds: readonly SummonSkillId[];
  guaranteedSkillIds?: readonly SummonSkillId[];
  variantSkillIds?: readonly SummonSkillId[];
  /** When omitted, the generic wild aptitudes apply: normal 1300, variant 1404. */
  aptitudes?: { normal: WildSpeciesAptitudes; variant: WildSpeciesAptitudes };
  aptitudeRanges?: { normal: SummonAptitudeRanges; variant?: SummonAptitudeRanges };
}

export interface WildSpeciesAptitudes {
  attack: number;
  defense: number;
  health: number;
  magic: number;
  speed: number;
}

/** Monster species are grouped into bay, forest, mountain road, demon realm and graveyard. */
export const WILD_SPECIES: Record<string, WildSpecies> = {
  // `species` of wild-species.yaml first, in order; `nativeSpecies` entries only reserve their position.
  ...Object.fromEntries(Object.entries(getWildSpeciesConfig().species)
    .map(([id, entry]) => [id, entry === "nativeSpecies" ? NATIVE_WILD_SPECIES[id]! : entry as WildSpecies])),
  ...NATIVE_WILD_SPECIES,
  ...MHXY_WILD_SPECIES,
};

export interface WildMapDefinition {
  mapId: string;
  minLevel: number;
  maxLevel: number;
  speciesIds: readonly string[];
}


/**
 * Individual level of a wild form: based on the scene level range, narrowed by carry level to [carry level - 10, carry level];
 * when the carry level is far below the scene minimum, the whole scene range is used. Two uniform draws in the range are averaged, so middle levels are more common.
 */
export function rollWildLevel(definition: Pick<WildMapDefinition, "minLevel" | "maxLevel">, carryLevel: number, random: () => number): number {
  const narrowed = carryLevel >= definition.minLevel;
  const high = narrowed ? Math.min(definition.maxLevel, carryLevel) : definition.maxLevel;
  const low = narrowed ? Math.min(high, Math.max(definition.minLevel, carryLevel - 10)) : definition.minLevel;
  return low + Math.min(high - low, Math.floor((random() + random()) / 2 * (high - low + 1)));
}


/** Chance of dropping Sheyao incense or Dongming grass (one of the two) after a hidden encounter win; no silver drops. */
export const WILD_INCENSE_DROP_CHANCE = 1 / 15;
/** Tier-2 medicine drops only from hidden encounters: one independent roll per win, dropping one at random. */
export const WILD_SECOND_TIER_DROP_CHANCE = 0.05;

/** Returns the consumables dropped by this hidden encounter win, at most two: one Sheyao incense or Dongming grass, and one tier-2 medicine. */
export function rollWildDrops(random: () => number, medicineIds: readonly string[]): string[] {
  const drops: string[] = [];
  if (random() < WILD_INCENSE_DROP_CHANCE) drops.push(random() < 0.5 ? "demon_repelling_incense" : "dongming_herb");
  if (random() < WILD_SECOND_TIER_DROP_CHANCE) drops.push(medicineIds[Math.floor(random() * medicineIds.length)]!);
  return drops;
}

/** One independent roll per hidden encounter win, at most one; does not affect the existing consumable drops. Scene levels above the top equipment band drop the top band. */
export const WILD_RING_DROP_CHANCE = 0.05;

export function rollWildRingEquipment(sceneLevel: number, random: () => number, instanceId: () => string): EquipmentDefinition | undefined {
  if (random() >= WILD_RING_DROP_CHANCE) return undefined;
  const { requiredLevel } = highestEquipmentLevelForLevel(sceneLevel);
  const pool = equipmentCatalog.filter(entry => entry.definition.requiredLevel === requiredLevel);
  const entry = pool[Math.floor(random() * pool.length)]!;
  return { id: `${entry.definition.id}__${instanceId()}`, baseEquipmentId: entry.definition.id,
    label: entry.label, slot: entry.definition.slot, requiredLevel, source: "wild-ring", identified: false,
    enhanced: false, statModifiers: {}, passiveIds: [], gems: [] };
}
