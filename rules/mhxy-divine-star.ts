import type { DivineBeastDefinition } from "./divine-beasts";
import { blessingChain, blessingPool } from "./mhxy-blessing";
import { MHXY_SUMMON_SKILLS_ENABLED } from "./mhxy-summon-skills";
import type { SummonRecord } from "./summons";

/**
 * Divine beast star upgrades and the super taotie from the Fantasy Westward Journey PC game, gated by WEGO_MHXY_SUMMON_SKILLS.
 * Rules and nature values are observed from the star-upgrade screen of that game's development test server (2026-06-17). Where it
 * only says "chance" or "increases" without a number, the value lives in MHXY_STAR_TUNING as a provisional WEGO setting.
 */

/** Costs in shendoudou, one for one with divine beast spirits: opening star 1 costs 5; merging two 1-star into 2-star costs 20; merging two 2-star into 3-star costs 39 (PC game total 99 = 4x5 + 2x20 + 39). */
export const DIVINE_STAR_COSTS = { open: 5, merge: { 1: 20, 2: 39 }, nature: 1 } as const;
export const DIVINE_STAR_MAX = 3;
/** From star 2, a fixed extra 200 free attribute points. */
export const DIVINE_STAR_BONUS_POINTS = 200;

export const DIVINE_NATURES = {
  recoil: { label: "击回", star: 1, description: "造成伤害时恢复自身等级×0.5的气血，每次行动一次；不与吸血类技能叠加。" },
  pierce: { label: "洞穿", star: 1, description: "忽略敌方5%的防御与法术防御，忽略值不超过自身伤害或法伤的10%。" },
  lone: { label: "孤胆", star: 1, description: "单人战斗时造成的伤害提高5%。" },
  raid: { label: "急袭", star: 1, description: "战斗开始时，若速度高于场上所有敌方单位，有3%几率对随机敌方发动一次普通攻击。" },
  divine: { label: "神性", star: 1, description: "自身最高的一项属性提高1%。" },
  conceal: { label: "敛息", star: 3, description: "与怪物战斗时，自身更不容易受到攻击。" },
  accord: { label: "同心", star: 3, description: "每回合主人攻击的首目标，自身对其暴击与法术暴击几率增加10%。" },
  vanguard: { label: "下马威", star: 3, description: "进入战斗的第一回合伤害提高10%，第二回合及以后降低15%。" },
  lurk: { label: "蛰伏", star: 3, description: "进入战斗的第一回合必定防御，第二回合及以后伤害提高8%。" },
  mastery: { label: "精通", star: 3, description: "触发法术连击时，第二次有40%几率不降低伤害。" },
  relief: { label: "驰援", star: 3, description: "与怪物战斗时，当前召唤兽被击飞后有50%几率直接上场，气血上限降低30%；被击飞的是神兽时必定触发。每场每名人物一次。" },
  riposte: { label: "反扑", star: 3, description: "与怪物战斗时，有5%几率闪避对方的攻击并立即反击。" },
  cheer: { label: "助威", star: 3, description: "与怪物战斗时，主人造成的所有伤害提高，每次进入战斗随机浮动。" },
} as const;
export type DivineNatureId = keyof typeof DIVINE_NATURES;

export function isDivineNature(value: unknown, star: number): value is DivineNatureId {
  return typeof value === "string" && Object.hasOwn(DIVINE_NATURES, value)
    && DIVINE_NATURES[value as DivineNatureId].star <= star;
}

/** Provisional WEGO settings for chances and values the PC game does not publish. */
export const MHXY_STAR_TUNING = {
  concealRedirectBps: 3_000,
  cheerMinBps: 100,
  cheerMaxBps: 500,
  evolveRoundEndBps: 2_000,
  jungleBps: { 2: 3_000, 3: 5_000 },
  swallowShieldBps: 3_000,
  swallowShieldRounds: 3,
  /** Star 3 bonuses for spirit-water-flood's primary target and cloud-piercing-crush's weakness chance, added on top of the star 2 values. */
  thirdStarPrimaryBonusBps: 1_000,
  thirdStarWeaknessBonusBps: 1_000,
} as const;
/** swallow: final damage +10%, observed on the PC game's demo server. */
export const SWALLOW_DAMAGE_BPS = 1_000;

export interface DivineStar { level: 1 | 2 | 3; nature?: DivineNatureId }

export const TAOTIE_SPECIES_ID = "mhxy-taotie";
export const TAOTIE_MAGIC_SPECIES_ID = "mhxy-taotie-magic";
/** Targeted exchange cost: reuses the divine beast envoy's draw 50 + chosen appearance 40. */
export const TAOTIE_EXCHANGE_COST = 90;
const TAOTIE_APTITUDES = { attack: 1_400, defense: 1_400, speed: 1_300, magic: 1_350, health: 1_350 };

/** Super taotie is not in the divine beast envoy's draw or appearance pools, nor in the training and test summon pools. Aptitudes follow the WEGO divine beast standard. */
export const TAOTIE_BEASTS: readonly DivineBeastDefinition[] = [
  { nativeId: 12_101, speciesId: TAOTIE_SPECIES_ID, name: "超级饕餮", modelId: "mhxy-12101", type: "输出", aptitudes: TAOTIE_APTITUDES,
    innateSkillIds: ["natural-selection", "thriving", "advanced-critical", "regeneration", "advanced-sneak-attack"] },
  { nativeId: 12_101, speciesId: TAOTIE_MAGIC_SPECIES_ID, name: "超级饕餮（法术型）", modelId: "mhxy-12101", type: "输出", aptitudes: TAOTIE_APTITUDES,
    innateSkillIds: ["landslide", "advanced-spell-fluctuation", "advanced-reflection", "regeneration", "advanced-spirit-resonance"] },
];

/** Skills granted by each of the two in-battle evolutions; the models are 12102 and 12103 in order. */
export const TAOTIE_EVOLUTIONS = [
  { modelId: "mhxy-12102", skillIds: ["radiant-shield", "mhxy-super-lifesteal", "mhxy-super-night-combat", "mighty-strength"], abilityIds: [] },
  { modelId: "mhxy-12103", skillIds: ["trample-ravage", "swallow"], abilityIds: ["summon_trample_ravage"] },
] as const;

/**
 * Exclusive skills from star 2. The PC game assigns exclusives per Fantasy Westward Journey divine beast, but WEGO's divine beasts
 * are different species: the two born with shuiman jinshan and taishan yading get the matching upgraded skill, and the rest follow
 * the PC game's "divine beast power" blessing, which upgrades innate skills to super skills: the first three at star 2, all at star 3.
 */
const STAR_EXCLUSIVE: Record<string, string> = {
  [TAOTIE_SPECIES_ID]: "law-of-jungle",
  "native-special-3008": "spirit-water-flood",
  "native-special-3015": "cloud-piercing-crush",
};

export function starSkillIds(summon: Pick<SummonRecord, "speciesId" | "divineStar" | "innateSkillIds">): string[] {
  const level = summon.divineStar?.level ?? 0;
  if (!MHXY_SUMMON_SKILLS_ENABLED || level < 2) return [];
  const exclusive = STAR_EXCLUSIVE[summon.speciesId];
  if (exclusive) return [exclusive];
  const blessed = summon.innateSkillIds.flatMap(id => blessingPool.find(superId => blessingChain(superId).slice(0, -1).includes(id)) ?? []);
  return blessed.slice(0, level === 2 ? 3 : undefined);
}
