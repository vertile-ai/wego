import type { AbilityDefinition, AbilityEffect, AbilityId, TargetSide } from "./types";

/**
 * Registry of equipment divine skills (rage skills). It covers every entry of the reference catalog.
 *
 * Three hard rules:
 *
 * 1. A divine skill is an ordinary unlocked command that costs rage, not a client shortcut.
 * 2. It carries only the `rage` tag: physical seals and spell seals must not block divine skills; only full seals or divine skill seals can.
 * 3. Rage cost is paid only after targets are chosen; no rage is spent if any precondition check fails.
 *
 * Costs and restore formulas given in the native text are implemented from that source; damage coefficients not yet recovered
 * keep using WEGO settings. Skills removed by WEGO setting are not registered.
 */

const ALL_ALLIES = 5;
const ALL_ENEMIES = 5;

/**
 * Skill ids are namespaced: sect skills use `sect_`, set actives `set_`,
 * and divine skills likewise use the `rage_` prefix. The stable id from the reference catalog stays on `id`,
 * and the prefixed one goes into the registry; otherwise generic words such as `slow` or `clear_mind`
 * would collide with existing skills.
 */
export const RAGE_ABILITY_ID_PREFIX = "rage_";

/** WEGO rule: attack, defense and speed divine skills last the whole battle. This value does not count down. */
export const WHOLE_BATTLE_ROUNDS = 99;

export function isWholeBattleRageStatus(skillId: string | undefined, rounds: number): boolean {
  return rounds >= WHOLE_BATTLE_ROUNDS && isRageAbilityId(skillId);
}

export function rageAbilityIdOf(stableId: string): string {
  return `${RAGE_ABILITY_ID_PREFIX}${stableId}`;
}

interface RageAbilitySpec {
  id: string;
  referenceName: string;
  rageCost: number;
  targetSide: TargetSide;
  targetKind?: AbilityDefinition["targetKind"];
  maximumTargets: number;
  minimumTargets?: number;
  randomTargetCount?: { minimum: number; maximum: number };
  targetSelection?: AbilityDefinition["targetSelection"];
  /** Each hit resolves as single-target, without the group attack coefficient. */
  ignoresGroupAttackRule?: boolean;
  targetConditions?: AbilityDefinition["targetConditions"];
  /** Can only be used on other teammates, not on oneself. */
  excludesSelf?: boolean;
  description: string;
  effect?: AbilityEffect;
}

