import type { EquipmentDefinition, EquipmentSlot } from "./build";
import {
  WEAPON_KIND_LABELS as WEAPON_NAMES,
  WEAPON_KINDS,
  type WeaponKind,
} from "./character-weapons";
import type { BaseStats } from "./types";
import equipmentPresentation from "./data/equipment-presentation.json";

const PRESENTATION: Record<string, readonly { name: string; lore: string }[]> = equipmentPresentation;

/**
 * Base equipment catalog. `forgeEquipment()` only rolls passives and rage abilities onto an
 * **existing** base item and needs the caller to supply its id, slot, level requirement, and base
 * stats; this catalog is that source.
 *
 * Every catalog item is blank (no passiveIds / rageAbilityId): random effects come only from forging.
 */

/** Twelve wearable equipment tiers. Existing t1/t2/t3/t4 IDs remain unchanged. */
export interface EquipmentTier {
  id: string;
  requiredLevel: number;
  /** Only for the boots movement speed bonus, as a ratio to the level-90 tier; base stats come from the reference game's forging table. */
  scale: number;
}

export const EQUIPMENT_TIERS: readonly EquipmentTier[] = [
  { id: "t1", requiredLevel: 0, scale: 0.25 },
  { id: "level10", requiredLevel: 10, scale: 1 / 3 },
  { id: "level20", requiredLevel: 20, scale: 5 / 12 },
  { id: "t2", requiredLevel: 30, scale: 0.5 },
  { id: "level40", requiredLevel: 40, scale: 7 / 12 },
  { id: "level50", requiredLevel: 50, scale: 2 / 3 },
  { id: "t3", requiredLevel: 60, scale: 0.75 },
  { id: "level70", requiredLevel: 70, scale: 5 / 6 },
  { id: "level80", requiredLevel: 80, scale: 11 / 12 },
  { id: "t4", requiredLevel: 90, scale: 1 },
  { id: "level100", requiredLevel: 100, scale: 13 / 12 },
  { id: "level110", requiredLevel: 110, scale: 7 / 6 },
];

export type EquipmentLevelDefinition = EquipmentTier;
export const EQUIPMENT_LEVELS: readonly EquipmentLevelDefinition[] = EQUIPMENT_TIERS;

const EQUIPMENT_SLOTS: readonly EquipmentSlot[] = ["weapon", "headwear", "armor", "necklace", "belt", "boots"];

type NativeStatRanges = Partial<Record<keyof BaseStats, EquipmentStatRange>>;
interface NativeSlotRanges { normal: NativeStatRanges; enhanced?: NativeStatRanges }

/**
 * Weapon hit by level. The reference game's weapons give attack only; hit follows Fantasy Westward Journey, whose normal range is
 * [10 + 3.5 x level, 1.3 x that floor] and whose enhanced range is 1.05 x the normal one (player-collected forging tables,
 * e.g. https://kset.top/equipment-guide.html; level 110: normal 395-513, enhanced 414-538). Its hit-to-damage conversion is not used.
 */
function weaponHitRange(requiredLevel: number, enhanced: boolean): EquipmentStatRange {
  const floor = 100 + 35 * requiredLevel; // tenths, so the products below stay exact integers
  return enhanced
    ? [Math.floor(floor * 105 / 1_000), Math.floor(floor * 1_365 / 10_000)]
    : [Math.floor(floor / 10), Math.floor(floor * 13 / 100)];
}

/**
 * The reference game's forging table `EQUIP_ATTR` (current script payload 01245, matching 02482 and
 * 03425): base stat ranges of normal and enhanced forging per slot for levels 30-110.
 * Enhanced forging opens only from level 80 in the reference game, so levels 30-70 have no enhanced range.
 */
