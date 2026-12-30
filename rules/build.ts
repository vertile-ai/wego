import { assertEquipmentAffix, equipmentAffixModifiers, equipmentAffixActivations, type EquipmentAffix } from "./equipment-affixes";
import {
  equipmentPassivePanelContribution,
  getEquipmentPassive,
  isEquipmentPassiveId,
  passiveFitsSlot,
} from "./equipment-passives";
import { divineWeaponPanelContribution } from "./divine-weapons";
import type { SectRole } from "./sects";
import { BALANCE_REFERENCE_LEVEL, MAX_LEVEL, MIN_LEVEL } from "./world/experience-curve";
import { MEDITATION_LEVEL_LEAD, supportSkillMaxMp, supportSkillMultipliersBps, type SupportSkillLevels } from "./world/support-skills";
import { npcPhysicalDodge, npcPhysicalHit } from "./rules";
import type { BaseStats } from "./types";
import {
  equipmentGemModifiers,
  validateEquipmentGems,
  type EquipmentGem,
  type EquipmentGemProgress,
} from "./equipment-gems";
import { PlayerError } from "../player-error";

export type AttributeId = "vitality" | "strength" | "intellect" | "guard" | "agility" | "fortune";
export type EquipmentSlot = "weapon" | "headwear" | "armor" | "necklace" | "belt" | "boots";
/** Equipment can add the five attribute points or max mana; fortune is not an equipment bonus. */
export type EquipmentAttributeId = Exclude<AttributeId, "fortune"> | "maxMp";

export type EquipmentAttributeBonuses = Partial<Record<EquipmentAttributeId, number>>;

/**
 * One point of green-text mana equals ten max mana. Saves and APIs store green-text mana as the actual mana
 * value (e.g. -230); the ratio is only used when forging point rolls and attribute conversion work in points.
 */
export const GREEN_MAGIC_PER_POINT = 10;

const EQUIPMENT_ATTRIBUTE_IDS: readonly EquipmentAttributeId[] = [
  "vitality", "strength", "intellect", "guard", "agility", "maxMp",
];

export interface EquipmentDefinition {
  id: string;
  /** Ring equipment dropped by system random encounters; unidentified, it has no attributes and cannot be worn. */
  source?: "wild-ring";
  identified?: boolean;
  slot: EquipmentSlot;
  requiredLevel: number;
  statModifiers: Partial<BaseStats>;
  /** Displayed value of base attributes after the current balance rules. */
  effectiveStatModifiers?: Partial<BaseStats>;
  /** Catalog base ID; a forged item may receive a separate instance ID. */
  baseEquipmentId?: string;
  /** Project-owned label for the character equipment panel. */
  label?: string;
  /** Whether this came from enhanced craft; blank catalog items omit it. */
  enhanced?: boolean;
  /** Signed five-dimensional points carried by ordinary and enhanced crafts. */
  additionalAttributes?: EquipmentAttributeBonuses;
  /** Guaranteed extra attribute from enhanced craft; at most one key. */
  enhancementAttribute?: EquipmentAttributeBonuses;
  /** Installed gems, retained in rank order. */
  gems?: readonly EquipmentGem[];
  /** Level-one gems inlaid toward the next, not yet completed rank. */
  gemProgress?: EquipmentGemProgress;
  /** Equipment passive IDs, without duplicates. */
  passiveIds?: string[];
  /** Equipment rage ability ID. An item may carry at most one. */
  rageAbilityId?: string;
  /** Secondary attributes; refining produces two or three lines sharing one starlight-stone level. */
  affix?: EquipmentAffix;
  /** Temporary weapon enchantment; base attributes, gems and permanent affixes stay separate. */
  temporaryEnchantment?: import("./temporary-enchantment").TemporaryWeaponEnchantment;
}

