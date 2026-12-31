import { chooseWeighted, type Uint32Source, type WeightedOption } from "./probability";
import type { BaseStats } from "./types";
import type { EquipmentDefinition, EquipmentSlot } from "./build";
import { PlayerError } from "../player-error";

/** Equipment secondary stats: rerolling yields two to three lines, duplicates of a type allowed, sharing one star stone level. */
export type EquipmentAffixId =
  | "max_hp"
  | "physical_damage"
  | "magic_damage"
  | "healing_flat"
  | "fixed_damage"
  | "physical_critical"
  | "magic_critical"
  | "seal_hit"
  | "seal_resistance"
  | "pierce"
  | "accuracy"
  | "physical_critical_resistance"
  | "magic_critical_resistance"
  | "physical_block"
  | "physical_defense";

export type EquipmentAffixGrade = 1 | 2 | 3;

export interface EquipmentAffixLine {
  id: EquipmentAffixId;
  grade: EquipmentAffixGrade;
}

export interface EquipmentAffix extends EquipmentAffixLine {
  /** Lines after the first; new crafts and reroll results always have one to two. */
  extraLines?: EquipmentAffixLine[];
  /** Level of the socketed star stone; 0 means none. */
  starStoneLevel: number;
}

type AffixStat = Extract<keyof BaseStats,
  | "maxHp" | "physicalAttack" | "magicAttack" | "healingFlat" | "fixedDamage"
  | "physicalCriticalChanceBps" | "magicCriticalChanceBps" | "sealHitBps" | "sealResistanceBps"
  | "physicalDefenseIgnoreBps" | "physicalHitRateBps" | "physicalDefense" | "physicalCriticalResistanceBps" | "magicCriticalResistanceBps" | "physicalBlockBps">;

export interface EquipmentAffixDefinition {
  id: EquipmentAffixId;
  label: string;
  stat: AffixStat;
  /** Values of grades one, two and three; the grade ratio is always 150 : 200 : 300, and the same grade is equivalent across types. */
  gradeValues: readonly [number, number, number];
  /** Every 10 crit rating points convert to 1 percentage point; display keeps the integer rating. */
  rating?: true;
  /** Value each star stone level adds to each line. */
  perStarStoneLevel: number;
}

export const equipmentAffixList: readonly EquipmentAffixDefinition[] = [
  { id: "max_hp", label: "气血", stat: "maxHp", gradeValues: [150, 200, 300], perStarStoneLevel: 28 },
  { id: "physical_damage", label: "攻击力", stat: "physicalAttack", gradeValues: [30, 40, 60], perStarStoneLevel: 4 },
  { id: "magic_damage", label: "法术伤害", stat: "magicAttack", gradeValues: [30, 40, 60], perStarStoneLevel: 4 },
  { id: "healing_flat", label: "治疗能力", stat: "healingFlat", gradeValues: [60, 80, 120], perStarStoneLevel: 3 },
  { id: "fixed_damage", label: "固定伤害", stat: "fixedDamage", gradeValues: [30, 40, 60], perStarStoneLevel: 4 },
  {
    id: "physical_critical",
    label: "物理暴击",
    stat: "physicalCriticalChanceBps",
    gradeValues: [15, 20, 30],
    perStarStoneLevel: 4,
    rating: true,
  },
  {
    id: "magic_critical",
    label: "法术暴击",
    stat: "magicCriticalChanceBps",
    gradeValues: [15, 20, 30],
    perStarStoneLevel: 4,
    rating: true,
  },
  { id: "seal_hit", label: "封印命中", stat: "sealHitBps", gradeValues: [150, 200, 300], perStarStoneLevel: 40 },
  {
    id: "seal_resistance",
    label: "抵抗封印",
    stat: "sealResistanceBps",
    gradeValues: [300, 400, 600],
    perStarStoneLevel: 80,
  },
  {
    id: "pierce",
    label: "穿刺",
    stat: "physicalDefenseIgnoreBps",
    gradeValues: [150, 200, 300],
    perStarStoneLevel: 12,
  },
  { id: "physical_defense", label: "防御", stat: "physicalDefense", gradeValues: [30, 40, 60], perStarStoneLevel: 8 },
  { id: "physical_critical_resistance", label: "抗物理暴击", stat: "physicalCriticalResistanceBps", gradeValues: [15, 20, 30], perStarStoneLevel: 4, rating: true },
  { id: "magic_critical_resistance", label: "抗法术暴击", stat: "magicCriticalResistanceBps", gradeValues: [15, 20, 30], perStarStoneLevel: 4, rating: true },
  { id: "physical_block", label: "物理格挡", stat: "physicalBlockBps", gradeValues: [150, 200, 300], perStarStoneLevel: 12 },
  { id: "accuracy", label: "命中", stat: "physicalHitRateBps", gradeValues: [150, 200, 300], perStarStoneLevel: 40 },
];