const NATIVE_FORGE_RANGES: Record<number, Record<EquipmentSlot, NativeSlotRanges>> = {
  30: {
    weapon: { normal: { physicalAttack: [176, 194] } },
    headwear: { normal: { physicalDefense: [23, 30], maxMp: [172, 226] } },
    armor: { normal: { physicalDefense: [68, 82] } },
    necklace: { normal: { spiritualPower: [47, 57] } },
    belt: { normal: { physicalDefense: [23, 30], maxHp: [125, 151] } },
    boots: { normal: { physicalDefense: [23, 30], speed: [18, 24] } },
  },
  40: {
    weapon: { normal: { physicalAttack: [230, 252] } },
    headwear: { normal: { physicalDefense: [28, 37], maxMp: [230, 302] } },
    armor: { normal: { physicalDefense: [87, 105] } },
    necklace: { normal: { spiritualPower: [61, 74] } },
    belt: { normal: { physicalDefense: [28, 37], maxHp: [163, 196] } },
    boots: { normal: { physicalDefense: [28, 37], speed: [23, 30] } },
  },
  50: {
    weapon: { normal: { physicalAttack: [283, 309] } },
    headwear: { normal: { physicalDefense: [34, 45], maxMp: [287, 377] } },
    armor: { normal: { physicalDefense: [106, 128] } },
    necklace: { normal: { spiritualPower: [75, 90] } },
    belt: { normal: { physicalDefense: [34, 45], maxHp: [202, 241] } },
    boots: { normal: { physicalDefense: [34, 45], speed: [27, 36] } },
  },
  60: {
    weapon: { normal: { physicalAttack: [336, 366] } },
    headwear: { normal: { physicalDefense: [40, 52], maxMp: [345, 453] } },
    armor: { normal: { physicalDefense: [125, 150] } },
    necklace: { normal: { spiritualPower: [88, 107] } },
    belt: { normal: { physicalDefense: [40, 52], maxHp: [240, 286] } },
    boots: { normal: { physicalDefense: [40, 52], speed: [32, 42] } },
  },
  70: {
    weapon: { normal: { physicalAttack: [389, 424] } },
    headwear: { normal: { physicalDefense: [46, 60], maxMp: [402, 528] } },
    armor: { normal: { physicalDefense: [144, 173] } },
    necklace: { normal: { spiritualPower: [102, 123] } },
    belt: { normal: { physicalDefense: [46, 60], maxHp: [278, 332] } },
    boots: { normal: { physicalDefense: [46, 60], speed: [36, 48] } },
  },
  80: {
    weapon: { normal: { physicalAttack: [451, 489] }, enhanced: { physicalAttack: [470, 497] } },
    headwear: { normal: { physicalDefense: [52, 69], maxMp: [470, 614] }, enhanced: { physicalDefense: [58, 70], maxMp: [521, 624] } },
    armor: { normal: { physicalDefense: [168, 200] }, enhanced: { physicalDefense: [181, 204] } },
    necklace: { normal: { spiritualPower: [119, 143] }, enhanced: { spiritualPower: [128, 145] } },
    belt: { normal: { physicalDefense: [52, 69], maxHp: [323, 384] }, enhanced: { physicalDefense: [58, 70], maxHp: [347, 391] } },
    boots: { normal: { physicalDefense: [52, 69], speed: [42, 55] }, enhanced: { physicalDefense: [58, 70], speed: [46, 56] } },
  },
  90: {
    weapon: { normal: { physicalAttack: [505, 547] }, enhanced: { physicalAttack: [526, 556] } },
    headwear: { normal: { physicalDefense: [58, 76], maxMp: [528, 690] }, enhanced: { physicalDefense: [65, 78], maxMp: [586, 702] } },
    armor: { normal: { physicalDefense: [187, 223] }, enhanced: { physicalDefense: [202, 228] } },
    necklace: { normal: { spiritualPower: [133, 160] }, enhanced: { spiritualPower: [144, 163] } },
    belt: { normal: { physicalDefense: [58, 76], maxHp: [362, 430] }, enhanced: { physicalDefense: [65, 78], maxHp: [389, 438] } },
    boots: { normal: { physicalDefense: [58, 76], speed: [47, 61] }, enhanced: { physicalDefense: [65, 78], speed: [52, 62] } },
  },
  100: {
    weapon: { normal: { physicalAttack: [559, 606] }, enhanced: { physicalAttack: [582, 615] } },
    headwear: { normal: { physicalDefense: [64, 84], maxMp: [587, 767] }, enhanced: { physicalDefense: [71, 85], maxMp: [651, 780] } },
    armor: { normal: { physicalDefense: [207, 246] }, enhanced: { physicalDefense: [223, 252] } },
    necklace: { normal: { spiritualPower: [147, 177] }, enhanced: { spiritualPower: [159, 180] } },
    belt: { normal: { physicalDefense: [64, 84], maxHp: [400, 476] }, enhanced: { physicalDefense: [71, 85], maxHp: [431, 484] } },
    boots: { normal: { physicalDefense: [64, 84], speed: [51, 67] }, enhanced: { physicalDefense: [71, 85], speed: [57, 68] } },
  },
  110: {
    weapon: { normal: { physicalAttack: [613, 664] }, enhanced: { physicalAttack: [638, 674] } },
    headwear: { normal: { physicalDefense: [70, 92], maxMp: [646, 844] }, enhanced: { physicalDefense: [78, 93], maxMp: [716, 858] } },
    armor: { normal: { physicalDefense: [226, 269] }, enhanced: { physicalDefense: [244, 275] } },
    necklace: { normal: { spiritualPower: [161, 194] }, enhanced: { spiritualPower: [174, 197] } },
    belt: { normal: { physicalDefense: [70, 92], maxHp: [439, 522] }, enhanced: { physicalDefense: [78, 93], maxHp: [472, 531] } },
    boots: { normal: { physicalDefense: [70, 92], speed: [56, 73] }, enhanced: { physicalDefense: [78, 93], speed: [62, 74] } },
  },
};