export interface CharacterBuild {
  runes?: { attributes: Partial<Record<AttributeId, number>>; stats: Partial<BaseStats> };
  transformationAttributes?: Partial<Record<AttributeId, number>>;
  temporaryEnchantmentStats?: Partial<BaseStats>;
  /** Flat bonuses from sect skill passives; like attribute points, they do not take part in converting physical attack to magic attack. */
  sectPassiveStats?: Partial<BaseStats>;
  level: number;
  baseStats: BaseStats;
  attributePoints: Partial<Record<AttributeId, number>>;
  equipment: readonly EquipmentDefinition[];
  /** The two life support skill levels; like equipment, out-of-battle growth folded into the panel. */
  supportSkills?: Partial<SupportSkillLevels>;
  /** Worn divine weapon; its panel traits fold in with the equipment passives below. */
  divineWeaponId?: string;
  /** Rank of the worn divine weapon; rank 9 when omitted. */
  divineWeaponRank?: number;
}

/** Each level grants five free points; each of the five attributes also gains one automatic point per level. */
export const FREE_ATTRIBUTE_POINTS_PER_LEVEL = 5;
/** The six hero attributes (fortune included) start at 20 each; HP, attack, defense, spirit and speed all come from attribute points, with no hidden base value. */
export const HERO_BIRTH_ATTRIBUTE_POINTS = 20;

/** Total free points allocatable up to a given level (level 99 = 495 points, level 119 = 595 points). */
export function freeAttributePointsAtLevel(level: number): number {
  const clampedLevel = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.floor(level)));
  return clampedLevel * FREE_ATTRIBUTE_POINTS_PER_LEVEL;
}

/** Gain per point of each of the five hero attributes; starting, automatic, free and equipment points share this table. */
const attributeModifiers: Record<AttributeId, Partial<BaseStats>> = {
  vitality: { maxHp: 5, speed: 0.1, spiritualPower: 0.1 },
  strength: { physicalAttack: 0.7, speed: 0.1, spiritualPower: 0.4, physicalHit: 2 },
  intellect: { spiritualPower: 0.7 },
  guard: { physicalDefense: 1.5, speed: 0.1, spiritualPower: 0.1 },
  agility: { speed: 0.7, physicalDodge: 1 },
  // Fortune adds no panel number and only records effective points; conversion to chance bonuses is in fortune.ts.
  fortune: { fortune: 1 },
};

/** Only weapon attack, including its gems and enchantment, contributes to spell attack. */
export const PHYSICAL_ATTACK_PER_MAGIC_ATTACK = 4;

export function magicAttackFromPhysicalAttack(physicalAttack: number): number {
  return Math.floor(Math.max(0, physicalAttack) / PHYSICAL_ATTACK_PER_MAGIC_ATTACK);
}

export function withPhysicalAttack<T extends BaseStats>(stats: T, physicalAttack: number): T {
  return { ...stats, physicalAttack: Math.max(0, physicalAttack) };
}

/** Agility coefficient of the existing separate fixed-damage bonus; does not replace the speed gain in the five-attribute table. */
export const AGILITY_FIXED_DAMAGE_BPS = 7_000;

/** Wear-level reduction from the simple divine power. */
export const EASY_WEAR_LEVEL_REDUCTION = 5;

/** Actual wear level: no-level items can be worn at any level; simple items are five levels below the equipment level. */
export function equipmentWearLevel(equipment: Pick<EquipmentDefinition, "requiredLevel" | "passiveIds">): number {
  if (equipment.passiveIds?.includes("no_level")) return 0;
  if (equipment.passiveIds?.includes("easy_wear")) return Math.max(0, equipment.requiredLevel - EASY_WEAR_LEVEL_REDUCTION);
  return equipment.requiredLevel;
}

export function equipmentBaseModifiers(equipment: Pick<EquipmentDefinition, "slot" | "statModifiers">): Partial<BaseStats> {
  return { ...equipment.statModifiers };
}

