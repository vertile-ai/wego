import type { BaseStats } from "./types";
import type { SectRole } from "./sects";
import {
  NATIVE_WEAPON_KINDS,
  nativeWeaponSpiritItemId,
  nativeWeaponSpiritRecord,
  weaponKindFromId,
} from "./character-weapons";
import {
  EQUIPMENT_LEVELS,
  equipmentGreenRanges,
  getEquipmentCatalogEntry,
  type EquipmentCatalogEntry,
  type EquipmentStatRange,
} from "./equipment-catalog";
import { AFFIX_GRADE_POOL, AFFIX_ID_POOL } from "./equipment-affixes";
import { DEFAULT_EQUIPMENT_FORGE_PROFILE, forgePassivePools, passiveConflicts, rageAbilityPool } from "./equipment-forge-pools";
import { forgeEquipment, type EquipmentForgeCharm, type EquipmentForgeProfile, type EquipmentForgeResult } from "./forge";
import { fortuneAcquisitionChanceBps } from "./fortune";
import {
  chooseWeighted,
  drawUniformInt,
  type Uint32Source,
  type WeightedOption,
} from "./probability";
import { GREEN_MAGIC_PER_POINT, type EquipmentAttributeId, type EquipmentDefinition } from "./build";
import { PlayerError } from "../player-error";

export interface CraftingMaterialDefinition {
  itemId: string;
  label: string;
  /** Project-owned unit price for purchasing materials; crafting itself is free. */
  price: number;
  family: "spirit" | "enhanced";
  /** Native item identity and display data (only for confirmed source entries). */
  entityId?: number;
  description?: string;
  iconImage?: string;
  levelSource?: string;
}

export interface EquipmentCraftMaterial {
  itemId: string;
  label: string;
  quantity: number;
}

export interface EquipmentCraftRecipe {
  equipmentId: string;
  enhanced: boolean;
  materials: readonly EquipmentCraftMaterial[];
  silver: number;
  statRanges: Readonly<Partial<Record<keyof BaseStats, { min: number; max: number }>>>;
  /** Green attributes: one plus and one minus, or two different plus attributes, half each. */
  additionalAttributeRanges: { single: { min: number; max: number }; penalty: { min: number; max: number }; dual: { min: number; max: number } };
  enhancementAttributeRange?: { min: number; max: number };
  multiPassiveGuarantee: {
    minimumPassiveCount: number;
    rangeReductionPercent: number;
    statRanges: EquipmentCraftRecipe["statRanges"];
    additionalAttributeRanges: { single: { min: number; max: number }; penalty: { min: number; max: number }; dual: { min: number; max: number } };
    enhancementAttributeRange?: { min: number; max: number };
  };
}

export const EQUIPMENT_ATTRIBUTE_IDS: readonly EquipmentAttributeId[] = [
  "vitality", "strength", "intellect", "guard", "agility", "maxMp",
];

const SLOT_NAMES: Record<EquipmentCatalogEntry["definition"]["slot"], string> = {
  weapon: "武器",
  headwear: "头盔",
  armor: "衣服",
  necklace: "项链",
  belt: "腰带",
  boots: "鞋子",
};

/** Native crafting UI: equipment of level 80+ can use enhancement materials for enhanced crafting. */
export const MIN_ENHANCED_EQUIPMENT_LEVEL = 80;
const HIGH_ATTRIBUTE_MIN_PASSIVES = 2;

/** Double divine power keeps the top 40% of the original range; the integer lower bound rounds up. */
function highAttributeRange({ min, max }: { min: number; max: number }): { min: number; max: number } {
  return { min: min + Math.ceil((max - min) * 3 / 5), max };
}

/** Green ranges come from the native crafting table (see `equipmentGreenRanges`); with double divine power, plus attributes and enhancement attributes keep only the top 40%, minus attributes are unchanged. */
function greenRanges(entry: EquipmentCatalogEntry, guaranteed: boolean): ReturnType<typeof equipmentGreenRanges> {
  const ranges = equipmentGreenRanges(entry.definition.slot, entry.definition.requiredLevel);
  if (!guaranteed) return ranges;
  return {
    single: highAttributeRange(ranges.single),
    penalty: ranges.penalty,
    dual: highAttributeRange(ranges.dual),
    ...(ranges.enhancement ? { enhancement: highAttributeRange(ranges.enhancement) } : {}),
  };
}