interface NativeGreenRanges { table: EquipmentStatRange; enhancement?: EquipmentStatRange }

/**
 * "Bonus stat" and "enhancement stat" ranges from the same payload of the reference forging table.
 * In the bonus stat column, helmet, necklace, belt, and boots have single-bonus ranges, while
 * weapon and armor have higher caps. In the client's top-quality threshold table
 * `EQUIP_ATTR_LEVEL`, the single-bonus threshold is the same for all six slots while each
 * dual-bonus threshold varies by slot. Derived from this: single bonus uses the helmet column's
 * range for all six slots; each dual-bonus line caps at half the slot's own column cap, with a
 * floor at half the single-bonus floor.
 */
const NATIVE_GREEN_RANGES: Record<number, Record<EquipmentSlot, NativeGreenRanges>> = {
  30: { weapon: { table: [5, 14] }, headwear: { table: [5, 12] }, armor: { table: [5, 14] }, necklace: { table: [5, 12] }, belt: { table: [5, 12] }, boots: { table: [5, 12] } },
  40: { weapon: { table: [6, 18] }, headwear: { table: [6, 14] }, armor: { table: [6, 18] }, necklace: { table: [6, 14] }, belt: { table: [6, 14] }, boots: { table: [6, 14] } },
  50: { weapon: { table: [8, 20] }, headwear: { table: [8, 18] }, armor: { table: [8, 20] }, necklace: { table: [8, 18] }, belt: { table: [8, 18] }, boots: { table: [8, 18] } },
  60: { weapon: { table: [9, 24] }, headwear: { table: [9, 20] }, armor: { table: [9, 24] }, necklace: { table: [9, 20] }, belt: { table: [9, 20] }, boots: { table: [9, 20] } },
  70: { weapon: { table: [11, 28] }, headwear: { table: [11, 24] }, armor: { table: [11, 28] }, necklace: { table: [11, 24] }, belt: { table: [11, 24] }, boots: { table: [11, 24] } },
  80: { weapon: { table: [12, 32], enhancement: [6, 24] }, headwear: { table: [12, 26], enhancement: [6, 19] }, armor: { table: [12, 32], enhancement: [6, 24] }, necklace: { table: [12, 26], enhancement: [6, 19] }, belt: { table: [12, 26], enhancement: [6, 19] }, boots: { table: [12, 26], enhancement: [6, 19] } },
  90: { weapon: { table: [13, 36], enhancement: [7, 27] }, headwear: { table: [13, 30], enhancement: [7, 22] }, armor: { table: [13, 36], enhancement: [7, 27] }, necklace: { table: [13, 30], enhancement: [7, 22] }, belt: { table: [13, 30], enhancement: [7, 22] }, boots: { table: [13, 30], enhancement: [7, 22] } },
  100: { weapon: { table: [15, 40], enhancement: [8, 30] }, headwear: { table: [15, 32], enhancement: [8, 24] }, armor: { table: [15, 40], enhancement: [8, 30] }, necklace: { table: [15, 32], enhancement: [8, 24] }, belt: { table: [15, 32], enhancement: [8, 24] }, boots: { table: [15, 32], enhancement: [8, 24] } },
  110: { weapon: { table: [16, 44], enhancement: [9, 33] }, headwear: { table: [16, 36], enhancement: [9, 27] }, armor: { table: [16, 44], enhancement: [9, 33] }, necklace: { table: [16, 36], enhancement: [9, 27] }, belt: { table: [16, 36], enhancement: [9, 27] }, boots: { table: [16, 36], enhancement: [9, 27] } },
};