export function deriveBuildStats(build: CharacterBuild): BaseStats {
  validateBuild(build);

  const stats = { ...build.baseStats };
  let weaponAttack = build.temporaryEnchantmentStats?.physicalAttack ?? 0;
  const points: Partial<Record<AttributeId, number>> = { ...build.attributePoints };

  for (const equipment of build.equipment) {
    if (equipment.identified === false) throw new PlayerError("未鉴定装备不能穿戴，请先找鉴定师鉴定。");
    const base = equipmentBaseModifiers(equipment);
    applyModifiers(stats, base);
    if (equipment.slot === "weapon") weaponAttack += base.physicalAttack ?? 0;
    for (const bonuses of [equipment.additionalAttributes, equipment.enhancementAttribute]) {
      for (const [id, amount] of Object.entries(bonuses ?? {}) as Array<[EquipmentAttributeId, number]>) {
        if (id === "maxMp") stats.maxMp += amount;
        else points[id] = (points[id] ?? 0) + amount;
      }
    }
    for (const modifier of equipmentGemModifiers(equipment.gems, equipment.requiredLevel, equipment.passiveIds)) {
      applyModifiers(stats, modifier);
      if (equipment.slot === "weapon") weaponAttack += modifier.physicalAttack ?? 0;
    }
    // Affixes are flat additions like base attributes, so percentage divine powers such as "strong" also scale them.
  }

  for (const line of equipmentAffixActivations(build.equipment)) {
    if (line.active) applyModifiers(stats, equipmentAffixModifiers(line));
  }
  applyAttributeBonuses(stats, points);
  applyModifiers(stats, build.runes?.stats ?? {});
  applyModifiers(stats, build.sectPassiveStats ?? {});
  applyAttributeBonuses(stats, build.runes?.attributes);
  applyAttributeBonuses(stats, build.transformationAttributes);
  // HP enchantment is scaled by body strengthening; attack enchantment takes part in the final four-to-one magic attack conversion.
  applyModifiers(stats, build.temporaryEnchantmentStats ?? {});

  // The fixed-damage mechanic keeps the agility bonuses from free points, equipment, rune stones and transformation separately, not mixed into the basic five-attribute conversion.
  const agility = (build.attributePoints.agility ?? 0) + (build.runes?.attributes.agility ?? 0) + (build.transformationAttributes?.agility ?? 0) + build.equipment.reduce(
    (total, equipment) => total
      + (equipment.additionalAttributes?.agility ?? 0)
      + (equipment.enhancementAttribute?.agility ?? 0),
    0,
  );
  const agilityFixedDamage = Math.floor(agility * AGILITY_FIXED_DAMAGE_BPS / 10_000);
  if (agilityFixedDamage > 0) {
    stats.fixedDamage = (stats.fixedDamage ?? 0) + agilityFixedDamage;
  }

  // Life support skills are the fourth out-of-battle source: meditation adds fixed max mana; the body strengthening percentage is applied below with the other HP percentages.
  stats.maxMp += supportSkillMaxMp(build.supportSkills);

  // The pure-attribute parts of divine powers are also folded into the panel out of battle: the battle side only sees a larger number
  // and does not need to know that names like "crit", "strong" or "swift" exist.
  const passiveIds = build.equipment.flatMap((equipment) => equipment.passiveIds ?? []);
  const passiveContribution = equipmentPassivePanelContribution(passiveIds);
  applyModifiers(stats, passiveContribution.stats);
  // Divine weapon panel traits: flat stats beside the passive stats, percentages summed with "swiftness" / "vitality" on the same base.
  const divineContribution = divineWeaponPanelContribution(build.divineWeaponId, build.divineWeaponRank);
  applyModifiers(stats, divineContribution.stats);
  // Body strengthening, the "strong" passive and the divine weapon add their HP percentages together on base HP; they do not multiply each other.
  const multipliersBps: Partial<Record<"maxHp" | "speed", number>> = { ...passiveContribution.multipliersBps };
  for (const source of [divineContribution.multipliersBps, supportSkillMultipliersBps(build.supportSkills)]) {
    for (const [stat, bonusBps] of Object.entries(source) as Array<["maxHp" | "speed", number]>) {
      multipliersBps[stat] = (multipliersBps[stat] ?? 0) + bonusBps;
    }
  }
  // Base HP: everything before the percentage bonuses. Transformation cards take their HP percentage from this value.
  stats.baseMaxHp = Math.floor(stats.maxHp);
  for (const [stat, bonusBps] of Object.entries(multipliersBps) as Array<[
    "maxHp" | "speed",
    number | undefined,
  ]>) {
    if (bonusBps === undefined || bonusBps === 0) continue;
    stats[stat] = stats[stat] * (10_000 + bonusBps) / 10_000;
  }

  // Keep each source's fractions through the sums and percentage bonuses; round the final panel only once.
  for (const stat of ["maxHp", "maxMp", "physicalAttack", "physicalDefense", "magicAttack", "magicDefense", "spiritualPower", "speed"] as const) {
    if (stats[stat] !== undefined) stats[stat] = Math.floor(stats[stat]!);
  }
  stats.magicAttack += magicAttackFromPhysicalAttack(weaponAttack);
  return stats;
}