const enhancedMaterialBySlot: Record<EquipmentCatalogEntry["definition"]["slot"], string> = {
  weapon: "sunstone_weapon",
  headwear: "moonstone_cloth",
  armor: "moonstone_cloth",
  necklace: "clearstone_jewel",
  belt: "clearstone_jewel",
  boots: "purple_stone",
};

/** Secondary material for enhanced crafting: each craft needs one other enhancement material. */
const enhancedPartnerBySlot: Record<EquipmentCatalogEntry["definition"]["slot"], string> = {
  weapon: "purple_stone",
  headwear: "clearstone_jewel",
  armor: "clearstone_jewel",
  necklace: "moonstone_cloth",
  belt: "moonstone_cloth",
  boots: "sunstone_weapon",
};

/** Each enhanced craft: 8 of this slot's enhancement material plus 6 secondary, 14 in total. */
export const ENHANCED_MAIN_MATERIAL_QUANTITY = 8;
export const ENHANCED_PARTNER_MATERIAL_QUANTITY = 6;
/** Starting price of the four enhancement materials. */
export const ENHANCED_MATERIAL_PRICE = 500;

const enhancedMaterialLabel: Record<string, string> = {
  sunstone_weapon: "赤焰石",
  moonstone_cloth: "玄冰石",
  clearstone_jewel: "青灵石",
  purple_stone: "紫霄石",
};

function enhancedMaterialDescription(itemId: string): string {
  const slots = (table: Record<string, string>) => Object.entries(table).filter(([, material]) => material === itemId)
    .map(([slot]) => SLOT_NAMES[slot as keyof typeof SLOT_NAMES]).join("、");
  return `强化打造人物装备的材料#r【主料】强化打造${slots(enhancedMaterialBySlot)}时每次消耗${ENHANCED_MAIN_MATERIAL_QUANTITY}个#r【辅料】强化打造${slots(enhancedPartnerBySlot)}时每次消耗${ENHANCED_PARTNER_MATERIAL_QUANTITY}个`;
}

/** Material catalog for parent registration; it does not import inventory. */
export const craftingMaterials: readonly CraftingMaterialDefinition[] = [
  ...EQUIPMENT_LEVELS.flatMap((level) => (
    (["weapon", "headwear", "armor", "necklace", "belt", "boots"] as const).map((slot) => ({
      itemId: `spirit_${slot}_${level.requiredLevel}`,
      label: slot === "weapon"
        ? `${level.requiredLevel}级通用武器之灵`
        : `${level.requiredLevel}级${SLOT_NAMES[slot]}之灵`,
      price: 20 + level.requiredLevel,
      family: "spirit" as const,
      description: slot !== "weapon"
        ? `用于打造${level.requiredLevel}级${SLOT_NAMES[slot]}，可在人物装备的打造界面使用。`
        : level.requiredLevel === 0
          ? "用于打造0级武器，适用于全部武器类型，可在人物装备的打造界面使用。"
          : `用于打造${level.requiredLevel}级没有专属武器之灵的武器（弓、斧、锤、爪、飘带、琴、如意），可在人物装备的打造界面使用。`,
    }))
  )),
  ...NATIVE_WEAPON_KINDS.flatMap((kind) => EQUIPMENT_LEVELS
    .filter((level) => level.requiredLevel > 0)
    .map((level) => {
      const spirit = nativeWeaponSpiritRecord(kind, level.requiredLevel);
      const itemId = nativeWeaponSpiritItemId(kind, level.requiredLevel);
      if (!spirit || !itemId) throw new Error(`原生武器之灵缺少等级记录：${kind}/${level.requiredLevel}`);
      return {
        itemId,
        label: spirit.name,
        price: 20 + level.requiredLevel,
        family: "spirit" as const,
        entityId: spirit.nativeSid,
        description: `用于打造${spirit.name.replace(/之灵$/, "")}，可在人物装备的打造界面使用。`,
        iconImage: spirit.icon,
        levelSource: spirit.levelSource,
      };
    })),
  { itemId: "moonstone_cloth", label: enhancedMaterialLabel.moonstone_cloth!, price: ENHANCED_MATERIAL_PRICE, family: "enhanced", description: enhancedMaterialDescription("moonstone_cloth") },
  { itemId: "sunstone_weapon", label: enhancedMaterialLabel.sunstone_weapon!, price: ENHANCED_MATERIAL_PRICE, family: "enhanced", description: enhancedMaterialDescription("sunstone_weapon") },
  { itemId: "clearstone_jewel", label: enhancedMaterialLabel.clearstone_jewel!, price: ENHANCED_MATERIAL_PRICE, family: "enhanced", description: enhancedMaterialDescription("clearstone_jewel") },
  { itemId: "purple_stone", label: enhancedMaterialLabel.purple_stone!, price: ENHANCED_MATERIAL_PRICE, family: "enhanced", description: enhancedMaterialDescription("purple_stone") },
];

