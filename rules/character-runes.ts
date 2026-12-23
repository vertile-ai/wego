import type { AttributeId } from "./build";
import type { BaseStats } from "./types";

export const RUNE_ELEMENTS = ["metal", "wood", "water", "fire", "earth"] as const;
export type RuneElement = typeof RUNE_ELEMENTS[number];
export const RUNE_ELEMENT_LABELS = { metal: "金", wood: "木", water: "水", fire: "火", earth: "土" };
export const RUNE_ATTRIBUTES: Record<RuneElement, AttributeId> = {
  metal: "strength", wood: "vitality", water: "agility", fire: "intellect", earth: "guard",
};
export const RUNE_ATTRIBUTE_LABELS = { strength: "力量", vitality: "体质", agility: "敏捷", intellect: "魔力", guard: "耐力" };
export const RUNE_AFFIX_TYPES = ["attack", "defense", "speed", "hp", "mp"] as const;
export type RuneAffixType = typeof RUNE_AFFIX_TYPES[number];
export const RUNE_AFFIX_LABELS: Record<RuneAffixType, string> = { attack: "攻击", defense: "防御", speed: "速度", hp: "气血", mp: "魔法" };
/** The rune system unlocks by character level only; server level plays no part. */
export const RUNE_UNLOCK_LEVEL = 80;
/** Zero stars unlock at level 80, one star at 90, two stars and the second layer at 100, three stars at 110. */
export const RUNE_LEVELS: readonly number[] = [80, 90, 100, 110];
export const RUNE_MAX_STAR = 3;
/** Three grades per star; the top grade is the native cap per star (reference client data, script fushidefine MAIN_ATTR_MAX_VAL: 10, 16, 21, 26). */
export const RUNE_MAIN_VALUES = [[8, 9, 10], [14, 15, 16], [19, 20, 21], [24, 25, 26]] as const;
/** Range of one extra line; only the two layers unlocked at one and two stars, three stars adds none; both layers are the same. All are 1 to 1.3 times the native base (reference client data, script fushidefine SUB_ATTR_VAL and GetSubMaxValue). */
export const RUNE_AFFIX_RANGES: ReadonlyArray<Record<RuneAffixType, readonly [number, number]>> = [
  { attack: [10, 13], defense: [10, 13], speed: [6, 7], hp: [40, 52], mp: [67, 87] },
  { attack: [10, 13], defense: [10, 13], speed: [6, 7], hp: [40, 52], mp: [67, 87] },
];
export const RUNE_ITEMS = {
  sealed: "sealed_character_rune", fragment: "character_rune_fragment", pack: "character_rune_fragment_pack", spirit: "rune_yunling_stone",
} as const;
/** Fragments from a sealed rune or a fragment pack. */
export const RUNE_SEALED_FRAGMENTS = 20;
export const RUNE_PACK_FRAGMENTS = 200;
/** Fragments from right-click dismantling a Yunling stone. */
export const RUNE_SPIRIT_FRAGMENTS = 200;
/** Fragments per main-stat reroll; native script herofushi XILIAN_CONSUME is 320 to 960 by quality, and with quality removed WEGO uses the epic tier. */
export const RUNE_MAIN_WASH_COST = 960;
/** Fragments for zero to one star, one to two stars, two to three stars; native EXPLST is by quality, WEGO uses the epic tier. */
export const RUNE_STAR_COSTS = [720, 1620, 2880] as const;
/** Exchange fragments for one zero-star rune of a chosen element. */
export const RUNE_EXCHANGE_COST = 300;
/** Silver cost to transfer a rune unchanged to another character on the same account. */
export const RUNE_TRANSFER_SILVER = 30_000;
export const GHOST_CHILD_SEAL_DAMAGE = 100;
/** Item definitions of rune materials; order determines item ids, do not reorder. */
export const RUNE_MATERIALS = [
  { itemId: RUNE_ITEMS.pack, label: "符石碎片包", price: 25000, description: `开启获得${RUNE_PACK_FRAGMENTS}个符石碎片；在背包中右键使用。` },
  { itemId: RUNE_ITEMS.sealed, label: "尘封的符石", price: 2500, description: `开启获得${RUNE_SEALED_FRAGMENTS}个符石碎片；在背包中右键使用。` },
  { itemId: RUNE_ITEMS.spirit, label: "蕴灵石", price: 25_000, description: `指定洗炼每次消耗2颗，指定附加属性每次必为指定类型；连续3次指定洗炼未出高档，下次指定洗炼必出高档。也可在背包中右键分解为${RUNE_SPIRIT_FRAGMENTS}个符石碎片。` },
] as const;
/** Rune materials on sale at the trade guild; the Yunling stone has its own source. */
export const RUNE_SHOP = RUNE_MATERIALS.filter(item => item.itemId !== RUNE_ITEMS.spirit);

