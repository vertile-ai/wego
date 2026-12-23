/**
 * MHXY partners: humanoid models from Fantasy Westward Journey (reference client data) serve as partner identities,
 * replacing the removed rare-beast partners. Only non-summon humanoid models with all six native animations (idle, run, cast,
 * attack, hit, down) are included: player characters 1 to 12, new characters 201 to 212, humanoid NPCs and sect master candidates.
 * Names follow that game's runtime NPC table infonpcnet.Info; models missing from the table are named by WEGO after their
 * appearance, and those names are not native names.
 *
 * Each partner picks one core effect and one secondary effect by model and grows over five tiers on a fixed pattern:
 * tier 1 core, tier 2 secondary, tier 3 core at 75%, tier 4 secondary, tier 5 core plus secondary at 75%.
 * Red quality values are 1.25x purple at every tier. Leader trait values match the sanjie mingjiang heroes.
 */

export type MhxyQuality = "purple" | "red";

/** Character trait effects available to partners; key names match NativeTraitEffects. */
export type MhxyEffect =
  | "speedBps" | "sealHitBps" | "sealResistanceBps" | "criticalBps" | "dodgeBps" | "healingReceivedBps"
  | "damageDealtBps" | "damageReductionBps" | "damagePerTenRageBps" | "lowHpDamageMaxBps" | "lowHpReductionMaxBps"
  | "highHpDamageBps" | "hitRageBps" | "initialRage" | "knockdownRage" | "wineRageBps" | "medicineBps" | "roundRegenBps";

/** Base value per step at purple quality; matches the per-tier value of purple sanjie mingjiang heroes. */
export const MHXY_EFFECT_UNITS: Readonly<Record<MhxyEffect, number>> = {
  speedBps: 200, sealHitBps: 200, sealResistanceBps: 200, criticalBps: 150, dodgeBps: 150, healingReceivedBps: 400,
  damageDealtBps: 150, damageReductionBps: 200, damagePerTenRageBps: 40, lowHpDamageMaxBps: 300, lowHpReductionMaxBps: 600,
  highHpDamageBps: 300, hitRageBps: 2_000, initialRage: 10, knockdownRage: 6, wineRageBps: 2_000, medicineBps: 800, roundRegenBps: 80,
};

export type MhxyLeaderField = "moveSpeed" | "journalDrop" | "specialSkillToken" | "forgeLuck" | "encounterRate" | "treasureRare";
export type MhxyLeaderBattle = "damageDealt" | "damageTaken" | "speed" | "sealResistance" | "healingPower"
  | "physicalCritical" | "magicCritical" | "physicalDodge" | "magicDodge" | "initialRage";

export interface MhxyPartner {
  /** Fantasy Westward Journey model id. */
  modelId: number;
  name: string;
  quality: MhxyQuality;
  race: "human" | "demon" | "immortal";
  traitName: string;
  core: MhxyEffect;
  secondary: MhxyEffect;
  leader: {
    name: string;
    field: [MhxyLeaderField, number];
    dungeon: ["tower" | "zhenmo" | "yijie" | "wild" | "hero-dungeon" | "pvp", "dealt" | "taken", number];
    battle: [MhxyLeaderBattle, number];
  };
  /** Token item id, assigned in table order from 15700; removing or editing partners does not renumber the rest. */
  tokenEntityId: number;
}

type Field = MhxyPartner["leader"]["field"];
type Dungeon = MhxyPartner["leader"]["dungeon"];
type Battle = MhxyPartner["leader"]["battle"];
const move: Field = ["moveSpeed", 3000];
const journal: Field = ["journalDrop", 3500];
const token: Field = ["specialSkillToken", 3500];
const forge: Field = ["forgeLuck", 3000];
const encounter: Field = ["encounterRate", 4000];
const avoid: Field = ["encounterRate", -4000];
const treasure: Field = ["treasureRare", 3500];
const dealt = (where: Dungeon[0]): Dungeon => [where, "dealt", where === "pvp" ? 400 : where === "hero-dungeon" ? 800 : 1000];
const taken = (where: Dungeon[0]): Dungeon => [where, "taken", where === "pvp" ? 400 : where === "hero-dungeon" ? 800 : 1000];
const b = {
  dealt: ["damageDealt", 400], taken: ["damageTaken", 400], speed: ["speed", 400], seal: ["sealResistance", 700],
  heal: ["healingPower", 600], healHigh: ["healingPower", 700], pCrit: ["physicalCritical", 300], mCrit: ["magicCritical", 300],
  pDodge: ["physicalDodge", 400], mDodge: ["magicDodge", 400], rage: ["initialRage", 15],
} as const satisfies Record<string, Battle>;