export interface EquipmentGreenRanges {
  /** The plus line of a one-plus-one-minus roll. */
  single: { min: number; max: number };
  /** The minus line of a one-plus-one-minus roll, as a positive number of points subtracted. */
  penalty: { min: number; max: number };
  /** Each line of a dual bonus. */
  dual: { min: number; max: number };
  /** Present only for levels that allow enhanced forging. */
  enhancement?: { min: number; max: number };
}

/** Levels 0-20 cannot be forged in the reference game; green stats are extrapolated back from the helmet column's step between levels 30 and 40, the same for all six slots. WEGO setting. */
function extrapolatedGreen(requiredLevel: number): EquipmentStatRange {
  const at30 = NATIVE_GREEN_RANGES[30]!.headwear.table;
  const at40 = NATIVE_GREEN_RANGES[40]!.headwear.table;
  const steps = (30 - requiredLevel) / 10;
  return [Math.max(1, at30[0] - (at40[0] - at30[0]) * steps), Math.max(1, at30[1] - (at40[1] - at30[1]) * steps)];
}

/**
 * The reference material gives no penalty range, so this follows the WEGO penalty rule: at most 15
 * at level 110 (lowered from 23), other levels scaled by (level + 10) / 120, with the floor at half the cap.
 */
function penaltyRange(requiredLevel: number): { min: number; max: number } {
  const max = Math.max(1, Math.round(15 * (requiredLevel + 10) / 120));
  return { min: Math.max(1, Math.ceil(max / 2)), max };
}

export function equipmentGreenRanges(slot: EquipmentSlot, requiredLevel: number): EquipmentGreenRanges {
  const table = (target: EquipmentSlot) => NATIVE_GREEN_RANGES[requiredLevel]?.[target].table ?? extrapolatedGreen(requiredLevel);
  const single = table("headwear");
  const enhancement = NATIVE_GREEN_RANGES[requiredLevel]?.[slot].enhancement;
  return {
    single: { min: single[0], max: single[1] },
    penalty: penaltyRange(requiredLevel),
    dual: { min: Math.ceil(single[0] / 2), max: Math.floor(table(slot)[1] / 2) },
    ...(enhancement ? { enhancement: { min: enhancement[0], max: enhancement[1] } } : {}),
  };
}

/**
 * Levels 0-20 are fixed shop items in the reference game (shop text in current script payload 02069).
 * The reference text gives no defense for the level-0 armor and the shop has no level-0 weapon; these
 * two are extrapolated back to level 0 from the step between levels 10 and 20. WEGO setting.
 */