const craftingMaterialById = new Map(craftingMaterials.map((material) => [material.itemId, material]));

/** Crafting charms: only from event lotteries, not sold in shops; at most one per craft. */
export const EQUIPMENT_FORGE_CHARMS: Record<EquipmentForgeCharm, { itemId: string; label: string }> = {
  passive: { itemId: "guaranteed_passive_charm", label: "特效符" },
  rageAbility: { itemId: "guaranteed_rage_ability_charm", label: "特技符" },
};

/** Effective forge chances after fortune, for the workshop preview. */
export function equipmentForgeProfileForFortune(fortune = 0): EquipmentForgeProfile {
  return {
    rageAbilityChanceBps: fortuneAcquisitionChanceBps(DEFAULT_EQUIPMENT_FORGE_PROFILE.rageAbilityChanceBps, fortune),
    firstPassiveChanceBps: fortuneAcquisitionChanceBps(DEFAULT_EQUIPMENT_FORGE_PROFILE.firstPassiveChanceBps, fortune),
    secondPassiveChanceBps: fortuneAcquisitionChanceBps(DEFAULT_EQUIPMENT_FORGE_PROFILE.secondPassiveChanceBps, fortune),
    thirdPassiveChanceBps: fortuneAcquisitionChanceBps(DEFAULT_EQUIPMENT_FORGE_PROFILE.thirdPassiveChanceBps, fortune),
    laterPassiveDecayBps: DEFAULT_EQUIPMENT_FORGE_PROFILE.laterPassiveDecayBps,
    affixChanceBps: fortuneAcquisitionChanceBps(DEFAULT_EQUIPMENT_FORGE_PROFILE.affixChanceBps, fortune),
  };
}

/** Return base-stat bounds and the material quote for the selected craft mode. */
export function equipmentCraftRecipe(equipmentId: string, enhanced: boolean): EquipmentCraftRecipe {
  const entry = getEquipmentCatalogEntry(equipmentId);
  assertEnhancedGate(entry, enhanced);
  const ranges = enhanced ? entry.baseStatRanges.enhanced : entry.baseStatRanges.normal;
  const level = entry.definition.requiredLevel;
  const green = greenRanges(entry, false);
  const guaranteedGreen = greenRanges(entry, true);
  const weaponKind = entry.definition.slot === "weapon" ? weaponKindFromId(entry.definition.id) : undefined;
  const nativeSpiritId = weaponKind === undefined ? undefined : nativeWeaponSpiritItemId(weaponKind, level);
  const spirit = material(nativeSpiritId ?? `spirit_${entry.definition.slot}_${level}`);
  const materials: EquipmentCraftMaterial[] = [
    { itemId: spirit.itemId, label: spirit.label, quantity: 1 },
  ];
  if (enhanced) {
    const main = material(enhancedMaterialBySlot[entry.definition.slot]);
    const partner = material(enhancedPartnerBySlot[entry.definition.slot]);
    materials.push(
      { itemId: main.itemId, label: main.label, quantity: ENHANCED_MAIN_MATERIAL_QUANTITY },
      { itemId: partner.itemId, label: partner.label, quantity: ENHANCED_PARTNER_MATERIAL_QUANTITY },
    );
  }
  return {
    equipmentId,
    enhanced,
    materials,
    silver: 0,
    additionalAttributeRanges: { single: green.single, penalty: green.penalty, dual: green.dual },
    ...(enhanced && green.enhancement ? { enhancementAttributeRange: green.enhancement } : {}),
    statRanges: Object.fromEntries(
      Object.entries(ranges).map(([stat, [min, max]]) => [stat, { min, max }]),
    ) as EquipmentCraftRecipe["statRanges"],
    multiPassiveGuarantee: {
      minimumPassiveCount: HIGH_ATTRIBUTE_MIN_PASSIVES,
      rangeReductionPercent: 60,
      statRanges: Object.fromEntries(Object.entries(ranges).map(([stat, [min, max]]) => [stat, highAttributeRange({ min, max })])),
      additionalAttributeRanges: { single: guaranteedGreen.single, penalty: guaranteedGreen.penalty, dual: guaranteedGreen.dual },
      ...(enhanced && guaranteedGreen.enhancement ? { enhancementAttributeRange: guaranteedGreen.enhancement } : {}),
    },
  };
}