/** 4.1 Healing, revival, control removal and resource restore */
const recoverySpecs: readonly RageAbilitySpec[] = [
  {
    id: "heal_mind", referenceName: "愈心诀", rageCost: 60,
    targetSide: "ally", maximumTargets: 1,
    description: "为一名己方单位恢复气血，恢复量为 500＋目标气血上限的 6%。",
    effect: { kind: "heal", amount: 500, maxHpBps: 600 },
  },
  {
    id: "heal_life", referenceName: "愈命诀", rageCost: 90,
    targetSide: "ally", maximumTargets: 1,
    description: "为一名己方单位恢复气血，恢复量为 700＋目标气血上限的 9%。",
    effect: { kind: "heal", amount: 700, maxHpBps: 900 },
  },
  {
    id: "restore_mana", referenceName: "归气诀", rageCost: 50,
    targetSide: "none", maximumTargets: 0,
    description: "恢复自身魔法，恢复量为自身等级 × 5＋魔法上限的 10%。",
    effect: { kind: "manaRestore", amount: 0, perTargetLevel: 5, maxMpBps: 1_000, applyTo: "source" },
  },
  {
    id: "restore_spirit", referenceName: "归神诀", rageCost: 80,
    targetSide: "none", maximumTargets: 0,
    description: "恢复自身魔法，恢复量为自身等级 × 10＋魔法上限的 15%。",
    effect: { kind: "manaRestore", amount: 0, perTargetLevel: 10, maxMpBps: 1_500, applyTo: "source" },
  },
  {
    id: "self_recover", referenceName: "回气术", rageCost: 60,
    targetSide: "none", maximumTargets: 0,
    description: "恢复自身气血上限的 25%，最多恢复自身等级 × 12。",
    effect: { kind: "heal", amount: 0, maxHpBps: 2_500, maximumPerTargetLevel: 12, applyTo: "source" },
  },
  {
    id: "greater_self_recover", referenceName: "回天术", rageCost: 130,
    targetSide: "none", maximumTargets: 0,
    description: "恢复自身气血上限的 50%，最多恢复自身等级 × 20。",
    effect: { kind: "heal", amount: 0, maxHpBps: 5_000, maximumPerTargetLevel: 20, applyTo: "source" },
  },
  {
    id: "group_rainfall", referenceName: "天降甘霖", rageCost: 140,
    targetSide: "ally", maximumTargets: ALL_ALLIES,
    description: "恢复己方全体存活单位气血上限的 25%，每个目标最多恢复其等级 × 15。",
    effect: { kind: "heal", amount: 0, maxHpBps: 2_500, maximumPerTargetLevel: 15 },
  },
  {
    id: "soul_recall", referenceName: "唤魂诀", rageCost: 75,
    targetSide: "ally", maximumTargets: 1, targetConditions: ["downed"],
    description: "复活倒地队友，回复气血 150＋最大气血的 5%，恢复气血上限 250＋最大气血的 30%，两项各不超过目标等级 × 10。",
    effect: {
      kind: "revive", hpAmount: 150, hpPercentBps: 500, maximumPerTargetLevel: 10,
      injuryAmount: 250, injuryMaxHpBps: 3_000, maximumInjuryPerTargetLevel: 10,
    },
  },
  {
    id: "life_return", referenceName: "回生之术", rageCost: 110,
    targetSide: "ally", maximumTargets: 1, targetConditions: ["downed"],
    description: "复活倒地队友，回复气血 300＋最大气血的 15%，恢复气血上限为最大气血的 75%，两项各不超过目标等级 × 18。",
    effect: {
      kind: "revive", hpAmount: 300, hpPercentBps: 1_500, maximumPerTargetLevel: 18,
      injuryMaxHpBps: 7_500, maximumInjuryPerTargetLevel: 18,
    },
  },
  {
    id: "phoenix_return", referenceName: "涅槃重生", rageCost: 150,
    targetSide: "ally", maximumTargets: ALL_ALLIES, targetConditions: ["downed"],
    description: "复活己方倒地队友并恢复其全部气血和气血上限；施法者的魔法降为0，气血与气血上限降为1。同场每次使用后，下次使用的基础怒气消耗增加20点。",
    effect: { kind: "phoenixReturn" },
  },
  {
    id: "clear_mind", referenceName: "清心术", rageCost: 40,
    targetSide: "ally", maximumTargets: 1,
    description: "清除一名队友身上的负面状态。",
    effect: { kind: "cleanse", mode: "negative" },
  },
  {
    id: "calm_mind", referenceName: "净心术", rageCost: 70,
    targetSide: "ally", maximumTargets: 1,
    description: "解除一名己方单位的异常状态，恢复其气血上限的 25%（最多为目标等级 × 12），并提高 15% 抗封印能力，持续 2 回合。",
    effect: {
      kind: "sequence",
      effects: [
        { kind: "cleanse", mode: "negative" },
        { kind: "heal", amount: 0, maxHpBps: 2_500, maximumPerTargetLevel: 12 },
        { kind: "status", statusId: "sealWard", remainingRounds: 2, amountBps: 1_500 },
      ],
    },
  },
  {
    id: "group_clear_mind", referenceName: "群体清心", rageCost: 100,
    targetSide: "ally", maximumTargets: ALL_ALLIES,
    description: "清除全体队友身上的负面状态。",
    effect: { kind: "cleanse", mode: "negative" },
  },
  {
    id: "group_calm_mind", referenceName: "群体净心", rageCost: 145,
    targetSide: "ally", maximumTargets: ALL_ALLIES,
    // Reference tables 01343 and 01344 match the observed 99/119/129 caps. The older 10% and 8x text is stale.
    description: "解除己方全体单位的异常状态，并恢复各目标气血上限的 15%，每个目标最多恢复其等级 × 12。",
    effect: {
      kind: "sequence",
      effects: [
        { kind: "cleanse", mode: "negative" },
        { kind: "heal", amount: 0, maxHpBps: 1_500, maximumPerTargetLevel: 12 },
      ],
    },
  },
  {
    id: "vajra_glare", referenceName: "金刚怒目", rageCost: 60,
    targetSide: "ally", maximumTargets: 1, excludesSelf: true,
    description: "消耗自己 60 点愤怒，让一名队友获得 60 点愤怒；不能对自己使用。",
    effect: { kind: "rageRestore", amount: 60 },
  },
  {
    id: "mind_unity", referenceName: "心神合一", rageCost: 100,
    targetSide: "ally", maximumTargets: ALL_ALLIES,
    description: "恢复己方全体单位魔法上限的 30%，每个目标最多恢复其等级 × 8。",
    effect: { kind: "manaRestore", amount: 0, maxMpBps: 3_000, maximumPerTargetLevel: 8 },
  },
  {
    id: "group_calm_spirit", referenceName: "群体安神", rageCost: 140,
    targetSide: "ally", maximumTargets: ALL_ALLIES,
    description: "使己方所有存活单位在本回合免疫异常状态。",
    effect: { kind: "status", statusId: "abnormalImmune", remainingRounds: 1 },
  },
  {
    id: "beast_command", referenceName: "驭兽诀", rageCost: 80,
    targetSide: "ally", targetKind: "summon", maximumTargets: 1,
    description: "使一只己方召唤兽立即额外执行一次已下达的对敌攻击或技能指令；未下达对敌指令时执行普通攻击，不占用它本回合的正常出手。",
  },
];