const LOW_LEVEL_FIXED_STATS: Record<number, Record<EquipmentSlot, Partial<BaseStats>>> = {
  0: {
    weapon: { physicalAttack: 21 }, headwear: { physicalDefense: 5 }, armor: { physicalDefense: 13 },
    necklace: { spiritualPower: 5 }, belt: { physicalDefense: 5, maxHp: 10 }, boots: { physicalDefense: 5, speed: 4 },
  },
  10: {
    weapon: { physicalAttack: 56 }, headwear: { physicalDefense: 11, maxMp: 60 }, armor: { physicalDefense: 27 },
    necklace: { spiritualPower: 18 }, belt: { physicalDefense: 11, maxHp: 41 }, boots: { physicalDefense: 11, speed: 9 },
  },
  20: {
    weapon: { physicalAttack: 91 }, headwear: { physicalDefense: 16, maxMp: 120 }, armor: { physicalDefense: 41 },
    necklace: { spiritualPower: 28 }, belt: { physicalDefense: 16, maxHp: 71 }, boots: { physicalDefense: 16, speed: 13 },
  },
};

const SLOT_NAMES: Record<EquipmentSlot, string> = {
  weapon: "武器",
  headwear: "头盔",
  armor: "衣服",
  necklace: "项链",
  belt: "腰带",
  boots: "鞋子",
};

/**
 * Names follow Fantasy Westward Journey (item table of its game client, levels 0-150; male headwear and armor).
 * Zithers and ruyi do not exist there and no hero wields them, so they are named by level and class.
 */
function weaponPresentation(kind: WeaponKind, requiredLevel: number): { name: string; lore: string } {
  return PRESENTATION[kind]?.[requiredLevel / 10] ?? {
    name: `${requiredLevel}级${WEAPON_NAMES[kind]}`,
    lore: `武器类型：${WEAPON_NAMES[kind]}；等级需求：${requiredLevel}级。`,
  };
}

/** Catalog display data; fields outside `definition` are not combat inputs. */
export type EquipmentStatRange = readonly [min: number, max: number];

export interface EquipmentCatalogEntry {
  definition: EquipmentDefinition;
  label: string;
  lore: string;
  slotName: string;
  tierId?: EquipmentTier["id"];
  levelId: EquipmentLevelDefinition["id"];
  /** Random base-stat bounds for normal and enhanced craft. */
  baseStatRanges: Readonly<{
    normal: Readonly<Partial<Record<keyof BaseStats, EquipmentStatRange>>>;
    enhanced: Readonly<Partial<Record<keyof BaseStats, EquipmentStatRange>>>;
  }>;
  movementSpeedBonusBps: number;
}

function slotRanges(slot: EquipmentSlot, requiredLevel: number): EquipmentCatalogEntry["baseStatRanges"] {
  const hit = (enhanced: boolean): NativeStatRanges => slot === "weapon" ? { physicalHit: weaponHitRange(requiredLevel, enhanced) } : {};
  const fixed = LOW_LEVEL_FIXED_STATS[requiredLevel]?.[slot];
  if (fixed) {
    // Shop items have fixed stats, so hit takes the midpoint of its range.
    const ranges = Object.fromEntries(Object.entries({ ...fixed, ...midpointStats(hit(false)) }).map(([stat, value]) => [stat, [value, value] as const]));
    return { normal: ranges, enhanced: {} };
  }
  const native = NATIVE_FORGE_RANGES[requiredLevel]?.[slot];
  if (!native) throw new Error(`原版打造表缺少 ${requiredLevel} 级${SLOT_NAMES[slot]}。`);
  return { normal: { ...native.normal, ...hit(false) }, enhanced: native.enhanced ? { ...native.enhanced, ...hit(true) } : {} };
}

/** Default values of a catalog item are the midpoint of the normal forging range. */
function midpointStats(ranges: NativeStatRanges): Partial<BaseStats> {
  return Object.fromEntries(Object.entries(ranges).map(([stat, range]) => [stat, Math.round((range![0] + range![1]) / 2)]));
}