function validateBuild(build: CharacterBuild): void {
  if (!Number.isInteger(build.level) || build.level < MIN_LEVEL || build.level > MAX_LEVEL) {
    throw new Error(`人物等级必须是 ${MIN_LEVEL} 到 ${MAX_LEVEL} 之间的整数。`);
  }

  for (const [attributeId, points = 0] of Object.entries(build.attributePoints)) {
    if (!Number.isInteger(points) || points < 0) {
      throw new Error(`${attributeId} 的属性点必须是非负整数。`);
    }
  }

  const occupiedSlots = new Set<EquipmentSlot>();
  const equipmentIds = new Set<string>();
  for (const equipment of build.equipment) {
    if (equipmentIds.has(equipment.id)) {
      throw new Error(`装备 ${equipment.id} 重复。`);
    }
    equipmentIds.add(equipment.id);

    if (occupiedSlots.has(equipment.slot)) {
      throw new Error(`装备部位 ${equipment.slot} 已被占用。`);
    }
    occupiedSlots.add(equipment.slot);

    if (equipmentWearLevel(equipment) > build.level) {
      throw new Error(`装备 ${equipment.id} 需要 ${equipmentWearLevel(equipment)} 级才能穿戴。`);
    }

    const passiveIds = equipment.passiveIds ?? [];
    if (new Set(passiveIds).size !== passiveIds.length) {
      throw new Error(`装备 ${equipment.id} 不能带重复的被动。`);
    }
    if (passiveIds.some((passiveId) => typeof passiveId !== "string" || passiveId.length === 0)) {
      throw new Error(`装备 ${equipment.id} 的被动 ID 无效。`);
    }
    // Divine powers known to the catalog must sit in a slot they allow; unknown IDs are passed through as data only
    // and have no behavior.
    for (const passiveId of passiveIds) {
      if (getEquipmentPassive(passiveId)?.conflictsWith?.some(id => passiveIds.includes(id))) {
        throw new PlayerError("简易、匠心、无级别不能出现在同一件装备上。");
      }
      if (isEquipmentPassiveId(passiveId) && !passiveFitsSlot(passiveId, equipment.slot)) {
        throw new Error(`被动 ${passiveId} 不能出现在 ${equipment.slot} 部位。`);
      }
    }
    if (equipment.affix !== undefined) {
      assertEquipmentAffix(equipment.affix, equipment.requiredLevel, equipment.id);
    }
    validateAttributeBonuses(equipment.additionalAttributes, equipment.id, "附加属性");
    validateAttributeBonuses(equipment.enhancementAttribute, equipment.id, "强化属性", true);
    validateEquipmentGems(equipment.gems, equipment.slot, equipment.requiredLevel, equipment.id, equipment.passiveIds);
    if (
      equipment.rageAbilityId !== undefined
      && (typeof equipment.rageAbilityId !== "string" || equipment.rageAbilityId.length === 0)
    ) {
      throw new Error(`装备 ${equipment.id} 的怒气技能 ID 无效。`);
    }
  }
}

function applyAttributeBonuses(stats: BaseStats, bonuses: Partial<Record<AttributeId, number>> | undefined): void {
  if (bonuses === undefined) return;
  // All coefficients are integer multiples of one tenth; summing in integer tenths avoids losing cross gains to per-point rounding.
  const tenths: Partial<Record<keyof BaseStats, number>> = {};
  for (const [attributeId, value] of Object.entries(bonuses) as Array<[AttributeId, number | undefined]>) {
    if (value === undefined) continue;
    for (const [stat, coefficient] of Object.entries(attributeModifiers[attributeId]) as Array<[keyof BaseStats, number]>) {
      tenths[stat] = (tenths[stat] ?? 0) + Math.round(coefficient * 10) * value;
    }
  }
  for (const [stat, value] of Object.entries(tenths) as Array<[keyof BaseStats, number]>) {
    stats[stat] = (Math.round((stats[stat] ?? 0) * 10) + value) / 10;
    if (stat === "spiritualPower") {
      stats.magicAttack = (Math.round(stats.magicAttack * 10) + value) / 10;
      stats.magicDefense = (Math.round(stats.magicDefense * 10) + value) / 10;
    }
  }
}