/** 4.2 Buffs, damage reduction, disruption and tactical actions */
const tacticalSpecs: readonly RageAbilitySpec[] = [
  {
    id: "rage_tax", referenceName: "魔音摄心", rageCost: 60,
    targetSide: "enemy", maximumTargets: 1,
    description: "目标消耗的愤怒与魔法加倍，持续 3 回合；挂上时目标本回合已出手则多持续 1 回合。",
    effect: { kind: "status", statusId: "rageTaxed", remainingRounds: 3, amountBps: 20_000 },
  },
  {
    id: "incite", referenceName: "激励", rageCost: 40,
    targetSide: "ally", maximumTargets: 1,
    description: "提高一名己方单位 10% 物理攻击，持续到战斗结束，效果不叠加。",
    effect: { kind: "status", statusId: "attackUp", remainingRounds: WHOLE_BATTLE_ROUNDS, amountBps: 1_000, attackScope: "physical" },
  },
  {
    id: "group_incite", referenceName: "群体激励", rageCost: 70,
    targetSide: "ally", maximumTargets: ALL_ALLIES,
    description: "提高己方全体单位 5% 物理攻击，持续到战斗结束，效果不叠加。",
    effect: { kind: "status", statusId: "attackUp", remainingRounds: WHOLE_BATTLE_ROUNDS, amountBps: 500, attackScope: "physical" },
  },
  {
    id: "guard", referenceName: "守护", rageCost: 40,
    targetSide: "ally", maximumTargets: 1,
    description: "提高一名己方单位 10% 物理防御，持续到战斗结束，效果不叠加。",
    effect: { kind: "status", statusId: "defenseUp", remainingRounds: WHOLE_BATTLE_ROUNDS, amountBps: 1_000, defenseScope: "physical" },
  },
  {
    id: "group_guard", referenceName: "群体守护", rageCost: 80,
    targetSide: "ally", maximumTargets: ALL_ALLIES,
    description: "提高己方全体单位 5% 物理防御，持续到战斗结束，效果不叠加。",
    effect: { kind: "status", statusId: "defenseUp", remainingRounds: WHOLE_BATTLE_ROUNDS, amountBps: 500, defenseScope: "physical" },
  },
  {
    id: "haste", referenceName: "疾速", rageCost: 40,
    targetSide: "ally", maximumTargets: 1,
    description: "提高一名己方单位 10% 速度，持续到战斗结束，效果不叠加。",
    effect: { kind: "status", statusId: "speedUp", remainingRounds: WHOLE_BATTLE_ROUNDS, amountBps: 1_000 },
  },
  {
    id: "group_haste", referenceName: "群体疾速", rageCost: 80,
    targetSide: "ally", maximumTargets: ALL_ALLIES,
    description: "提高己方全体单位 5% 速度，持续到战斗结束，效果不叠加。",
    effect: { kind: "status", statusId: "speedUp", remainingRounds: WHOLE_BATTLE_ROUNDS, amountBps: 500 },
  },
  {
    id: "spell_ward", referenceName: "真元护法", rageCost: 60,
    targetSide: "ally", maximumTargets: 1,
    description: "使一名己方单位受到的法术伤害减半，持续 3 回合。",
    effect: {
      kind: "status", statusId: "damageReduction", remainingRounds: 3,
      amountBps: 5_000, damageKind: "magic",
    },
  },
  {
    id: "world_ward", referenceName: "天地护法", rageCost: 150,
    targetSide: "ally", maximumTargets: ALL_ALLIES,
    description: "使己方全体单位受到的法术伤害减半，持续 3 回合。",
    effect: {
      kind: "status", statusId: "damageReduction", remainingRounds: 3,
      amountBps: 5_000, damageKind: "magic",
    },
  },
  {
    id: "group_defense", referenceName: "群体守备", rageCost: 140,
    targetSide: "ally", maximumTargets: ALL_ALLIES,
    description: "使己方所有存活单位本回合受到的伤害减少20%，释放时每少一名存活友方再增加10%减伤。",
    effect: {
      kind: "status", statusId: "damageReduction", remainingRounds: 1, amountBps: 2_000,
      missingAllyBonusBps: 1_000,
    },
  },
  {
    id: "thorn_ward", referenceName: "刺甲咒", rageCost: 110,
    targetSide: "ally", maximumTargets: 1,
    description: "使一名己方单位在 4 回合内受到敌方攻击时反弹一半伤害，反弹伤害不超过攻击者等级 × 8。",
    effect: { kind: "status", statusId: "thornWard", remainingRounds: 4, amountBps: 5_000, maximumPerAttackerLevel: 8 },
  },
  {
    id: "cloud_robe", referenceName: "仙衣云裳", rageCost: 80,
    targetSide: "ally", maximumTargets: 1,
    description: "使己方单位三回合内有 50% 的几率免疫敌人的法术、干扰、封印技能。",
    effect: { kind: "status", statusId: "spellGuard", remainingRounds: 3, chanceBps: 5_000 },
  },
  {
    id: "spell_reversal", referenceName: "法术反制", rageCost: 120,
    targetSide: "none", maximumTargets: 0,
    description: "使自己在 2 回合内免疫并反弹法术攻击和法术特技。",
    effect: { kind: "status", statusId: "mirrorFlower", remainingRounds: 2, reflectBps: 10_000, applyTo: "source" },
  },
  {
    id: "clear_mirror", referenceName: "明镜非台", rageCost: 90,
    targetSide: "ally", targetKind: "hero", maximumTargets: 1,
    description: "使一名己方人物 12 回合内施放的法术不会被吸收，并提高 10% 法术攻击力。",
    effect: { kind: "status", statusId: "clearMirror", remainingRounds: 12, amountBps: 1_000 },
  },
  {
    id: "ceasefire", referenceName: "止戈", rageCost: 45,
    targetSide: "enemy", maximumTargets: 1,
    description: "降低一名敌方单位等级 × 1.5 的物理攻击，持续到战斗结束，效果不叠加。",
    effect: { kind: "status", statusId: "attackDown", remainingRounds: WHOLE_BATTLE_ROUNDS, amountPerTargetLevel: 1.5, attackScope: "physical" },
  },
  {
    id: "group_ceasefire", referenceName: "群体止戈", rageCost: 80,
    targetSide: "enemy", maximumTargets: ALL_ENEMIES,
    targetSelection: "all-enemies",
    description: "降低敌方全体单位等级 × 0.75 的物理攻击，持续到战斗结束，效果不叠加。",
    effect: { kind: "status", statusId: "attackDown", remainingRounds: WHOLE_BATTLE_ROUNDS, amountPerTargetLevel: 0.75, attackScope: "physical" },
  },
  {
    id: "armor_break", referenceName: "卸甲", rageCost: 40,
    targetSide: "enemy", maximumTargets: 1,
    description: "降低一名敌方单位 10% 物理防御，持续到战斗结束，效果不叠加。",
    effect: { kind: "status", statusId: "defenseDown", remainingRounds: WHOLE_BATTLE_ROUNDS, amountBps: 1_000, defenseScope: "physical" },
  },
  {
    id: "group_armor_break", referenceName: "群体卸甲", rageCost: 80,
    targetSide: "enemy", maximumTargets: ALL_ENEMIES,
    targetSelection: "all-enemies",
    description: "降低敌方全体单位 5% 物理防御，持续到战斗结束，效果不叠加。",
    effect: { kind: "status", statusId: "defenseDown", remainingRounds: WHOLE_BATTLE_ROUNDS, amountBps: 500, defenseScope: "physical" },
  },
  {
    id: "slow", referenceName: "迟滞", rageCost: 40,
    targetSide: "enemy", maximumTargets: 1,
    description: "降低一名敌方单位 10% 速度，持续到战斗结束，效果不叠加。",
    effect: { kind: "status", statusId: "speedDown", remainingRounds: WHOLE_BATTLE_ROUNDS, amountBps: 1_000 },
  },
  {
    id: "group_slow", referenceName: "群体迟滞", rageCost: 80,
    targetSide: "enemy", maximumTargets: ALL_ENEMIES,
    targetSelection: "all-enemies",
    description: "降低敌方全体单位 5% 速度，持续到战斗结束，效果不叠加。",
    effect: { kind: "status", statusId: "speedDown", remainingRounds: WHOLE_BATTLE_ROUNDS, amountBps: 500 },
  },
  {
    id: "hazard_evasion", referenceName: "化险为夷", rageCost: 40,
    targetSide: "ally", maximumTargets: 1,
    description: "使一名己方单位隐身 1 回合。",
    effect: { kind: "status", statusId: "stealthed", remainingRounds: 1 },
  },
  {
    id: "pet_command", referenceName: "驾驭术", rageCost: 20,
    targetSide: "ally", targetKind: "summon", maximumTargets: 1, targetConditions: ["active"],
    description: "对己方宠物使用，使其七回合内对敌方伤害结果提高20%，且不会逃跑，对鬼魂无效。",
    effect: { kind: "status", statusId: "petCommand", remainingRounds: 7, damageBonusBps: 2_000 },
  },
  {
    id: "soul_exchange", referenceName: "移魂大法", rageCost: 135,
    targetSide: "enemy", maximumTargets: 1,
    description: "有80%几率与一名敌方单位交换当前气血、魔法和可转移的异常、辅助及临时状态；使用后自己下一回合停止行动，对系统角色无效。",
    effect: { kind: "swapCombatSlices", fields: ["hp", "mp"], swapStatuses: true, chanceBps: 8_000, excludesSystem: true, restsNextRound: true },
  },
];