/**
 * Rolls divine skill, divine power and affixes first, then base attributes and additional points by divine power count.
 * The repository layer appends the equipment instance id.
 */
export function craftEquipment(
  equipmentId: string,
  enhanced: boolean,
  source: Uint32Source,
  fortune = 0,
  charm?: EquipmentForgeCharm,
): EquipmentForgeResult {
  const entry = getEquipmentCatalogEntry(equipmentId);
  assertEnhancedGate(entry, enhanced);
  const forged = forgeEquipment({
    baseEquipment: {
      ...entry.definition,
      baseEquipmentId: entry.definition.id,
      label: `${entry.label}${enhanced ? "·强化" : ""}`,
      enhanced,
      statModifiers: {},
      gems: [],
      passiveIds: [],
    },
    charm,
    profile: equipmentForgeProfileForFortune(fortune),
    passivePool: forgePassivePools(entry.definition.slot).weighted,
    independentPassives: forgePassivePools(entry.definition.slot).independent,
    passiveConflicts: passiveConflicts(),
    rageAbilityPool: rageAbilityPool(),
    affixGradePool: AFFIX_GRADE_POOL,
    affixPool: AFFIX_ID_POOL,
  }, source);
  const guaranteed = forged.equipment.passiveIds!.length >= HIGH_ATTRIBUTE_MIN_PASSIVES;
  const ranges = enhanced ? entry.baseStatRanges.enhanced : entry.baseStatRanges.normal;
  const statModifiers: Partial<BaseStats> = {};
  for (const [stat, range] of Object.entries(ranges) as Array<[keyof BaseStats, EquipmentStatRange | undefined]>) {
    if (range === undefined) continue;
    const bounds = guaranteed ? highAttributeRange({ min: range[0], max: range[1] }) : { min: range[0], max: range[1] };
    statModifiers[stat] = randomInclusive(source, bounds.min, bounds.max);
  }

  const green = greenRanges(entry, guaranteed);
  const additionalAttributes = rollAdditionalAttribute(source, green);
  const enhancementAttribute = enhanced && green.enhancement
    ? rollEnhancementAttribute(source, green.enhancement, additionalAttributes)
    : undefined;
  return {
    ...forged,
    equipment: {
      ...forged.equipment,
      statModifiers,
      additionalAttributes,
      ...(enhancementAttribute === undefined ? {} : { enhancementAttribute }),
    },
  };
}

function material(itemId: string): CraftingMaterialDefinition {
  const definition = craftingMaterialById.get(itemId);
  if (definition === undefined) {
    throw new Error(`未知的装备打造材料 ${itemId}。`);
  }
  return definition;
}

function assertEnhancedGate(entry: EquipmentCatalogEntry, enhanced: boolean): void {
  if (enhanced && entry.definition.requiredLevel < MIN_ENHANCED_EQUIPMENT_LEVEL) {
    throw new PlayerError("强化打造仅对80级及以上装备开放。");
  }
}