let nextTokenEntityId = 15700;
const p = (
  modelId: number, name: string, quality: MhxyQuality, race: MhxyPartner["race"], traitName: string,
  core: MhxyEffect, secondary: MhxyEffect, leaderName: string, field: Field, dungeon: Dungeon, battle: Battle,
): MhxyPartner => ({
  modelId, name, quality, race, traitName, core, secondary,
  leader: { name: leaderName, field, dungeon, battle: [...battle] as Battle }, tokenEntityId: nextTokenEntityId++,
});

export const MHXY_PARTNERS: readonly MhxyPartner[] = [
  // Player characters: named after the appearance of the twelve starting characters of Fantasy Westward Journey.
  p(1, "逍遥生", "purple", "human", "逍遥", "criticalBps", "speedBps", "逍遥游", move, dealt("yijie"), b.mCrit),
  p(2, "剑侠客", "purple", "human", "剑心", "damageDealtBps", "criticalBps", "仗剑", token, dealt("tower"), b.pCrit),
  p(3, "飞燕女", "purple", "human", "燕舞", "speedBps", "dodgeBps", "燕回", move, dealt("wild"), b.speed),
  p(4, "英女侠", "purple", "human", "侠骨", "highHpDamageBps", "speedBps", "英姿", encounter, dealt("pvp"), b.pCrit),
  p(5, "巨魔王", "purple", "demon", "魔威", "damagePerTenRageBps", "initialRage", "魔焰", encounter, dealt("zhenmo"), b.rage),
  p(6, "虎头怪", "purple", "demon", "虎躯", "lowHpReductionMaxBps", "hitRageBps", "虎啸", forge, taken("tower"), b.taken),
  p(7, "狐美人", "purple", "demon", "狐媚", "sealHitBps", "dodgeBps", "魅惑", token, dealt("pvp"), b.mDodge),
  p(8, "骨精灵", "purple", "demon", "白骨", "lowHpDamageMaxBps", "criticalBps", "骨刃", treasure, dealt("hero-dungeon"), b.pCrit),
  p(9, "神天兵", "purple", "immortal", "天兵", "damageReductionBps", "knockdownRage", "天兵阵", journal, taken("zhenmo"), b.taken),
  p(10, "龙太子", "purple", "immortal", "龙裔", "damageDealtBps", "sealResistanceBps", "龙吟", treasure, dealt("yijie"), b.mCrit),
  p(11, "舞天姬", "purple", "immortal", "天舞", "healingReceivedBps", "speedBps", "飞天", journal, taken("hero-dungeon"), b.healHigh),
  p(12, "玄彩娥", "purple", "immortal", "彩娥", "roundRegenBps", "sealResistanceBps", "霓裳", forge, taken("pvp"), b.heal),
  // New characters: 201, 205 and 209 are identified from layered exports of their two weapon types (sword and greatsword,
  // orb and crossbow, staff and crossbow); 212 is confirmed by vo_sxs in the sound config and staff weapon sounds; the rest are
  // inferred from appearance.
  p(201, "偃无师", "purple", "human", "偃术", "damageReductionBps", "damageDealtBps", "机关", forge, taken("yijie"), b.taken),
  p(203, "巫蛮儿", "purple", "human", "巫蛮", "sealHitBps", "medicineBps", "蛮荒", treasure, dealt("zhenmo"), b.mCrit),
  p(205, "杀破狼", "purple", "demon", "破军", "knockdownRage", "damagePerTenRageBps", "贪狼", encounter, dealt("wild"), b.rage),
  p(207, "鬼潇潇", "purple", "demon", "幽魂", "dodgeBps", "lowHpDamageMaxBps", "鬼步", avoid, dealt("pvp"), b.pDodge),
  p(208, "影精灵", "purple", "demon", "暗影", "criticalBps", "dodgeBps", "影袭", token, dealt("hero-dungeon"), b.pCrit),
  p(209, "羽灵神", "purple", "immortal", "羽灵", "speedBps", "criticalBps", "灵羽", move, dealt("tower"), b.speed),
  p(211, "桃夭夭", "purple", "immortal", "桃夭", "healingReceivedBps", "roundRegenBps", "桃花", journal, taken("wild"), b.healHigh),
  p(212, "孙小圣", "purple", "immortal", "赤焰", "highHpDamageBps", "initialRage", "烈焰", encounter, dealt("tower"), b.dealt),
  // Humanoid NPCs and sect master candidates: named by WEGO after their appearance.
  p(3011, "绿林好汉", "purple", "human", "绿林", "damagePerTenRageBps", "hitRageBps", "落草", encounter, dealt("wild"), b.rage),
  p(3012, "铁匠", "purple", "human", "千锤", "damageReductionBps", "wineRageBps", "百炼", forge, taken("tower"), b.taken),
  p(3013, "货郎", "purple", "human", "货郎担", "medicineBps", "speedBps", "走街", treasure, taken("wild"), b.heal),
  p(3015, "郑镖头", "purple", "human", "守关", "damageReductionBps", "sealResistanceBps", "据守", journal, taken("zhenmo"), b.taken),
  p(3021, "店小二", "purple", "human", "书香", "sealResistanceBps", "healingReceivedBps", "苦读", journal, taken("yijie"), b.seal),
  p(3027, "大唐总管", "purple", "human", "总管", "medicineBps", "healingReceivedBps", "调度", forge, taken("hero-dungeon"), b.heal),
  p(3031, "空度禅师", "red", "immortal", "南极寿", "roundRegenBps", "healingReceivedBps", "延寿", journal, taken("tower"), b.healHigh),
  p(3032, "长枪卫士", "purple", "human", "长枪", "highHpDamageBps", "criticalBps", "枪阵", encounter, dealt("zhenmo"), b.pCrit),
  p(3038, "马副将", "purple", "immortal", "紫甲", "damageReductionBps", "criticalBps", "天兵", token, dealt("tower"), b.dealt),
  p(3039, "钟馗", "red", "human", "捉鬼", "damageDealtBps", "knockdownRage", "斩鬼", encounter, dealt("zhenmo"), b.dealt),
  p(3040, "巫医", "purple", "demon", "巫蛊", "sealHitBps", "roundRegenBps", "巫祝", treasure, dealt("yijie"), b.mCrit),
  p(3043, "菩提祖师", "purple", "immortal", "云游", "sealResistanceBps", "speedBps", "拂尘", move, taken("yijie"), b.seal),
  p(3044, "小厮", "purple", "human", "跑腿", "speedBps", "medicineBps", "伶俐", move, dealt("hero-dungeon"), b.speed),
  p(3045, "教书先生", "purple", "human", "师道", "healingReceivedBps", "sealResistanceBps", "传道", journal, taken("pvp"), b.seal),
  p(3048, "西梁女王", "red", "human", "女王", "sealHitBps", "healingReceivedBps", "女儿国", token, dealt("pvp"), b.mDodge),
  p(3049, "笑面和尚", "purple", "human", "大肚", "lowHpReductionMaxBps", "roundRegenBps", "化缘", treasure, taken("tower"), b.heal),
  p(3050, "嫦娥", "purple", "immortal", "飞天", "dodgeBps", "healingReceivedBps", "天衣", move, taken("hero-dungeon"), b.mDodge),
  p(3052, "大大王", "purple", "demon", "赤发", "lowHpDamageMaxBps", "hitRageBps", "鬼火", encounter, dealt("tower"), b.rage),
  p(3053, "白象王", "red", "demon", "象力", "lowHpReductionMaxBps", "damagePerTenRageBps", "象群", forge, taken("zhenmo"), b.taken),
  p(3057, "三大王", "purple", "demon", "雷翼", "speedBps", "damageDealtBps", "振翅", move, dealt("wild"), b.speed),
  p(3059, "观音姐姐", "red", "immortal", "慈航", "healingReceivedBps", "sealResistanceBps", "普渡", journal, taken("pvp"), b.healHigh),
  p(3060, "村姑", "purple", "human", "采桑", "medicineBps", "roundRegenBps", "田园", forge, taken("wild"), b.heal),
  p(3062, "镇元大仙", "red", "immortal", "长眉", "sealResistanceBps", "roundRegenBps", "仙府", treasure, taken("yijie"), b.seal),
  p(3066, "灯神", "purple", "demon", "神灯", "medicineBps", "dodgeBps", "许愿", treasure, dealt("hero-dungeon"), b.mDodge),
  p(3069, "孙婆婆", "purple", "human", "宫闱", "sealHitBps", "sealResistanceBps", "深宫", token, dealt("pvp"), b.seal),
  p(3074, "东海龙王", "red", "immortal", "龙宫", "damageDealtBps", "criticalBps", "兴云", treasure, dealt("zhenmo"), b.mCrit),
  p(3126, "巫奎虎", "purple", "demon", "幽冥", "lowHpDamageMaxBps", "damageReductionBps", "冥兵", avoid, dealt("tower"), b.dealt),
  p(3127, "地涌夫人", "purple", "immortal", "剑舞", "criticalBps", "highHpDamageBps", "剑影", move, dealt("pvp"), b.pCrit),
  p(3128, "二郎神", "purple", "immortal", "银甲", "damageReductionBps", "hitRageBps", "神甲", journal, taken("tower"), b.taken),
  p(3140, "天女魃", "red", "demon", "紫焰", "damageDealtBps", "sealHitBps", "妖焰", token, dealt("yijie"), b.mCrit),
  p(3141, "小夫子", "purple", "human", "机巧", "damageDealtBps", "highHpDamageBps", "神机", forge, dealt("zhenmo"), b.dealt),
  p(3142, "齐天大圣", "purple", "demon", "灵猴", "speedBps", "knockdownRage", "攀援", move, dealt("wild"), b.speed),
  p(3185, "金袍帝君", "red", "immortal", "帝威", "sealResistanceBps", "damageReductionBps", "帝君", journal, taken("pvp"), b.seal),
  p(3186, "力士金刚", "purple", "immortal", "金刚", "damageReductionBps", "initialRage", "护法", encounter, taken("zhenmo"), b.taken),
  p(3187, "小白龙", "purple", "immortal", "龙女", "healingReceivedBps", "dodgeBps", "龙珠", treasure, taken("hero-dungeon"), b.heal),
  p(3188, "八戒", "red", "immortal", "钉耙", "lowHpReductionMaxBps", "wineRageBps", "贪吃", treasure, taken("wild"), b.taken),
  p(3189, "斗战行者", "red", "immortal", "大圣", "damagePerTenRageBps", "speedBps", "齐天", token, dealt("tower"), b.pCrit),
  p(3216, "少年剑客", "purple", "human", "少年", "highHpDamageBps", "knockdownRage", "出鞘", encounter, dealt("hero-dungeon"), b.pCrit),
  p(3217, "白发剑仙", "red", "immortal", "剑仙", "criticalBps", "damageDealtBps", "御剑", move, dealt("yijie"), b.pCrit),
  p(3218, "白衣童子", "purple", "immortal", "童心", "roundRegenBps", "speedBps", "侍药", forge, taken("tower"), b.heal),
  p(3226, "夜叉力士", "purple", "demon", "夜叉", "damagePerTenRageBps", "lowHpReductionMaxBps", "巡海", encounter, dealt("zhenmo"), b.rage),
  p(3238, "蓝衣剑客", "purple", "human", "蓝锋", "criticalBps", "hitRageBps", "流云", move, dealt("pvp"), b.pDodge),
  p(3258, "虎爪武士", "purple", "demon", "虎爪", "knockdownRage", "criticalBps", "撕裂", encounter, dealt("wild"), b.pCrit),
  p(3259, "白衣女侠", "purple", "human", "白衣", "dodgeBps", "highHpDamageBps", "飘雪", avoid, dealt("pvp"), b.pDodge),
  p(3306, "师爷", "purple", "human", "运筹", "sealHitBps", "speedBps", "出谋", journal, dealt("hero-dungeon"), b.seal),
  p(3318, "夜行刺客", "purple", "human", "夜行", "criticalBps", "lowHpDamageMaxBps", "暗杀", avoid, dealt("yijie"), b.pCrit),
  p(4114, "猫耳少年", "purple", "demon", "猫步", "dodgeBps", "speedBps", "轻盈", move, dealt("wild"), b.pDodge),
  p(4125, "山野童子", "purple", "human", "山野", "roundRegenBps", "medicineBps", "采药", treasure, taken("wild"), b.heal),
  p(5225, "黑衣少侠", "purple", "human", "黑衣", "highHpDamageBps", "hitRageBps", "孤行", token, dealt("hero-dungeon"), b.pCrit),
  p(5256, "苗疆女将", "purple", "human", "苗疆", "sealHitBps", "damageReductionBps", "蛊阵", forge, dealt("zhenmo"), b.mCrit),
  p(5642, "机甲武士", "purple", "human", "机甲", "damageReductionBps", "lowHpReductionMaxBps", "铁壁", forge, taken("tower"), b.taken),
  p(5797, "白衣公子", "purple", "human", "公子", "medicineBps", "criticalBps", "风雅", journal, dealt("hero-dungeon"), b.mCrit),
];

/** Tokens of the chosen MHXY partner received per origin spirit exchanged: exactly enough to unlock it and raise it to tier 2. */
export const ORIGIN_SPIRIT_PARTNER_TOKENS = 3;

export const mhxyPartnerId = (entry: Pick<MhxyPartner, "modelId">) => `htz-mhxy-${entry.modelId}` as const;

export const MHXY_PARTNER_IDS: readonly `htz-${string}`[] = MHXY_PARTNERS.map(mhxyPartnerId);

export function mhxyPartner(characterId: string): MhxyPartner | undefined {
  return MHXY_PARTNERS.find(entry => mhxyPartnerId(entry) === characterId);
}
