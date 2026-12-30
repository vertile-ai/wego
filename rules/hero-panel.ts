import { heroStatsForRoleAtLevel, type AttributeId, type EquipmentDefinition } from "./build";
import type { SupportSkillLevels } from "./world/support-skills";
import { characterRuneContribution, type CharacterRuneState } from "./character-runes";
import { characterGuaxiangContribution, guaxiangPassiveIdsFor, type CharacterGuaxiangState } from "./guaxiang";
import { divineWeaponPassiveIds } from "./divine-weapons";
import { sectPassiveStats } from "./sect-passives";
import type { SectRole } from "./sects";
import { getSetAttributePoints } from "./sets";
import { withSpiritAttributes, type SpiritState } from "./spirits";
import { weaponEnchantmentContribution, type TemporaryWeaponEnchantment } from "./temporary-enchantment";
import type { BaseStats, SetLoadout } from "./types";

/** Hero out-of-battle panel: base build stats plus runes, guaxiang, spirits, star talents, enchantment, sect passives and treasures. */

export function addBaseStats(base: BaseStats, delta: Partial<BaseStats>): BaseStats {
  if (Object.keys(delta).length === 0) return base;
  const result = { ...base } as Record<keyof BaseStats, number | undefined>;
  for (const [key, amount] of Object.entries(delta) as Array<[keyof BaseStats, number | undefined]>) {
    if (amount !== undefined) result[key] = (result[key] ?? 0) + amount;
  }
  return result as BaseStats;
}

/** Guaxiang stats add to the rune contribution. */
export function withGuaxiangStats<T extends { stats: Partial<BaseStats> }>(runes: T, guaxiang: CharacterGuaxiangState | undefined): T {
  const stats: Record<string, number> = { ...runes.stats };
  for (const [key, amount] of Object.entries(characterGuaxiangContribution(guaxiang).stats)) stats[key] = (stats[key] ?? 0) + (amount as number);
  return { ...runes, stats: stats as Partial<BaseStats> };
}

/** Equipment passives plus the passive the worn divine weapon grants at its rank (rank 9 when omitted). */
export function withDivineWeaponPassives(passiveIds: string[], divineWeaponId: string | undefined, divineWeaponRank?: number): string[] {
  return [...passiveIds, ...divineWeaponPassiveIds(divineWeaponId, divineWeaponRank)];
}

/** Equipment passives plus the passives guaxiang grants on top of them. */
export function withGuaxiangPassives(passiveIds: string[], guaxiang: CharacterGuaxiangState | undefined): string[] {
  return [...passiveIds, ...guaxiangPassiveIdsFor(characterGuaxiangContribution(guaxiang), passiveIds)];
}

export interface HeroCombatStatsInput {
  level: number;
  role: SectRole;
  equipment: readonly EquipmentDefinition[];
  supportSkills?: Partial<SupportSkillLevels>;
  attributePoints?: Partial<Record<AttributeId, number>>;
  runes?: CharacterRuneState;
  guaxiang?: CharacterGuaxiangState;
  spirits?: SpiritState;
  /** Star talent attribute points. */
  bonusAttributes?: Partial<Record<AttributeId, number>>;
  /** Active equipment set; stat sets add attribute points before every percentage bonus. */
  setLoadout?: SetLoadout;
  weaponEnchantment?: TemporaryWeaponEnchantment;
  sectId?: string;
  sectSkillLevels: readonly number[];
  starTalentResonanceStats: Partial<BaseStats>;
  treasureBonuses?: Partial<BaseStats>;
  /** Worn divine weapon id. */
  divineWeaponId?: string;
  /** Rank of the worn divine weapon; rank 9 when omitted. */
  divineWeaponRank?: number;
  /** Clock for the temporary weapon enchantment. */
  now: number;
}

function addAttributePoints(
  base: Partial<Record<AttributeId, number>> | undefined,
  added: Partial<Record<AttributeId, number>>,
): Partial<Record<AttributeId, number>> {
  const result = { ...base };
  for (const [id, points] of Object.entries(added) as Array<[AttributeId, number]>) result[id] = (result[id] ?? 0) + points;
  return result;
}

export function heroCombatStats(input: HeroCombatStatsInput): BaseStats {
  return addBaseStats(addBaseStats(
    heroStatsForRoleAtLevel(
      input.level,
      input.role,
      input.equipment,
      input.supportSkills,
      input.attributePoints,
      withSpiritAttributes(withGuaxiangStats(characterRuneContribution(input.runes, input.level), input.guaxiang), input.spirits),
      addAttributePoints(input.bonusAttributes, getSetAttributePoints(input.setLoadout, input.level)),
      weaponEnchantmentContribution(input.weaponEnchantment, input.now).stats,
      sectPassiveStats(input.sectId, input.sectSkillLevels),
      input.divineWeaponId,
      input.divineWeaponRank,
    ),
    input.starTalentResonanceStats,
  ), input.treasureBonuses ?? {});
}
