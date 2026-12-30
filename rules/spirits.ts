import { HERO_BIRTH_ATTRIBUTE_POINTS, type AttributeId, type CharacterBuild } from "./build";

export const SPIRIT_ATTRIBUTES = ["strength", "vitality", "agility", "intellect", "guard"] as const;
export type SpiritAttribute = typeof SPIRIT_ATTRIBUTES[number];
export interface OwnedSpirit { trueBody?: SpiritAttribute; level: number; stones: { attribute: SpiritAttribute; points: number }[] }
export interface SpiritState { owned: OwnedSpirit[]; activeId: number | null }
export interface WarSoulTrueBody { tier: number; attribute: SpiritAttribute; amountBps: number; rounds: number }
export interface SpiritLoadout { level: number; trueBody?: WarSoulTrueBody }
export interface SpiritStone { id: string; grade: 1 | 2; attribute: SpiritAttribute; points?: number }
export interface SpiritPreset { trueBody?: SpiritAttribute; id: string; name: string; stoneIds: (string | null)[]; characterId: string | null }
export interface SpiritCollection { level: number; stones: SpiritStone[]; presets: SpiritPreset[] }
export function spiritStonePoints(stone: SpiritStone): number {
  // Collected fixed-value stones did not record points and keep their original full value; newly generated stones record actual points.
  return stone.points ?? (stone.grade === 1 ? 4 : 2);
}
export function rollSpiritStonePoints(grade: 1 | 2, random: () => number): number {
  const mean = grade === 1 ? 3 : 1.5;
  const radius = grade === 1 ? 1 : 0.5;
  let value: number;
  do {
    const normal = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    value = mean + normal * (radius / 3);
  } while (value < mean - radius || value > mean + radius);
  return Math.round(value * 10) / 10;
}
export const emptySpiritCollection = (): SpiritCollection => ({ level: 0, stones: [], presets: [] });
export function presetSpirit(collection: SpiritCollection, preset: SpiritPreset): OwnedSpirit {
  return { level: collection.level, trueBody: preset.trueBody ?? "strength",
    stones: preset.stoneIds.slice(0, collection.level).flatMap(id => {
      const stone = collection.stones.find(s => s.id === id);
      return stone ? [{ attribute: stone.attribute, points: spiritStonePoints(stone) }] : [];
    }) };
}
export function spiritForCharacter(collection: SpiritCollection, characterId: string): SpiritState {
  const preset = collection.presets.find(s => s.characterId === characterId);
  return preset ? { owned: [presetSpirit(collection, preset)], activeId: 0 } : emptySpiritState();
}
export const SPIRIT_COSTS = { acquire: 20_000, wash: 1, maximumLevel: 100, unlockLevel: 60 };
export const WAR_SOUL_TRUE_BODY_ABILITY = "war_soul_true_body";
/** Fires when hp falls below this share of max hp, including the hit that crosses it. */
export const WAR_SOUL_TRUE_BODY_HP_PERCENT = 30;
/** One row per true-body tier: seal level that unlocks it, effect strength and duration. */
export const WAR_SOUL_TRUE_BODY_TIERS = [
  { level: 1, amountBps: 2000, rounds: 3 },
  { level: 20, amountBps: 2500, rounds: 3 },
  { level: 40, amountBps: 2500, rounds: 4 },
  { level: 60, amountBps: 3000, rounds: 4 },
  { level: 80, amountBps: 3500, rounds: 5 },
  { level: 100, amountBps: 3700, rounds: 5 },
] as const;
export const WAR_SOUL_TRUE_BODIES: Record<SpiritAttribute, { label: string; effect: string }> = {
  strength: { label: "金刚真身", effect: "物理伤害结果与物理暴击率提高" },
  vitality: { label: "青木真身", effect: "存活时立即按气血上限回血，倒地不复活，受到的治疗提高" },
  agility: { label: "疾风真身", effect: "速度、封印命中、封印抵抗、物理与法术命中率和躲避率提高" },
  intellect: { label: "赤魔真身", effect: "法术伤害结果与法术暴击率提高" },
  guard: { label: "玄岩真身", effect: "受到的伤害降低，抗物理暴击与抗法术暴击提高" },
};
export const SPIRIT_HEART_ITEM = "elf_heart";
export const SPIRIT_MOONSTONE_ITEM = "spirit_moonstone";
export const SPIRIT_MATERIALS = [
  { itemId: SPIRIT_HEART_ITEM, price: 20_000, label: "战魂符石", description: "提升全角色共享的战魂印等级，每升一级开放一个战魂印槽位\n【消耗】升至某级消耗该级数的一半，向下取整，最少1个" },
  { itemId: SPIRIT_MOONSTONE_ITEM, price: 3500, label: "月光石", description: "每次消耗1个，为共享收藏新增一颗随机属性战魂印\n【属性范围】一档2.0至4.0点，二档1.0至2.0点，中间值常见、两端少见\n【注意事项】已收藏的战魂印不会被覆盖" },
] as const;
export function spiritUpgradeCost(targetLevel: number): number {
  return Math.max(1, Math.floor(targetLevel / 2));
}
export function spiritStoneMaximum(slot: number): number { return slot < 10 ? 4 : 2; }
export const emptySpiritState = (): SpiritState => ({ owned: [], activeId: null });