function validateAttributeBonuses(
  bonuses: EquipmentAttributeBonuses | undefined,
  equipmentId: string,
  label: string,
  single = false,
): void {
  if (bonuses === undefined) return;
  const entries = Object.entries(bonuses);
  if (single && entries.length > 1) {
    throw new Error(`装备 ${equipmentId} 只能带一个${label}。`);
  }
  for (const [attributeId, value] of entries) {
    if (!EQUIPMENT_ATTRIBUTE_IDS.includes(attributeId as EquipmentAttributeId)
      || !Number.isInteger(value) || (single && (value as number) < 0)) {
      throw new Error(`装备 ${equipmentId} 的${label}无效。`);
    }
  }
}

/**
 * Sums by the keys of the **modifiers**, not by the keys the bare panel already has. The bare panel only has seven
 * core attributes; iterating panel keys would silently drop bps attributes from equipment such as crit rate, hit
 * rate and seal hit.
 */
function applyModifiers(stats: BaseStats, modifiers: Partial<BaseStats>, multiplier = 1): void {
  const target = stats as Record<keyof BaseStats, number | undefined>;
  for (const [key, amount] of Object.entries(modifiers) as Array<[keyof BaseStats, number | undefined]>) {
    if (amount === undefined) continue;
    target[key] = (target[key] ?? 0) + amount * multiplier;
    if (key === "spiritualPower") {
      stats.magicAttack += amount * multiplier;
      stats.magicDefense += amount * multiplier;
    }
  }
}

/**
 * Default point allocation bias for each route role. System characters (NPCs, preset teams) allocate free points
 * this way; bare panels are identical for everyone, so route differences come **only** from here, the same path
 * players use for their own allocation.
 *
 * The ratios only allocate the five free points per level, not the starting or automatic level-up points.
 */
const ROLE_ATTRIBUTE_SPREAD: Record<SectRole, Partial<Record<AttributeId, number>>> = {
  // Five strength or five magic: all free points into the damage attribute.
  physical: { strength: 1 },
  spell: { intellect: 1 },
  // 3.5 agility, 1 constitution, 0.5 endurance: agility first, the rest leaning toward constitution.
  control: { agility: 0.7, vitality: 0.2, guard: 0.1 },
  // 2.5 agility, 1.25 constitution, 1.25 endurance, nothing into magic.
  support: { agility: 0.5, vitality: 0.25, guard: 0.25 },
};

/**
 * Derives the battle panel from the route's default allocation bias. Equipment is an optional third input:
 * system characters get no equipment; for player characters the character store passes in the six equipped items.
 */
export function heroStatsForRoleAtLevel(
  level: number,
  role: SectRole,
  equipment: readonly EquipmentDefinition[] = [],
  supportSkills?: Partial<SupportSkillLevels>,
  allocatedPoints?: Partial<Record<AttributeId, number>>,
  runes?: CharacterBuild["runes"],
  transformationAttributes?: CharacterBuild["transformationAttributes"],
  temporaryEnchantmentStats?: CharacterBuild["temporaryEnchantmentStats"],
  sectPassiveStats?: CharacterBuild["sectPassiveStats"],
  divineWeaponId?: CharacterBuild["divineWeaponId"],
  divineWeaponRank?: CharacterBuild["divineWeaponRank"],
): BaseStats {
  const clampedLevel = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.floor(level)));
  const attributePoints = allocatedPoints ?? recommendedAttributePoints(clampedLevel, role);

  return deriveBuildStats({
    level: clampedLevel,
    baseStats: heroBaseStatsForLevel(clampedLevel),
    attributePoints,
    equipment,
    ...(runes === undefined ? {} : { runes }),
    ...(transformationAttributes === undefined ? {} : { transformationAttributes }),
    ...(temporaryEnchantmentStats === undefined ? {} : { temporaryEnchantmentStats }),
    ...(sectPassiveStats === undefined ? {} : { sectPassiveStats }),
    ...(supportSkills === undefined ? {} : { supportSkills }),
    ...(divineWeaponId === undefined ? {} : { divineWeaponId }),
    ...(divineWeaponRank === undefined ? {} : { divineWeaponRank }),
  });
}