export interface RuneAffixLine { type: RuneAffixType; value: number; high: boolean }
export interface RuneAffixPending { lineIndex: number; line: RuneAffixLine; target?: RuneAffixType }
export interface RuneAffixLayer {
  lines: RuneAffixLine[];
  selectedType: RuneAffixType;
  /** Failed high-grade count of normal rerolls, stored per extra line. */
  lowStreak: number[];
  /** Failed high-grade count of targeted rerolls; normal rerolls do not reset it. */
  targetFailures: number;
  /** Holds a new candidate until the player accepts or discards it; current lines still come from lines. */
  pending?: RuneAffixPending;
}
export interface CharacterRune {
  id: string; element: RuneElement; star: number; main: number; layers: RuneAffixLayer[];
}
export interface CharacterRuneSet {
  id: string; label: string; slots: Partial<Record<RuneElement, string>>; destinyId?: string;
}
export interface CharacterRuneState { runes: CharacterRune[]; sets: CharacterRuneSet[]; activeSetId: string }
export interface RuneDestiny {
  id: string; label: string; polarity: "yang" | "yin"; elements: RuneElement[]; effect: string; effectImplemented: boolean;
}

const DESTINY_ROWS: Array<[string, string, RuneElement[], string | undefined, string | undefined]> = [
  ["war-god", "战神", ["metal", "wood", "water"], "攻击触发保护时，对原目标的伤害增加20%。", "受击触发保护时，自身分到的伤害减少20%。"],
  ["giant-spirit", "巨灵", ["metal", "wood", "fire"], "对本回合复活的目标，伤害结果提高10%。", "自身气血低于30%时，受到的治疗效果提高20%。"],
  ["celestial", "天尊", ["metal", "wood", "earth"], "一回合内每受到气血上限15%的伤害，下回合伤害结果增加50点，可叠加。", "倒下时有5%几率在本回合内可被治疗法术或治疗特技复活。"],
  ["rakshasa", "罗刹", ["metal", "water", "fire"], "攻击后目标气血低于上限5%，有40%几率追加等于目标当前气血的伤害。", "一回合内损失超过气血上限20%时，回合末有20%几率解除自身封印。"],
  ["monk", "武僧", ["metal", "water", "earth"], "本回合累计受到超过气血上限25%的伤害后，本回合伤害结果增加100点。", "倒下时有5%几率为所有友方目标恢复其气血上限的20%。"],
  ["vajra", "金刚", ["metal", "fire", "earth"], "自身气血低于上限20%时，造成的伤害提高10%。", "自身气血低于30%时，受到的伤害降低10%。"],
  ["night-witch", "夜巫", ["wood", "water", "fire"], "用技能或特技治疗气血低于20%的目标时，额外恢复100气血；用药、持续回血与被动回血不触发。", "自己施加的封印法术被解除时，有10%几率传给一个随机敌方目标。"],
  ["walker", "行者", ["wood", "water", "earth"], "单体治疗法术有10%几率使目标本回合物理防御提高200点。", "单体封印失败后，下次单体封印成功率提高5个百分点，效果不叠加。"],
  ["demon-soul", "魔魂", ["wood", "fire", "earth"], "伤害命中选中目标时，有10%几率追加其当前气血10%的伤害，最多为目标等级的3倍，每回合最多触发一次。", "自身被封印时，受到的伤害减少100点。"],
  ["ghost-child", "鬼童", ["water", "fire", "earth"], "单体复活法术有10%几率给目标附加护盾，吸收量为目标等级×5＋500。", `单体封印法术命中时，附加${GHOST_CHILD_SEAL_DAMAGE}点基础固定伤害，受固定伤害加成。`],
];
export const RUNE_DESTINIES: RuneDestiny[] = DESTINY_ROWS.flatMap(([id, label, elements, yang, yin]) =>
  (["yang", "yin"] as const).map(polarity => ({
    id: `${id}-${polarity}`, label: `${label}·${polarity === "yang" ? "阳" : "阴"}`, elements, polarity,
    effect: (polarity === "yang" ? yang : yin) ?? "二阶效果尚无已核对的原版资料，暂不启用；一阶五维属性可以使用。",
    effectImplemented: (polarity === "yang" ? yang : yin) !== undefined,
  })));