export const equipmentCatalog: readonly EquipmentCatalogEntry[] = EQUIPMENT_LEVELS.flatMap((level) => [
  ...WEAPON_KINDS.map((kind) => {
    const ranges = slotRanges("weapon", level.requiredLevel);
    return {
      definition: {
        id: `weapon_${kind}_${level.id}`,
        slot: "weapon" as const,
        requiredLevel: level.requiredLevel,
        label: weaponPresentation(kind, level.requiredLevel).name,
        statModifiers: midpointStats(ranges.normal),
        passiveIds: [],
      } satisfies EquipmentDefinition,
      label: weaponPresentation(kind, level.requiredLevel).name,
      lore: weaponPresentation(kind, level.requiredLevel).lore,
      slotName: WEAPON_NAMES[kind],
      tierId: level.id,
      levelId: level.id,
      baseStatRanges: ranges,
      movementSpeedBonusBps: 0,
    };
  }),
  ...EQUIPMENT_SLOTS.filter((slot) => slot !== "weapon").map((slot) => {
    const ranges = slotRanges(slot, level.requiredLevel);
    return {
      definition: {
        id: `${slot}_${level.id}`,
        slot,
        requiredLevel: level.requiredLevel,
        label: PRESENTATION[slot]![level.requiredLevel / 10]!.name,
        statModifiers: midpointStats(ranges.normal),
        passiveIds: [],
      } satisfies EquipmentDefinition,
      label: PRESENTATION[slot]![level.requiredLevel / 10]!.name,
      lore: PRESENTATION[slot]![level.requiredLevel / 10]!.lore,
      slotName: SLOT_NAMES[slot],
      tierId: level.id,
      levelId: level.id,
      baseStatRanges: ranges,
      movementSpeedBonusBps: slot === "boots" ? Math.round(3_000 * level.scale) : 0,
    };
  }),
]);

const entryById = new Map(equipmentCatalog.map((entry) => [entry.definition.id, entry]));

export function getEquipmentCatalogEntry(equipmentId: string): EquipmentCatalogEntry {
  const entry = entryById.get(equipmentId);
  if (!entry) {
    throw new Error(`装备目录里没有这件装备：${equipmentId}`);
  }
  return entry;
}

export function bootMovementSpeedBonusBps(boots?: EquipmentDefinition): number {
  if (boots?.slot !== "boots") return 0;
  const catalogId = boots.baseEquipmentId ?? boots.id;
  return entryById.get(catalogId)?.movementSpeedBonusBps ?? 0;
}

/** Returns an equippable instance of a catalog item. It is a copy, so changes after equipping cannot reach the catalog. */
export function createCatalogEquipment(equipmentId: string): EquipmentDefinition {
  const { definition } = getEquipmentCatalogEntry(equipmentId);
  return {
    ...definition,
    statModifiers: { ...definition.statModifiers },
    passiveIds: [...(definition.passiveIds ?? [])],
    ...(definition.additionalAttributes === undefined ? {} : { additionalAttributes: { ...definition.additionalAttributes } }),
    ...(definition.enhancementAttribute === undefined ? {} : { enhancementAttribute: { ...definition.enhancementAttribute } }),
    ...(definition.gems === undefined ? {} : { gems: definition.gems.map((gem) => ({ ...gem })) }),
  };
}

/** The highest tier wearable at a given level. */
export function highestEquipmentTierForLevel(level: number): EquipmentTier {
  return [...EQUIPMENT_TIERS]
    .reverse()
    .find((tier) => tier.requiredLevel <= level)
    ?? EQUIPMENT_TIERS[0]!;
}

/** Highest wearable ten-level entry: floor(level / 10) * 10. */
export function highestEquipmentLevelForLevel(level: number): EquipmentLevelDefinition {
  const normalized = Math.max(0, Math.floor(level / 10) * 10);
  return [...EQUIPMENT_LEVELS]
    .reverse()
    .find((entry) => entry.requiredLevel <= normalized)
    ?? EQUIPMENT_LEVELS[0]!;
}