const affixById = new Map(equipmentAffixList.map((affix) => [affix.id, affix]));

/**
 * Master switch for equipment secondary stats (affixes) and star stones, currently paused: crafting produces no affixes, existing affixes stay in saves but do not count in panels or battle,
 * rerolling and socketing star stones are rejected, and reroll stones and star stones are no longer sold or dropped. Set to true to reopen.
 */
export const EQUIPMENT_AFFIXES_ENABLED = false;

/** Affix reroll stones and star stones; while the switch is off these items are not sold or dropped. */
export function isEquipmentAffixMaterial(itemId: string): boolean {
  return itemId === AFFIX_REROLL_STONE_ITEM_ID || itemId.startsWith("star_radiance_stone_");
}

export function assertEquipmentAffixesEnabled(): void {
  if (!EQUIPMENT_AFFIXES_ENABLED) throw new PlayerError("装备次级属性与星辉石暂未开放。");
}

export const MAX_STAR_STONE_LEVEL = 11;
export const AFFIX_REROLL_STONE_ITEM_ID = "equipment_affix_reroll_stone";
export const AFFIX_REROLL_STONE_PRICE = 5_000;
export const SAME_AFFIX_ACTIVE_LIMIT = 9;
export const AFFIX_COUNT_POOL: readonly WeightedOption<2 | 3>[] = [
  { value: 2, weight: 70 }, { value: 3, weight: 30 },
];
export const RATING_TO_BPS = 10;
export const REROLL_AFFIX_IDS: readonly EquipmentAffixId[] = [
  "max_hp", "physical_damage", "magic_damage", "fixed_damage",
  "physical_critical", "magic_critical", "physical_critical_resistance", "magic_critical_resistance", "physical_defense", "physical_block",
];
export const AFFIX_SLOT_ORDER: readonly EquipmentSlot[] = ["weapon", "headwear", "armor", "belt", "necklace", "boots"];

/** Chance of an affix when crafting, and grade weights (WEGO setting). */
export const DEFAULT_AFFIX_CHANCE_BPS = EQUIPMENT_AFFIXES_ENABLED ? 3_000 : 0;
export const AFFIX_GRADE_POOL: readonly WeightedOption<EquipmentAffixGrade>[] = [
  { value: 1, weight: 70 },
  { value: 2, weight: 25 },
  { value: 3, weight: 5 },
];
/** All slots share one affix pool with equal weights. */
export const AFFIX_ID_POOL: readonly WeightedOption<EquipmentAffixId>[] = REROLL_AFFIX_IDS
  .map((id) => ({ value: id, weight: 1 }));

export function starStoneItemId(level: number): string {
  return `star_radiance_stone_${level}`;
}

export function isEquipmentAffixId(value: unknown): value is EquipmentAffixId {
  return typeof value === "string" && affixById.has(value as EquipmentAffixId);
}

export function getEquipmentAffix(id: EquipmentAffixId): EquipmentAffixDefinition {
  const definition = affixById.get(id);
  if (definition === undefined) {
    throw new Error(`未知装备词条 ${id}。`);
  }
  return definition;
}