export function emptyRuneState(): CharacterRuneState {
  return { runes: [], sets: [{ id: "set-1", label: "符石方案一", slots: {} }], activeSetId: "set-1" };
}
export function runeMainRange(star: number): [number, number] {
  const values = RUNE_MAIN_VALUES[star]!;
  return [values[0], values[2]];
}
export function runeUpgradeCost(rune: CharacterRune): number {
  // Epic tier of native script herofushi EXPLST.
  return RUNE_STAR_COSTS[rune.star]!;
}
/** Native script fushidefine COST_ATTR_1, COST_ATTR_2. */
export function runeAffixCost(layer: number): number { return layer === 0 ? 55 : 120; }
export function runeDismantleYield(rune: CharacterRune): number {
  return 40 + RUNE_STAR_COSTS.slice(0, rune.star).reduce((sum, cost) => sum + cost, 0) / 2;
}
export function runeStarAvailable(star: number, level: number): boolean {
  const required = RUNE_LEVELS[star];
  return required !== undefined && level >= required;
}
export function runeDestinyStage(state: CharacterRuneState, set: CharacterRuneSet, destiny: RuneDestiny, level: number): number {
  const runes = destiny.elements.map(element => state.runes.find(rune => rune.id === set.slots[element]));
  if (runes.some(rune => !rune || rune.star < 1 || !runeStarAvailable(rune.star, level))) return 0;
  // Native: the second-tier destiny requires all three runes at three stars.
  return runes.every(rune => rune!.star >= 3) ? 2 : 1;
}
export interface RuneContribution {
  attributes: Partial<Record<AttributeId, number>>; stats: Partial<BaseStats>; destinyId?: string;
  affixes: Array<{ runeId: string; layer: number; type: RuneAffixType; value: number; active: boolean }>;
}
export function characterRuneContribution(state: CharacterRuneState | undefined, level: number): RuneContribution {
  const result: RuneContribution = { attributes: {}, stats: {}, affixes: [] };
  if (!state || level < RUNE_UNLOCK_LEVEL) return result;
  const set = state.sets.find(entry => entry.id === state.activeSetId);
  if (!set) return result;
  for (const element of RUNE_ELEMENTS) {
    const rune = state.runes.find(entry => entry.id === set.slots[element]);
    if (!rune || !runeStarAvailable(rune.star, level)) continue;
    const attribute = RUNE_ATTRIBUTES[element];
    result.attributes[attribute] = (result.attributes[attribute] ?? 0) + rune.main;
    rune.layers.forEach((layer, index) => {
      if (index >= rune.star || !runeStarAvailable(index + 1, level)) return;
      const lines = layer.lines.filter(line => line.type === layer.selectedType);
      const value = lines.reduce((sum, line) => sum + line.value, 0);
      if (value > 0) result.affixes.push({ runeId: rune.id, layer: index, type: layer.selectedType, value, active: false });
    });
  }
  for (const type of RUNE_AFFIX_TYPES) {
    const active = result.affixes.filter(line => line.type === type).sort((a, b) => b.value - a.value).slice(0, 3);
    for (const line of active) {
      line.active = true;
      const key = ({ attack: "physicalAttack", defense: "physicalDefense", speed: "speed", hp: "maxHp", mp: "maxMp" } as const)[type];
      result.stats[key] = (result.stats[key] ?? 0) + line.value;
    }
  }
  const destiny = RUNE_DESTINIES.find(entry => entry.id === set.destinyId);
  if (destiny && level >= RUNE_LEVELS[1]!) {
    const stage = runeDestinyStage(state, set, destiny, level);
    if (stage > 0) {
      for (const element of RUNE_ELEMENTS) {
        const positive = destiny.elements.includes(element);
        const attribute = RUNE_ATTRIBUTES[element];
        result.attributes[attribute] = (result.attributes[attribute] ?? 0) + (positive ? 15 : -10);
      }
      if (stage === 2 && destiny.effectImplemented) result.destinyId = destiny.id;
    }
  }
  return result;
}