function randomInclusive(source: Uint32Source, min: number, max: number): number {
  return min + drawUniformInt(source, max - min + 1);
}

/** Green attributes have only two forms, half each: one plus and one minus, or two plus; the two attributes never repeat. */
function rollAdditionalAttribute(
  source: Uint32Source,
  green: ReturnType<typeof equipmentGreenRanges>,
): Partial<Record<EquipmentAttributeId, number>> {
  const dual = drawUniformInt(source, 2) === 0;
  const range = dual ? green.dual : green.single;
  const first = chooseWeighted(source, attributeOptions(EQUIPMENT_ATTRIBUTE_IDS));
  const additional: Partial<Record<EquipmentAttributeId, number>> = {
    [first.value]: greenValue(first.value, randomInclusive(source, range.min, range.max)),
  };
  const second = chooseWeighted(source, attributeOptions(EQUIPMENT_ATTRIBUTE_IDS.filter((attribute) => attribute !== first.value)));
  additional[second.value] = greenValue(second.value, dual
    ? randomInclusive(source, range.min, range.max)
    : -randomInclusive(source, green.penalty.min, green.penalty.max));
  return additional;
}

/** Green attributes are rolled in points; MP stores the actual value, one point = ten MP. */
function greenValue(attribute: EquipmentAttributeId, points: number): number {
  return attribute === "maxMp" ? points * GREEN_MAGIC_PER_POINT : points;
}

function greenPoints(attribute: EquipmentAttributeId, value: number): number {
  return attribute === "maxMp" ? value / GREEN_MAGIC_PER_POINT : value;
}

/** Enhancement additions are rolled only from attributes not already in the normal additions; the two groups never repeat. */
function rollEnhancementAttribute(
  source: Uint32Source,
  range: { min: number; max: number },
  additional: Partial<Record<EquipmentAttributeId, number>>,
): Partial<Record<EquipmentAttributeId, number>> {
  const choice = chooseWeighted(source, attributeOptions(EQUIPMENT_ATTRIBUTE_IDS.filter((attribute) => !Object.hasOwn(additional, attribute))));
  return { [choice.value]: greenValue(choice.value, randomInclusive(source, range.min, range.max)) };
}

export type EquipmentAttributeGroup = "additionalAttributes" | "enhancementAttribute";

export function equipmentAttributeConversionCosts(requiredLevel: number) {
  const randomSilverCost = 100 + requiredLevel * 20;
  return { randomSilverCost, specifiedSilverCost: randomSilverCost * 5 };
}

/** Changes only the attribute kind; points and sign stay the same (MP converts at one point = ten MP). The additional and enhancement groups never share an attribute. */
export function convertEquipmentAttribute(
  equipment: EquipmentDefinition,
  group: EquipmentAttributeGroup,
  from: EquipmentAttributeId,
  target: EquipmentAttributeId | undefined,
  source: Uint32Source,
): EquipmentDefinition {
  if (group !== "additionalAttributes" && group !== "enhancementAttribute") throw new Error("请选择附加或强化属性。");
  const points = equipment[group];
  if (!points || !Object.hasOwn(points, from) || !EQUIPMENT_ATTRIBUTE_IDS.includes(from)) throw new PlayerError("装备没有这项属性。");
  const other = equipment[group === "additionalAttributes" ? "enhancementAttribute" : "additionalAttributes"] ?? {};
  const candidates = EQUIPMENT_ATTRIBUTE_IDS.filter((attribute) => !Object.hasOwn(points, attribute) && !Object.hasOwn(other, attribute));
  if (target !== undefined && !candidates.includes(target)) throw new Error("目标必须是附加与强化属性中都尚未出现的属性。");
  const chosen = target ?? candidates[drawUniformInt(source, candidates.length)]!;
  const updated = { ...points };
  delete updated[from];
  updated[chosen] = greenValue(chosen, greenPoints(from, points[from]!));
  return { ...equipment, [group]: updated };
}

function attributeOptions(attributes: readonly EquipmentAttributeId[]): WeightedOption<EquipmentAttributeId>[] {
  return attributes.map((value) => ({ value, weight: 1 }));
}