/** 4.3 Damage, drain, combos and rage control */
const offensiveSpecs: readonly RageAbilitySpec[] = [
  {
    id: "life_wound", referenceName: "生命之伤", rageCost: 40,
    targetSide: "enemy", maximumTargets: 1,
    description: "减少一名敌方单位当前气血的 20%，最多为施法者等级 × 15；对首领无效。",
    effect: { kind: "drain", resource: "hp", amountBps: 2_000, maximumPerSourceLevel: 15, excludesBoss: true },
  },
  {
    id: "mana_wound", referenceName: "魔法之伤", rageCost: 40,
    targetSide: "enemy", maximumTargets: 1,
    description: "减少一名敌方单位当前魔法的 30%，最多为施法者等级 × 15；对系统角色无效。",
    effect: { kind: "drain", resource: "mp", amountBps: 3_000, maximumPerSourceLevel: 15, excludesSystem: true },
  },
  {
    id: "four_spirits", referenceName: "四灵诀", rageCost: 80,
    targetSide: "enemy", maximumTargets: 1,
    description: "对敌方单人造成随机属性法术伤害，忽视目标大量灵力并无视法术伤害减免和免疫效果。",
    // 03584 gives no verifiable coefficient; the existing Pomo Shi base 340 and Ponai Shi defense ignore 3000 are reused, as a provisional WEGO setting.
    effect: { kind: "damage", damageKind: "magic", basePower: 340, defenseIgnoreBps: 3_000 },
  },
  {
    id: "rage_needle", referenceName: "绵里藏针", rageCost: 50,
    targetSide: "enemy", maximumTargets: 1,
    description: "直接扣除目标 70 点愤怒。",
    effect: { kind: "drain", resource: "rage", amount: 70 },
  },
  {
    id: "unmatched_combo", referenceName: "无双连击", rageCost: 80,
    targetSide: "enemy", maximumTargets: 1,
    description: "对一名敌方单位连续发动两次物理攻击。",
    effect: { kind: "multiDamage", accuracyCheck: "per-hit", damageKind: "physical", basePower: 0, hits: 2, hitMultiplierBps: 10_000 },
  },
  {
    id: "beacon_barrage", referenceName: "烽火连城", rageCost: 80,
    targetSide: "enemy", maximumTargets: 1,
    description: "对一个敌人发动两段无属性法术攻击。",
    effect: { kind: "multiDamage", accuracyCheck: "per-hit", damageKind: "magic", basePower: 260, hits: 2, hitMultiplierBps: 9_000 },
  },
  {
    id: "charged_strike", referenceName: "蓄力一击", rageCost: 50,
    targetSide: "enemy", maximumTargets: 1,
    description: "以临时提高30%的物理攻击攻击目标，伤害结果为正常的70%，适合攻击高防御目标。",
    effect: {
      kind: "damage", damageKind: "physical", basePower: 300,
      attackPowerBonusBps: 3_000, damageMultiplierBps: 7_000,
    },
  },
  {
    id: "blood_drain", referenceName: "吸血", rageCost: 70,
    targetSide: "enemy", maximumTargets: 1,
    description: "减少一名敌方单位当前气血的 20%，并恢复自身等量气血；最多为施法者等级 × 15，对首领无效。",
    effect: { kind: "drain", resource: "hp", amountBps: 2_000, maximumPerSourceLevel: 15, restoreToSource: true, excludesBoss: true },
  },
  {
    id: "mana_drain", referenceName: "噬魔", rageCost: 80,
    targetSide: "enemy", maximumTargets: 1,
    description: "减少一名敌方单位当前魔法的 30%，并恢复自身等量魔法；最多为施法者等级 × 10，对系统角色无效。",
    effect: { kind: "drain", resource: "mp", amountBps: 3_000, maximumPerSourceLevel: 10, restoreToSource: true, excludesSystem: true },
  },
  {
    id: "nether_slash", referenceName: "冥王斩", rageCost: 60,
    targetSide: "enemy", maximumTargets: 1,
    description: "扣除一名敌方单位当前气血的20%，最多为施法者等级×15。",
    effect: { kind: "drain", resource: "hp", amountBps: 2_000, maximumPerSourceLevel: 15 },
  },
  {
    id: "chaotic_blade", referenceName: "乱刃斩", rageCost: 110,
    targetSide: "enemy", maximumTargets: ALL_ENEMIES,
    description: "扣除敌方多个单位各自当前气血的20%，每个目标最多扣除施法者等级×15。",
    effect: { kind: "drain", resource: "hp", amountBps: 2_000, maximumPerSourceLevel: 15 },
  },
  {
    id: "mana_break", referenceName: "破魔斩", rageCost: 60,
    targetSide: "enemy", maximumTargets: 1,
    description: "造成物理伤害并扣除目标魔法。",
    effect: {
      kind: "sequence",
      effects: [
        { kind: "damage", damageKind: "physical", basePower: 260 },
        { kind: "drain", resource: "mp", amount: 300 },
      ],
    },
  },
  {
    id: "strength_break", referenceName: "破力式", rageCost: 70,
    targetSide: "enemy", maximumTargets: 1,
    description: "根据目标力量扣除其当前气血，当前每点力量扣1点气血，最多为目标等级×15；对系统角色无效。",
    effect: { kind: "drain", resource: "hp", targetAttribute: "strength", attributeMultiplier: 1, maximumPerTargetLevel: 15, excludesSystem: true },
  },
  {
    id: "magic_break", referenceName: "破魔式", rageCost: 70,
    targetSide: "enemy", maximumTargets: 1,
    description: "根据目标魔力扣除其当前气血，当前每点魔力扣1点气血，最多为目标等级×15；对系统角色无效。",
    effect: { kind: "drain", resource: "hp", targetAttribute: "intellect", attributeMultiplier: 1, maximumPerTargetLevel: 15, excludesSystem: true },
  },
  {
    id: "endurance_break", referenceName: "破耐式", rageCost: 70,
    targetSide: "enemy", maximumTargets: 1,
    description: "根据目标耐力扣除其当前气血，当前每点耐力扣1点气血，最多为目标等级×15；对系统角色无效。",
    effect: { kind: "drain", resource: "hp", targetAttribute: "guard", attributeMultiplier: 1, maximumPerTargetLevel: 15, excludesSystem: true },
  },
  {
    id: "vitality_break", referenceName: "破体式", rageCost: 70,
    targetSide: "enemy", maximumTargets: 1,
    description: "根据目标体质扣除其当前气血，当前每点体质扣1点气血，最多为目标等级×15；对系统角色无效。",
    effect: { kind: "drain", resource: "hp", targetAttribute: "vitality", attributeMultiplier: 1, maximumPerTargetLevel: 15, excludesSystem: true },
  },
  {
    id: "agility_break", referenceName: "破敏式", rageCost: 70,
    targetSide: "enemy", maximumTargets: 1,
    description: "根据目标敏捷扣除其当前气血，当前每点敏捷扣1点气血，最多为目标等级×15；对系统角色无效。",
    effect: { kind: "drain", resource: "hp", targetAttribute: "agility", attributeMultiplier: 1, maximumPerTargetLevel: 15, excludesSystem: true },
  },
  {
    id: "battle_sustain", referenceName: "以战养战", rageCost: 80,
    targetSide: "enemy", maximumTargets: 3,
    description: "攻击最多3名敌方单位，将实际伤害的25%恢复为自身气血和伤势；击倒目标时该目标的转换比例提高至50%。",
    effect: { kind: "damage", damageKind: "physical", basePower: 240, sourceHealBps: 2_500, sourceHealOnDefeatBps: 5_000, sourceHealInjuryBps: 2_500, sourceHealInjuryOnDefeatBps: 5_000 },
  },
  {
    id: "mountain_rend", referenceName: "崩山裂地", rageCost: 80,
    targetSide: "enemy", maximumTargets: 4,
    description: "对最多四个敌人造成物理伤害，首要目标受到的伤害更高。",
    effect: {
      kind: "damage", damageKind: "physical", basePower: 240,
      primaryTargetBonusBps: 3_000,
    },
  },
  {
    id: "thunder_punish", referenceName: "五雷连诛", rageCost: 80,
    targetSide: "enemy", maximumTargets: 5,
    randomTargetCount: { minimum: 3, maximum: 5 },
    targetSelection: "selected-plus-random",
    ignoresGroupAttackRule: true,
    description: "以点选目标为首，随机选取共三至五个敌方单位，五段无属性法术攻击依次轮流落在这些目标上；无属性伤害不会被吸收。",
    // Original WEGO divine skill with no reference values: all five hits land, each resolves as single-target, first hit base power 200, later hits x 90%.
    // No element is set, so four-element spell absorption does not apply.
    effect: {
      kind: "multiDamage", accuracyCheck: "per-hit", damageKind: "magic", basePower: 200, hits: 5,
      hitMultiplierBps: 9_000, distributeHits: true,
    },
  },
];

