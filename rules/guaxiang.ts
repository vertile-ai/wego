import type { BaseStats } from "./types";

/** Every character has a fixed six guaxiang slots. */
export const GUAXIANG_SLOT_COUNT = 6;
/** At most three guaxiang of the same type count toward stats per character; special effects do not stack, each type counts once. */
export const GUAXIANG_STAT_LIMIT_PER_TYPE = 3;
/** Bagua stone: one stone opens a random guaxiang, five stones open a chosen guaxiang. */
export const GUAXIANG_STONE_ITEM = "bagua_stone";
export const GUAXIANG_RANDOM_COST = 1;
export const GUAXIANG_CHOSEN_COST = 5;
/** Placeholder silver price for the bagua stone; final price undecided. */
export const GUAXIANG_STONE_PRICE = 1000;

export const GUAXIANG_IDS = ["hp", "spirit", "defense", "attack", "speed", "mp", "healing", "abnormal"] as const;
export type GuaxiangId = typeof GUAXIANG_IDS[number];
/** The character's six slots; null means empty. */
export type CharacterGuaxiangState = Array<GuaxiangId | null>;

export interface GuaxiangDefinition {
  id: GuaxiangId;
  label: string;
  itemId: string;
  /** Stats from up to three counted guaxiang, full values only. The HP guaxiang adds base HP, and final HP is "base HP x bonus" together with percentage bonuses such as Qiangshen Shu and Qiangzhuang. */
  stats: Partial<BaseStats>;
  /** Chinese description of the panel stats. */
  statText: string;
  effect: string;
  /** Panel part of the special effect, counted once (not used at runtime). */
  effectStats?: Partial<BaseStats>;
  /** Battle passive id of the special effect; pure panel effects have none. */
  passiveId?: string;
  /** Passive id for when the base stat itself needs a battle check; repeated per counted guaxiang (at most three). */
  statPassiveId?: string;
}

export const GUAXIANG: readonly GuaxiangDefinition[] = [
  { id: "hp", statText: "基础气血+110", label: "气血卦象", itemId: "guaxiang_hp", stats: { maxHp: 110 },
    effect: "使用特技消耗的愤怒减少10%；与装备神通「愤怒」共存时本效果失效，气血属性保留。", passiveId: "gua_rage_discount" },
  { id: "spirit", statText: "灵力+21", label: "灵力卦象", itemId: "guaxiang_spirit", stats: { spiritualPower: 21 },
    effect: "对敌方非人物单位，法术伤害结果增加（等级÷2+20）。", passiveId: "gua_spirit_bonus" },
  { id: "defense", statText: "防御+35", label: "防御卦象", itemId: "guaxiang_defense", stats: { physicalDefense: 35 },
    effect: "封印成功率与抗封印成功率各增加5%。", effectStats: { sealHitBps: 500, sealResistanceBps: 500 } },
  { id: "attack", statText: "攻击+40", label: "攻击卦象", itemId: "guaxiang_attack", stats: { physicalAttack: 40 },
    effect: "普通攻击击倒目标后，25%几率追击下一个目标。", passiveId: "gua_chase" },
  { id: "speed", statText: "速度+22", label: "速度卦象", itemId: "guaxiang_speed", stats: { speed: 22 },
    effect: "获得非特殊增益状态时，5%几率使其回合数加1。", passiveId: "gua_buff_extend" },
  { id: "mp", statText: "魔法+300", label: "魔法卦象", itemId: "guaxiang_mp", stats: { maxMp: 300 },
    effect: "使用技能时20%几率不消耗魔法，与装备「冥想」各自独立判定。", passiveId: "gua_mana_free" },
  { id: "healing", statText: "受到治疗效果+5%", label: "受疗卦象", itemId: "guaxiang_healing", stats: { healingReceivedBps: 500 },
    effect: "每回合前三次增加愤怒时，额外增加该次增加量的7%再加1点。", passiveId: "gua_rage_bonus" },
  { id: "abnormal", statText: "异常10%回合-1", label: "异常卦象", itemId: "guaxiang_abnormal", stats: {},
    effect: "使用师门技能（含御魂法诀）的恢复效果增加20%；特技、神技的恢复不受影响。", statPassiveId: "gua_abnormal_shorten", passiveId: "gua_heal_boost" },
];

const byId = new Map(GUAXIANG.map(entry => [entry.id, entry]));
const byItem = new Map(GUAXIANG.map(entry => [entry.itemId, entry]));
export function guaxiangDefinition(id: string): GuaxiangDefinition | undefined { return byId.get(id as GuaxiangId); }
export function guaxiangByItem(itemId: string): GuaxiangDefinition | undefined { return byItem.get(itemId); }

export function emptyGuaxiangState(): CharacterGuaxiangState {
  return Array.from({ length: GUAXIANG_SLOT_COUNT }, () => null);
}

export interface GuaxiangContribution {
  stats: Partial<BaseStats>;
  /** Guaxiang effect ids to add to the unit's passive list, at most one per type. */
  passiveIds: string[];
}

/** Folds the six slots into panel stats and battle effects; at most three per stat type, effects do not stack. */
export function characterGuaxiangContribution(state: CharacterGuaxiangState | undefined): GuaxiangContribution {
  const stats: Record<string, number> = {};
  const passiveIds: string[] = [];
  const add = (values: Partial<BaseStats> | undefined, times: number) => {
    for (const [key, amount] of Object.entries(values ?? {})) stats[key] = (stats[key] ?? 0) + (amount as number) * times;
  };
  for (const definition of GUAXIANG) {
    const count = (state ?? []).filter(entry => entry === definition.id).length;
    if (count === 0) continue;
    add(definition.stats, Math.min(count, GUAXIANG_STAT_LIMIT_PER_TYPE));
    add(definition.effectStats, 1);
    if (definition.statPassiveId) {
      for (let index = 0; index < Math.min(count, GUAXIANG_STAT_LIMIT_PER_TYPE); index += 1) passiveIds.push(definition.statPassiveId);
    }
    if (definition.passiveId) passiveIds.push(definition.passiveId);
  }
  return { stats: stats as Partial<BaseStats>, passiveIds };
}

/** While the equipment passive "Fennu" is present, the HP guaxiang's cost-reduction effect is disabled; everything else is unaffected. */
export function guaxiangPassiveIdsFor(contribution: GuaxiangContribution, equipmentPassiveIds: readonly string[]): string[] {
  return equipmentPassiveIds.includes("rage_cost_discount")
    ? contribution.passiveIds.filter(id => id !== "gua_rage_discount")
    : contribution.passiveIds;
}
