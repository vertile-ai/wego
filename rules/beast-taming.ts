import type { BattleUnit } from "./unit";

export const BEAST_TAMING_CATALOG = [
  { id: "rising-dragon", name: "升龙", description: "宠物进行对敌指令后回合末提高10%的伤害结果（物理和法术伤害结果最多提高30%，倒地触发鬼魂、神佑、保命、不屈类效果时清零）" },
  { id: "frenzy", name: "狂战", description: "宠物每次主动攻击最高有30%几率（若将目标击败则100%几率）为自身临时增加（宠物等级×0.5+20）的攻击力，几率受自身力量点数影响（倒地触发鬼魂、神佑、保命、不屈类效果时清零；每回合最多触发一次；最多叠加三次）" },
  { id: "pioneer", name: "先锋", description: "宠物物理攻击时最高有40%几率忽视选中目标20%的防御，几率受自身力量点数影响。" },
  { id: "shield", name: "护盾", description: "宠物受到攻击时有10%几率令所受伤害减半" },
  { id: "steadfast", name: "坚守", description: "宠物参战时临时增加（宠物等级×1+10）的防御，同时受到的物理伤害减免=((宠物等级-30)/5)%+3%" },
  { id: "guard-heart", name: "守心", description: "宠物参战时临时增加（宠物等级×1+10）的法术防御，同时受到的法术伤害减免=((宠物等级-30)/5)%+3%" },
  { id: "chain", name: "连环", description: "宠物携带连击后，出现连击有25%几率再攻击一次；未出现连击则只有一半几率再攻击一次" },
  { id: "victory", name: "乘胜", description: "宠物出现追击时，有30%几率追击敌方气血最低目标。若将追击目标击败则必然再追击，否则有20%几率再追击。最多可再追击两次" },
  { id: "counter", name: "反制", description: "宠物躲避物理攻击时，有40%几率（防御状态下为10%几率）以普通攻击反击对手。如果有反击技能且触发了反击，则有60%几率（防御状态下为10%几率）再对目标追加一次攻击（攻击者有偷袭技能则无法触发反制）" },
  { id: "agility", name: "灵动", description: "宠物携带法术连击后，出现法术连击有20%几率再攻击一次（造成的伤害结果为正常的50%）；未出现法术连击则只有一半几率再攻击一次" },
  { id: "precision", name: "会心", description: "宠物携带必杀类技能时，对选中目标触发物理必杀有30%几率使必杀倍率提高50个百分点。未触发必杀时有15%几率使物理伤害提高50%。" },
  { id: "magic-heart", name: "魔心", description: "宠物携带法术暴击类技能时，对选中目标触发法术暴击有30%几率使暴击倍率提高50个百分点。未暴击时有15%几率使法术伤害加成提高50个百分点。" },
  { id: "focus", name: "专注", description: "使宠物法术波动、高级法术波动技能的波动下限、上限提高15%" },
  { id: "opportunist", name: "伺机", description: "宠物攻击敌方宠物时，若目标本回合没有执行任何对敌指令，则其受的伤害结果会增加30%" },
  { id: "struggle", name: "挣扎", description: "宠物被物理攻击击倒时，100%对攻击者进行一次普通物理攻击后再倒地；攻击对象为人物时，只有50%几率触发（攻击者有偷袭技能则无法触发挣扎）" },
] as const;

export type BeastTamingSkillId = typeof BEAST_TAMING_CATALOG[number]["id"];
export type BeastTamingCheckId = `taming.${BeastTamingSkillId}` | "taming.pioneer-steadfast" | "taming.focus-guard-heart" | "taming.pick";
export interface BeastTamingBattleState {
  skillIds: BeastTamingSkillId[];
  level: number;
  strength: number;
  dragonStacks?: number;
  frenzyStacks?: number;
  /** Round number in which frenzy (kuangzhan) last triggered. */
  frenzyRound?: number;
  shieldRound?: number;
  resetRound?: number;
}

export function isBeastTamingSkillId(value: unknown): value is BeastTamingSkillId {
  return BEAST_TAMING_CATALOG.some(skill => skill.id === value);
}

export function tamingOf(unit: BattleUnit): BeastTamingBattleState | undefined {
  return unit.kind === "summon" ? (unit as import("./unit").SummonUnit).beastTaming
    : unit.kind === "nascent-spirit" ? (unit as import("./unit").NascentSpiritUnit).beastTaming : undefined;
}

/** While the Hualong Ding suppression disables beast-taming skills, no beast-taming skill takes effect. */
export function hasTaming(unit: BattleUnit, id: BeastTamingSkillId): boolean {
  return tamingOf(unit)?.skillIds.includes(id) === true && !unit.hasStatus("tamingLocked");
}

export function tamingDefenseBonus(unit: BattleUnit, kind: string): number {
  const taming = tamingOf(unit);
  return taming && hasTaming(unit, kind === "physical" ? "steadfast" : "guard-heart")
    ? Math.floor(unit.level + 10) : 0;
}

export function tamingReductionBps(unit: BattleUnit, kind: string): number {
  const taming = tamingOf(unit);
  if (!taming || !hasTaming(unit, kind === "physical" ? "steadfast" : "guard-heart")) return 0;
  const extra = unit.hasSummonSkill(kind === "physical" ? "advanced-defense" : "advanced-sturdiness")
    ? Math.max(0, (taming.level - 75) / 7 + 1) * 100 : 0;
  return Math.floor(Math.max(0, ((unit.level - 30) / 5 + 3) * 100) + extra);
}

/** Public material only states that the chance scales with strength and gives a cap; WEGO setting: linear in the share of strength out of a full-strength build. */
export function tamingStrengthChance(unit: BattleUnit, maximumBps: number): number {
  const taming = tamingOf(unit);
  return taming ? Math.floor(maximumBps * Math.min(1, Math.max(0, taming.strength / (10 + unit.level * 6)))) : 0;
}