/** Following the reference "star stone level <= ornament level / 10"; minimum 1, so level 0 to 110 equipment gets 1 to 11. */
export function starStoneCap(requiredLevel: number): number {
  return Math.min(MAX_STAR_STONE_LEVEL, Math.max(1, Math.floor(requiredLevel / 10)));
}

export function equipmentAffixValue(affix: EquipmentAffixLine & { starStoneLevel: number }): number {
  const definition = getEquipmentAffix(affix.id);
  return definition.gradeValues[affix.grade - 1] + definition.perStarStoneLevel * affix.starStoneLevel;
}

export function equipmentAffixLines(affix: EquipmentAffix): EquipmentAffixLine[] {
  return [{ id: affix.id, grade: affix.grade }, ...(affix.extraLines ?? [])];
}

export function equipmentAffixModifiers(affix: EquipmentAffix): Partial<BaseStats> {
  const result: Partial<BaseStats> = {};
  for (const line of equipmentAffixLines(affix)) {
    const definition = getEquipmentAffix(line.id);
    const value = equipmentAffixValue({ ...line, starStoneLevel: affix.starStoneLevel });
    result[definition.stat] = (result[definition.stat] ?? 0) + value * (definition.rating ? RATING_TO_BPS : 1);
  }
  return result;
}

/** Fixed order; the first nine lines of a type take effect. Panel, battle and UI all read this same check. */
export function equipmentAffixActivations(equipment: readonly EquipmentDefinition[]) {
  if (!EQUIPMENT_AFFIXES_ENABLED) return [];
  const counts = new Map<EquipmentAffixId, number>();
  return [...equipment].sort((a, b) => AFFIX_SLOT_ORDER.indexOf(a.slot) - AFFIX_SLOT_ORDER.indexOf(b.slot))
    .flatMap((item) => item.affix === undefined ? [] : equipmentAffixLines(item.affix).map((line, lineIndex) => {
      const count = (counts.get(line.id) ?? 0) + 1;
      counts.set(line.id, count);
      return { equipmentId: item.id, lineIndex, id: line.id, grade: line.grade,
        starStoneLevel: item.affix!.starStoneLevel, active: count <= SAME_AFFIX_ACTIVE_LIMIT };
    }));
}

export function assertEquipmentAffix(affix: EquipmentAffix, requiredLevel: number, equipmentId: string): void {
  if ((affix.extraLines?.length ?? 0) > 2) throw new Error(`装备 ${equipmentId} 最多只能带三条附加属性。`);
  for (const line of equipmentAffixLines(affix)) {
    if (!isEquipmentAffixId(line.id)) {
      throw new Error(`装备 ${equipmentId} 带有未知词条。`);
    }
    if (line.grade !== 1 && line.grade !== 2 && line.grade !== 3) {
      throw new Error(`装备 ${equipmentId} 的词条档位无效。`);
    }
  }
  if (
    !Number.isInteger(affix.starStoneLevel)
    || affix.starStoneLevel < 0
    || affix.starStoneLevel > starStoneCap(requiredLevel)
  ) {
    throw new Error(`装备 ${equipmentId} 的星石等级无效。`);
  }
}

export interface AffixRerollResult {
  affix: EquipmentAffix;
  trace: { count: 2 | 3; lines: EquipmentAffixLine[] };
}

/** Rerolls the whole set of lines, their count and grades; star stone level is kept, duplicates allowed. */
export function rerollEquipmentAffix(affix: EquipmentAffix | undefined, source: Uint32Source): AffixRerollResult {
  const count = chooseWeighted(source, AFFIX_COUNT_POOL).value;
  const lines = Array.from({ length: count }, () => ({
    id: chooseWeighted(source, AFFIX_ID_POOL).value,
    grade: chooseWeighted(source, AFFIX_GRADE_POOL).value,
  }));
  return {
    affix: { ...lines[0]!, extraLines: lines.slice(1), starStoneLevel: affix?.starStoneLevel ?? 0 },
    trace: { count, lines },
  };
}