export function spiritAttributes(spirit: OwnedSpirit): number[] {
  return SPIRIT_ATTRIBUTES.map(key => (20 + spirit.stones.filter(stone => stone.attribute === key)
    .reduce((sum, stone) => sum + Math.round(stone.points * 10), 0)) / 10);
}
/** Sum of the five hero panel attributes: birth, level, points, equipment, rune stones, transformation, star talents and war soul seals. */
export function heroPanelAttributePoints(input: {
  level: number;
  allocated?: Partial<Record<SpiritAttribute, number>>;
  equipment?: Iterable<{ additionalAttributes?: Partial<Record<SpiritAttribute, number>>; enhancementAttribute?: Partial<Record<SpiritAttribute, number>> }>;
  runes?: Partial<Record<SpiritAttribute, number>>;
  transformation?: Partial<Record<SpiritAttribute, number>>;
  starTalents?: Partial<Record<SpiritAttribute, number>>;
  spirits?: Partial<Record<SpiritAttribute, number>>;
}): Record<SpiritAttribute, number> {
  return Object.fromEntries(SPIRIT_ATTRIBUTES.map(key => {
    let equipment = 0;
    for (const item of input.equipment ?? []) {
      equipment += (item.additionalAttributes?.[key] ?? 0) + (item.enhancementAttribute?.[key] ?? 0);
    }
    return [key, HERO_BIRTH_ATTRIBUTE_POINTS + input.level + (input.allocated?.[key] ?? 0) + equipment
      + (input.runes?.[key] ?? 0) + (input.transformation?.[key] ?? 0)
      + (input.starTalents?.[key] ?? 0) + (input.spirits?.[key] ?? 0)];
  })) as Record<SpiritAttribute, number>;
}
export function warSoulTrueBody(spirit: OwnedSpirit): WarSoulTrueBody | undefined {
  const tier = WAR_SOUL_TRUE_BODY_TIERS.filter(row => spirit.level >= row.level).length;
  if (!tier) return undefined;
  const { amountBps, rounds } = WAR_SOUL_TRUE_BODY_TIERS[tier - 1]!;
  return { tier, attribute: spirit.trueBody ?? "strength", amountBps, rounds };
}
export function activeSpirit(state?: SpiritState): OwnedSpirit | undefined {
  return state?.activeId === null || state?.activeId === undefined ? undefined : state.owned[0];
}
export function spiritLoadout(
  state: SpiritState | undefined,
): SpiritLoadout | undefined {
  const spirit = activeSpirit(state);
  return spirit ? { level: spirit.level, trueBody: warSoulTrueBody(spirit) } : undefined;
}
export function spiritAttributeContribution(state?: SpiritState): Partial<Record<AttributeId, number>> {
  const spirit = activeSpirit(state);
  return spirit ? Object.fromEntries(SPIRIT_ATTRIBUTES.map((key, i) => [key, spiritAttributes(spirit)[i]!])) : {};
}
export function withSpiritAttributes(runes: NonNullable<CharacterBuild["runes"]>, state?: SpiritState): NonNullable<CharacterBuild["runes"]> {
  const attributes = { ...runes.attributes };
  for (const [key, value] of Object.entries(spiritAttributeContribution(state))) {
    attributes[key as AttributeId] = (attributes[key as AttributeId] ?? 0) + value;
  }
  return { ...runes, attributes };
}

/** A new stone: random color, then points by grade. The id is taken first so callers keep their id draw order. */
export function rollSpiritStone(id: string, grade: 1 | 2, randomInt: (exclusiveMaximum: number) => number, random: () => number): SpiritStone {
  return { id, grade, attribute: SPIRIT_ATTRIBUTES[randomInt(5)]!, points: rollSpiritStonePoints(grade, random) };
}

/** Shared seal levels 1-10 grant grade-one stones, higher levels grade-two stones. */
export function spiritStoneGradeForLevel(level: number): 1 | 2 {
  return level <= 10 ? 1 : 2;
}

/** The first 10 slots take grade-one stones only; the rest take grade-two stones only. */
export function spiritSlotGrade(slot: number): 1 | 2 {
  return slot < 10 ? 1 : 2;
}