/**
 * System characters (monsters, preset enemy teams, default teams) have no equipment, so mana is topped up as if
 * meditation were trained to hero level plus ten; otherwise the built-in 100 mana cannot cast skills. They have
 * no sect passives; hit and dodge use the non-player unit level formulas in rules.ts.
 * Player characters do not use this.
 */
export function systemHeroStatsForRoleAtLevel(level: number, role: SectRole): BaseStats {
  const clampedLevel = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.floor(level)));
  return {
    ...heroStatsForRoleAtLevel(clampedLevel, role, [], { meditation: clampedLevel + MEDITATION_LEVEL_LEAD }),
    physicalHit: npcPhysicalHit(clampedLevel),
    physicalDodge: npcPhysicalDodge(clampedLevel),
  };
}

export function recommendedAttributePoints(level: number, role: SectRole): Partial<Record<AttributeId, number>> {
  const budget = freeAttributePointsAtLevel(level);
  const entries = Object.entries(ROLE_ATTRIBUTE_SPREAD[role]);
  let remaining = budget;
  return Object.fromEntries(entries.map(([id, share], index) => {
    const points = index === entries.length - 1 ? remaining : Math.min(remaining, Math.round(budget * share!));
    remaining -= points;
    return [id, points];
  }));
}

/**
 * Built-in physical crit rate by the PC-version convention: 5% for normal physical attacks, independent of level.
 *
 * Magic crit is not built in and comes only from equipment and the sect battle profile; the mobile version's
 * formula "magic crit chance = magic crit level x 10 / hero level" is not used by this project.
 */
export const HERO_BASE_PHYSICAL_CRITICAL_CHANCE_BPS = 500;
/** Heroes have a built-in 5% frenzy chance: checked on physical attacks; on trigger, this hit's temporary attack rises. */
export const HERO_BASE_BERSERK_CHANCE_BPS = 500;

/** Heroes have a built-in base damage (physical attack) of 30, independent of level; everything else comes from strength and other sources. */
export const HERO_BASE_PHYSICAL_ATTACK = 30;

/** Built-in hero max mana: 100 at start, plus 7 per level (WEGO setting). */
export const HERO_BASE_MAX_MP = 100;
export const HERO_MAX_MP_PER_LEVEL = 7;
export const HERO_BASE_PHYSICAL_HIT = 30;
export const HERO_BASE_PHYSICAL_DODGE = 10;

/** The bare panel only converts starting and automatic per-level points, without free points, equipment or separate attack/defense growth curves. */
export function heroBaseStatsForLevel(level: number): BaseStats {
  const clampedLevel = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.floor(level)));
  const stats: BaseStats = {
    maxHp: 0,
    // Mana is not the spirit stat of the five-attribute table; 100 at start plus level x 7, the rest from equipment, gems and meditation.
    maxMp: HERO_BASE_MAX_MP + clampedLevel * HERO_MAX_MP_PER_LEVEL,
    physicalAttack: HERO_BASE_PHYSICAL_ATTACK,
    physicalDefense: 0,
    magicAttack: 0,
    magicDefense: 0,
    speed: 0,
    physicalCriticalChanceBps: HERO_BASE_PHYSICAL_CRITICAL_CHANCE_BPS,
    berserkChanceBps: HERO_BASE_BERSERK_CHANCE_BPS,
    // Hit = strength x 2 + 30, dodge = agility + 10; the strength and agility parts are added by the five-attribute table.
    physicalHit: HERO_BASE_PHYSICAL_HIT,
    physicalDodge: HERO_BASE_PHYSICAL_DODGE,
    // Hit percentage bonus uses 10_000 as zero; stating the zero point keeps additive sources such as equipment hit from turning hit into a negative bonus.
    physicalHitRateBps: 10_000,
    physicalDodgeRateBps: 0,
  };
  applyAttributeBonuses(stats, Object.fromEntries(EQUIPMENT_ATTRIBUTE_IDS.filter(id => id !== "maxMp").map(id =>
    [id, HERO_BIRTH_ATTRIBUTE_POINTS + clampedLevel])));
  return stats;
}