export const rageAbilitySpecs: readonly RageAbilitySpec[] = [
  ...recoverySpecs,
  ...tacticalSpecs,
  ...offensiveSpecs,
];

function toDefinition(spec: RageAbilitySpec): AbilityDefinition {
  return {
    id: rageAbilityIdOf(spec.id),
    label: spec.referenceName,
    // Only the rage tag: physical seals and spell seals must not block divine skills.
    tags: ["rage"],
    mpCost: 0,
    rageCost: spec.rageCost,
    divineSkill: true,
    targetSide: spec.targetSide,
    ...(spec.targetKind === undefined ? {} : { targetKind: spec.targetKind }),
    maximumTargets: spec.maximumTargets,
    ...(spec.targetSide === "ally" && spec.maximumTargets === ALL_ALLIES ? { targetSelection: "all-allies" as const } : {}),
    ...(spec.minimumTargets === undefined ? {} : { minimumTargets: spec.minimumTargets }),
    ...(spec.randomTargetCount === undefined ? {} : { randomTargetCount: spec.randomTargetCount }),
    ...(spec.targetSelection === undefined ? {} : { targetSelection: spec.targetSelection }),
    ...(spec.ignoresGroupAttackRule === true ? { ignoresGroupAttackRule: true } : {}),
    ...(spec.targetConditions === undefined ? {} : { targetConditions: spec.targetConditions }),
    ...(spec.excludesSelf === true ? { excludesSelf: true } : {}),
    description: spec.description,
    ...(spec.effect === undefined ? {} : { effect: spec.effect }),
  };
}

export const rageAbilityDefinitions: Record<AbilityId, AbilityDefinition> = Object.fromEntries(
  rageAbilitySpecs.map((spec) => [rageAbilityIdOf(spec.id), toDefinition(spec)]),
);

// Existing equipment may have saved rage_blood_combo; reading it maps to the current Wushuang Lianji, and it does not enter the new forge pool.
rageAbilityDefinitions.rage_blood_combo = {
  ...rageAbilityDefinitions.rage_unmatched_combo!,
  id: "rage_blood_combo",
};

export const rageAbilityIds: readonly string[] = rageAbilitySpecs.map((spec) => rageAbilityIdOf(spec.id));

export function isRageAbilityId(value: unknown): value is string {
  return typeof value === "string" && value in rageAbilityDefinitions;
}
