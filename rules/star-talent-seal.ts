import { indexStarRules, nativeStarTalentDefinition, starTalentEffectId } from "./star-talents";
import type { AbilityDefinition, StatusInstance, UnitState } from "./types";
import { BASIS_POINTS } from "./rules";

/** Offline native text source of star-sky nodes; at runtime nodes bind only by native ID and the text is not parsed. */

export type StarTalentSealPath =
  | "tianmo-shadow-bind"
  | "fangcun-talisman-guard"
  | "fangcun-curse-script"
  | "pansi-manwu"
  | "pansi-wange"
  | "wuzhuang-qiankun"
  | "tiangong-zhenxie"
  | "wuming-duocui";

export function soulTurningEnergyCost(baseCost: number, side: UnitState["side"], units: readonly UnitState[]): number {
  const disciples = units.filter(unit => unit.kind === "hero" && unit.side === side && unit.condition === "active"
    && unit.sectId === "pansi_ling" && unit.pathId === "silk_bind");
  const owner = disciples[0];
  const discounted = disciples.length === 1 && owner?.starTalentIds?.some(id =>
    nativeStarTalentDefinition(id, owner.starTalentPageId)?.sourceSkillId === 9621);
  return discounted ? Math.max(0, baseCost - 1) : baseCost;
}

/** Yingfu Orange II, Orange III: first three divine skills cost 10% less rage, group Anshen and Niepan Chongsheng cost 10 less; shared by resolution and order validation. */
export function sealStarRageCost(unit: UnitState, ability: AbilityDefinition, rageCost: number): number {
  if (!ability.tags.includes("rage") || rageCost <= 0) return rageCost;
  const discounted = hasSealStarSkill(unit, 11315) && (unit.starTalentBattle?.tianmoRageSkillUses ?? 0) < 3
    ? Math.floor(rageCost * 9_000 / BASIS_POINTS) : rageCost;
  return (ability.id === "rage_group_calm_spirit" || ability.id === "rage_phoenix_return") && hasSealStarSkill(unit, 11316)
    ? Math.max(0, discounted - 10) : discounted;
}

export type StarTalentSealTier = "0-99" | "100-119" | "120-149" | "150+";
export type StarTalentSealHandling = "direct" | "mixed" | "side-effect" | "star-burst";

export interface StarTalentSealRule {
  nativeTalentId: number;
  nativeSkillId: number;
  pageId: number;
  tier: StarTalentSealTier;
  path: StarTalentSealPath;
  name: string;
  handling: StarTalentSealHandling;
  unhandledEvent?: string;
}

export interface StarTalentSealUnresolvedEffect {
  nativeTalentId: number;
  nativeSkillId: number;
  pageId: number;
  tier: StarTalentSealTier;
  path: StarTalentSealPath;
  name: string;
  sourceDescription: string;
  reason: string;
}

export type StarTalentSealRoll = (checkId: string, chanceBps: number) => boolean;

/**
 * Replacement pool of 8762 "Luopo Mifu". The native text only gives a random skill and "greatly raises hit rate", with no
 * amount verifiable in the client; WEGO currently uses +30 percentage points as a WEGO setting.
 */
export const FANGCUN_BINDING_LIGHT_REPLACEMENT_ABILITY_IDS = [
  "sect_qixing_fangcun_talisman_guard_1405",
  "sect_qixing_fangcun_talisman_guard_armor_break",
  "sect_qixing_fangcun_talisman_guard_returning_seal",
  "sect_qixing_fangcun_talisman_guard_binding_light",
] as const;
export const FANGCUN_BINDING_LIGHT_REPLACEMENT_HIT_BONUS_BPS = 3_000;
export const FANGCUN_BINDING_LIGHT_REPLACEMENT_COOLDOWN_ROUNDS = 5;
/** Sect Rumeng Fu; Yuhun Rumeng Mifu is a different skill and does not use the Rumeng Fu nodes. */
export const FANG_DREAM_TALISMAN = "sect_qixing_fangcun_talisman_guard_1405";
const WUMING_CLOUD_TRIPLE = "sect_wuming_gu_soul_harvest_void_dash";
/** Shared source ids of the duocui [star-sky shield]: Biyou III and Brown give the same shield. */
export const STAR_HARVEST_SHIELD_SOURCE_IDS: readonly string[] = ["star-talent.9798", "star-talent.12211", "star-talent.9716"];

export type StarTalentSealHookKind =
  | "apply-status"
  | "extend-status"
  | "remove-status"
  | "retry-seal"
  | "target-selection"
  | "restore"
  | "damage-reduction"
  | "star-burst"
  | "rage-gain"
  | "replace-skill"
  | "lifecycle";

/**
 * Lifecycle and target selection only return hooks, consumed by the resolver at the real events.
 * This module never creates statuses, changes HP, adds attacks or performs a second seal by itself.
 */
export interface StarTalentSealHook {
  nativeTalentId: number;
  kind: StarTalentSealHookKind;
  event: string;
  statusId?: string;
  remainingRounds?: number;
  chanceBps?: number;
  amount?: number;
  amountBps?: number;
  stackCount?: number;
  capPerLevel?: number;
  maxPerBattle?: number;
  maxPerRound?: number;
  cooldownRounds?: number;
  targetPriorityKind?: "hero" | "summon" | "lowest-hp";
  formula?: string;
}

export interface StarTalentSealInput {
  actor: UnitState;
  /** When passed explicitly, takes priority over the actor snapshot, for the resolver and pure-function tests. */
  talentIds?: readonly number[];
  pageId?: number;
  abilityId: string;
  ability?: Pick<AbilityDefinition, "tags" | "maximumTargets" | "targetSide">;
  target?: UnitState;
  allies?: readonly UnitState[];
  /** Passed explicitly by the caller; when absent, the event is treated as neither PVE nor PVP. */
  isMonsterBattle?: boolean;
  atBattleStart?: boolean;
  atRoundEnd?: boolean;
  /** Whether the current action is a single-target seal. Defaults to a check from the skill ID / definition. */
  isSingleTargetSeal?: boolean;
  /** Explicit event snapshots needed by Tianmo, Fangcun and Pansi. */
  afterMagicDamage?: boolean;
  actorCurrentHpBps?: number;
  actorWasSealedOrDowned?: boolean;
  actorWasSealed?: boolean;
  actorWasDowned?: boolean;
  sealSucceeded?: boolean;
  sealFailed?: boolean;
  /** The target just gained Shengsheng Buxi in this event; provided explicitly by the status writer. */
  gainedLifeBreath?: boolean;
  /** This action is group Jingxin / group Qingxin and is processing targets one by one. */
  afterGroupCleanse?: boolean;
  /** Yingfu Purple II: the last Modi seal failed, so this single-target seal can consume the bonus. */
  fluteBonusPending?: boolean;
  /** Tianshi Purple III: no enemy unit is currently sealed. */
  noEnemySealed?: boolean;
  /** This seal targets the main target chosen by the player. */
  isPrimaryTarget?: boolean;
  /** Tianshi Chixiao III: times Rumeng Fu has been used this battle. */
  dreamSealUseCount?: number;
  /** Qiankun Chixiao III: the 3-round seal bonus after Sixiang Tonggui is still active. */
  transferSealBonusActive?: boolean;
  /** Manwu Brown: the target has any debuff. */
  targetHasAbnormal?: boolean;
  /** Consecutive failures of Fangcun Luopo Mifu; provided by the round resolver from skill use records. */
  consecutiveSealFailureCount?: number;
  /** 8762 replaced Luopo Mifu this round with a random seal / Rumeng skill. */
  fangcunBindingLightReplacementActive?: boolean;
  actorWasRevivedWithinRounds?: number;
  sealUseCountThisBattle?: number;
  carriesPiaoMiao?: boolean;
  actorCannotCast?: boolean;
  afterYuhunSpell?: boolean;
  afterYanFan?: boolean;
  afterRageSkill?: boolean;
  /** Target and team snapshots for Fangcun / Pansi / Tiangong. */
  targetHasSectAbnormal?: boolean;
  targetHasPansiAbnormal?: boolean;
  /** Consecutive uses of Xiangmo Ta up to last round; used for the diminishing consecutive seals on pets. */
  suppressStreak?: number;
  targetHasFangcunMark?: boolean;
  /** Actual stack count of Fangcun Leifa Fu; counted by the resolver by source skill and passed in. */
  targetFangcunMarkCount?: number;
  targetHasAnimalPoison?: boolean;
  applyingAnimalPoison?: boolean;
  abilityIsShenxiaoLeiFa?: boolean;
  /** Damage triggered automatically at round end, not an active use. */
  isPassiveDamage?: boolean;
  abilityIsTaiyiShenLei?: boolean;
  /** Distinct character targets Taiyi Shenlei has knocked out this battle; each target counts at most once. */
  fangcunDefeatedHeroTargetCount?: number;
  /** The current skill is active thunder spell damage of the Zhouhun path. */
  abilityIsQixingCurseSpell?: boolean;
  abilityIsTianDaoOrGuShen?: boolean;
  friendlyOutputSectCount?: number;
  friendlyLifeBreathCount?: number;
  lifeBreathStatusCount?: number;
  actorHasCelestialBarrier?: boolean;
  actorHasSilkwormCocoon?: boolean;
  afterDamage?: boolean;
  applyingReversalStatus?: boolean;
  targetWasHeroAttack?: boolean;
  guardNetTriggered?: boolean;
  guardNetTriggerCountThisBattle?: number;
  guardNetTriggeredThisRound?: boolean;
  starPowerTriggered?: boolean;
  starPowerHpLossEvent?: boolean;
  targetWasDefeated?: boolean;
  /** Times Pansi Wange has used Hongyan Boming this battle; first-use nodes only look at the pre-action snapshot. */
  pansiWangeLamentUseCountThisBattle?: number;
  targetIsLowestHp?: boolean;
  /** Whether the duocui star-sky shield is already active; provided by the caller, never guessed from damage results. */
  hasStarHarvestShield?: boolean;
  /** Xingzhe Yin halves Tianmo's next seal bonus. */
  walkerYinActive?: boolean;
  /** Every chance must be rolled explicitly by the caller; by default only chance metadata is returned. */
  roll?: StarTalentSealRoll;
}

export interface StarTalentSealStats {
  sealHitBonusBps: number;
  sealHitPenaltyBps: number;
  /** May be positive or negative; adjusts the cap on the final seal success rate. */
  sealChanceCapBonusBps: number;
  sealResistanceBonusBps: number;
  /** Wuzhuang Qiankun only confirms magic damage reduction; it must not be treated as all-damage reduction. */
  magicDamageReductionBps: number;
  /** The two dodge-rate bonuses Zhenxie states explicitly, consumed by the damage / seal resolver. */
  physicalDodgeRateBonusBps: number;
  skillDodgeRateBonusBps: number;
  negativeStatusDurationReductionRounds: number;
  negativeStatusDurationMinimumRounds?: number;
  /** Extra attribute reduction for Fangcun Zhuihun Pojia / Lihun Shixin, used by the status creator. */
  attributeReductionBonusBps: number;
  firstRoundAttributeReductionBonusBps: number;
  /** Flat magic damage result increase for Zhouhun thunder spells. */
  magicDamageFlat: number;
  /** Percentage magic damage result increase for Zhouhun thunder spells. */
  magicDamageBonusBps: number;
  /** Physical crit chance increase for wuming_gu duocui. */
  physicalCriticalChanceBonusBps: number;
  /** Flat physical damage result for wuming_gu duocui. */
  physicalDamageFlat: number;
  /** Percentage physical damage result increase for wuming_gu duocui. */
  physicalDamageBonusBps: number;
  /** Percentage increase to physical, magic and fixed damage results. */
  damageBonusBps: number;
  /** Flat panel physical attack for wuming_gu duocui. */
  physicalAttackFlat: number;
  /** Crit immunity of wuming_gu at high HP. */
  criticalImmune: boolean;
  /** Magic crit chance increase for Tiangong Tianhuo. */
  magicCriticalChanceBonusBps: number;
  /** Reduction of own physical and magic damage results on the Tiangong Tianhuo path. */
  outgoingDamageReductionBps: number;
}

export interface StarTalentSealAbilityChanges {
  sealSuccessDurationOverrideRounds?: number;
}

export interface StarTalentSealChance {
  nativeTalentId: number;
  checkId: string;
  chanceBps: number;
  success?: boolean;
}

export interface StarTalentSealEvaluation {
  rules: readonly StarTalentSealRule[];
  stats: StarTalentSealStats;
  ability: StarTalentSealAbilityChanges;
  chances: readonly StarTalentSealChance[];
  hooks: readonly StarTalentSealHook[];
  unhandled: readonly StarTalentSealUnresolvedEffect[];
}

type RuleTuple = [
  nativeTalentId: number,
  nativeSkillId: number,
  name: string,
  handling: StarTalentSealHandling,
  unhandledEvent?: string,
];

function bindRules(
  pageId: number,
  tier: StarTalentSealTier,
  path: StarTalentSealPath,
  nodes: readonly RuleTuple[],
): StarTalentSealRule[] {
  return nodes.map(([nativeTalentId, nativeSkillId, name, handling, unhandledEvent]) => ({
    nativeTalentId,
    nativeSkillId,
    pageId,
    tier,
    path,
    name,
    handling,
    ...(unhandledEvent === undefined ? {} : { unhandledEvent }),
  }));
}

/** All non-empty nodes of the current 0-99 and 100-119 pages, bound exactly by native talentId. */
const rules: StarTalentSealRule[] = [
  ...bindRules(1037, "0-99", "tianmo-shadow-bind", [
    [1439, 7401, "星穹之力", "side-effect", "暗器伤害与暴击事件由物理攻击结算器消费"],
    [8864, 8800, "青冥", "direct"],
    [8865, 8801, "蓝玉一", "direct"],
    [8866, 11313, "蓝玉二", "direct"],
    [8867, 8803, "蓝玉三", "direct"],
    [8868, 11314, "橙光一", "direct"],
    [8869, 11315, "橙光二", "direct"],
    [8870, 11316, "橙光三", "direct"],
    [8871, 8834, "碧幽一", "direct"],
    [8872, 8872, "碧幽二", "direct"],
    [8873, 8809, "碧幽三", "direct"],
    [7405, 7402, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9904, 9904, "觉醒之力-速度", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1027, "0-99", "fangcun-talisman-guard", [
    [1358, 7303, "星穹之力", "direct"],
    [8763, 8700, "青冥", "direct"],
    [8764, 8701, "蓝玉一", "direct"],
    [8765, 8702, "蓝玉二", "direct"],
    [8766, 8703, "蓝玉三", "direct"],
    [8767, 8704, "橙光一", "direct"],
    [8768, 8705, "橙光二", "direct"],
    [8769, 8706, "橙光三", "direct"],
    [8770, 8707, "碧幽一", "direct"],
    [8771, 8765, "碧幽二", "direct"],
    [8772, 8779, "碧幽三", "direct"],
    [7305, 7302, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9908, 9908, "觉醒之力-封印成功率", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1028, "0-99", "fangcun-curse-script", [
    [1355, 7301, "星穹之力", "direct"],
    [11202, 8717, "青冥", "direct"],
    [11203, 8724, "蓝玉一", "direct"],
    [11204, 8720, "蓝玉二", "direct"],
    [11205, 8726, "蓝玉三", "direct"],
    [11206, 8732, "橙光一", "direct"],
    [11207, 8734, "橙光二", "direct"],
    [11208, 8740, "橙光三", "direct"],
    [11209, 8719, "碧幽一", "direct"],
    [11210, 11217, "碧幽二", "direct"],
    [11211, 8735, "碧幽三", "direct"],
    [7355, 7352, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9903, 9903, "觉醒之力-灵力", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1117, "0-99", "pansi-manwu", [
    [2258, 8201, "星穹之力", "direct"],
    [9664, 9600, "青冥", "direct"],
    [9665, 9624, "蓝玉一", "mixed", "封印成功后的异常状态延长概率需由 resolver 接线"],
    [9666, 9602, "蓝玉二", "direct"],
    [9667, 9603, "蓝玉三", "direct", "被封/倒地后的天蚕茧由 resolver 写入现有套装状态；幅度沿用 sets.ts 项目值"],
    [9668, 9619, "橙光一", "direct", "封印成功后的意乱由 resolver 写入现有状态，30%/2回合来自原文"],
    [9669, 12112, "橙光二", "direct"],
    [9670, 9618, "橙光三", "direct"],
    [9671, 9621, "碧幽一", "direct"],
    [9672, 9670, "碧幽二", "direct"],
    [9673, 9623, "碧幽三", "direct"],
    [8205, 8202, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9908, 9908, "觉醒之力-封印成功率", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1118, "0-99", "pansi-wange", [
    [2255, 8201, "星穹之力", "direct"],
    [12103, 9600, "青冥", "direct"],
    [12104, 9632, "蓝玉一", "direct"],
    [12105, 9601, "蓝玉二", "direct"],
    [12106, 12110, "蓝玉三", "side-effect", "唤醒技能替换及驱逐阴阳状态生命周期未接入"],
    [12107, 9604, "橙光一", "direct"],
    [12108, 9605, "橙光二", "direct"],
    [12109, 9606, "橙光三", "direct"],
    [12110, 12109, "碧幽一", "direct"],
    [12111, 9612, "碧幽二", "direct"],
    [12112, 9614, "碧幽三", "direct"],
    [8254, 8251, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9902, 9902, "觉醒之力-气血", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1078, "0-99", "wuzhuang-qiankun", [
    [1764, 7801, "星穹之力", "direct"],
    [11702, 9217, "青冥", "direct"],
    [11703, 9218, "蓝玉一", "direct", "低血受法伤后按原文写入仅敌方法术护罩，并附带法术降防"],
    [11704, 9219, "蓝玉二", "side-effect", "回合末低蓝凝神聚气事件未接入"],
    [11705, 9203, "蓝玉三", "direct", "法术击倒后按原文写入仅敌方法术护罩，不附带低血降防"],
    [11706, 9204, "橙光一", "direct", "获得生生不息后由状态写入器实际增加5点愤怒"],
    [11707, 9220, "橙光二", "direct", "群体净心/清心逐目标按原文30%写入3回合生生不息"],
    [11708, 9206, "修心", "direct", "项目从梦幻西游五庄观奇经八脉移入，替换原生橙光三；由 xiuxinManaCost 在特技扣愤怒时结算"],
    [11709, 9221, "碧幽一", "direct", "封印成功后按自身已有状态选择自身或随机其他己方，写入3回合生生不息"],
    [11710, 9222, "碧幽二", "direct"],
    [11711, 11711, "碧幽三", "direct", "逆转阴阳按原文压为1回合并标记特殊状态，现有驱散入口不可解除"],
    [7858, 7802, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9904, 9904, "觉醒之力-速度", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1059, "0-99", "tiangong-zhenxie", [
    [1562, 7501, "星穹之力", "direct"],
    [11419, 8917, "青冥", "direct"],
    [11420, 8918, "蓝玉一", "direct", "天罡法障写入时持续回合增加2；属性幅度沿用 sets.ts 项目值"],
    [11421, 8919, "蓝玉二", "direct", "首回合入场写入3回合天罡法障；属性幅度沿用 sets.ts 项目值"],
    [11422, 8920, "蓝玉三", "direct"],
    [11423, 8904, "橙光一", "direct"],
    [11424, 11479, "橙光二", "direct"],
    [11425, 8922, "橙光三", "direct"],
    [11426, 11480, "碧幽一", "direct"],
    [11427, 11427, "碧幽二", "direct"],
    [11428, 8925, "碧幽三", "direct", "降魔塔额外宠物、优先级、对宠物封印降低、连续封印额外降低和PVP回合下限由resolver消费；固定降低与连续降低均按WEGO项目参数10个百分点"],
    [7505, 7502, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9908, 9908, "觉醒之力-封印成功率", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1128, "0-99", "wuming-duocui", [
    [2325, 8301, "星穹之力", "direct"],
    [12202, 9700, "青冥", "direct"],
    [12203, 9701, "蓝玉一", "direct"],
    [12204, 12216, "蓝玉二", "direct"],
    [12205, 9718, "蓝玉三", "direct"],
    [12206, 9704, "橙光一", "direct"],
    [12207, 9705, "橙光二", "direct"],
    [12208, 12221, "橙光三", "direct"],
    [12209, 12222, "碧幽一", "direct"],
    [12210, 12223, "碧幽二", "direct"],
    [12211, 12224, "碧幽三", "direct"],
    [8358, 8351, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9904, 9904, "觉醒之力-速度", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1035, "100-119", "tianmo-shadow-bind", [
    [1438, 7401, "星穹之力", "side-effect", "星爆后的潜行与门派封印命中事件需由回合结算器消费"],
    [8851, 8800, "青冥", "direct"],
    [8852, 8801, "蓝玉一", "direct"],
    [8853, 11313, "蓝玉二", "direct"],
    [8854, 8803, "蓝玉三", "direct"],
    [8855, 11314, "橙光一", "direct"],
    [8856, 11315, "橙光二", "direct"],
    [8857, 11316, "橙光三", "direct"],
    [8858, 8834, "碧幽一", "direct"],
    [8859, 8843, "碧幽二", "direct"],
    [8860, 8809, "碧幽三", "direct"],
    [7404, 7402, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [8861, 8811, "紫电一", "direct"],
    [8862, 8810, "紫电二", "direct", "失败后的下一次单体封印事件由调用方提供失败快照"],
    [8863, 8812, "紫电三", "direct", "复活后三回合条件由调用方提供"],
    [9904, 9904, "觉醒之力-速度", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1025, "100-119", "fangcun-talisman-guard", [
    [1357, 7303, "星穹之力", "direct"],
    [8750, 8700, "青冥", "direct"],
    [8751, 8701, "蓝玉一", "direct", "封印失败后40%几率写入1回合对应属性降低；幅度沿用当前追魂/离魂基础技能值"],
    [8752, 8702, "蓝玉二", "direct"],
    [8753, 8703, "蓝玉三", "direct"],
    [8754, 8704, "橙光一", "direct", "缥缈符状态创建后持续回合+1"],
    [8755, 8705, "橙光二", "direct"],
    [8756, 8763, "橙光三", "direct", "使用缥缈符后恢复人物等级×3气血"],
    [8757, 8707, "碧幽一", "direct"],
    [8758, 8765, "碧幽二", "direct"],
    [8759, 8709, "碧幽三", "direct"],
    [7304, 7302, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [8760, 8710, "紫电一", "direct"],
    [8761, 8711, "紫电二", "direct"],
    [8762, 8769, "紫电三", "direct", "随机池按原文四项；命中率+30个百分点是WEGO项目参数，冷却5回合"],
    [9908, 9908, "觉醒之力-封印成功率", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1026, "100-119", "fangcun-curse-script", [
    [1354, 7301, "星穹之力", "direct"],
    [8789, 8717, "青冥", "direct"],
    [8790, 8724, "蓝玉一", "direct"],
    [8791, 8720, "蓝玉二", "direct"],
    [8792, 8726, "蓝玉三", "direct"],
    [8793, 8732, "橙光一", "direct"],
    [8794, 8734, "橙光二", "direct"],
    [8795, 8740, "橙光三", "direct"],
    [8796, 8719, "碧幽一", "direct"],
    [8797, 8728, "碧幽二", "direct"],
    [8798, 8735, "碧幽三", "direct"],
    [7354, 7352, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [8799, 8736, "紫电一", "direct"],
    [11200, 8731, "紫电二", "direct"],
    [11201, 8739, "紫电三", "direct"],
    [9903, 9903, "觉醒之力-灵力", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1115, "100-119", "pansi-manwu", [
    [2257, 8201, "星穹之力", "direct"],
    [9651, 9600, "青冥", "direct"],
    [9652, 9624, "蓝玉一", "direct"],
    [9653, 9602, "蓝玉二", "direct"],
    [9654, 9603, "蓝玉三", "direct", "被封/倒地后的天蚕茧由 resolver 写入现有套装状态；幅度沿用 sets.ts 项目值"],
    [9655, 9619, "橙光一", "direct", "封印命中后的意乱由 resolver 写入现有状态，30%/2回合来自原文"],
    [9656, 12112, "橙光二", "direct", "守护与群体守护的现有减伤值增加3%"],
    [9657, 9618, "橙光三", "direct"],
    [9658, 9621, "碧幽一", "direct"],
    [9659, 9657, "碧幽二", "direct"],
    [9660, 9623, "碧幽三", "direct"],
    [8204, 8202, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9661, 9617, "紫电一", "direct"],
    [9662, 9625, "紫电二", "direct"],
    [9663, 9626, "紫电三", "direct"],
    [9908, 9908, "觉醒之力-封印成功率", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1116, "100-119", "pansi-wange", [
    [2254, 8201, "星穹之力", "direct"],
    [9690, 9600, "青冥", "direct"],
    [9691, 9632, "蓝玉一", "direct"],
    [9692, 9601, "蓝玉二", "direct"],
    [9693, 9603, "蓝玉三", "direct", "被封/倒地后的天蚕茧由 resolver 写入现有套装状态；幅度沿用 sets.ts 项目值"],
    [9694, 9604, "橙光一", "direct", "自身附加动物毒时持续回合增加1"],
    [9695, 9605, "橙光二", "direct"],
    [9696, 9606, "橙光三", "direct"],
    [9697, 9613, "碧幽一", "direct"],
    [9698, 9608, "碧幽二", "direct", "自身封印解除后由回合结算器按等级乘3消费星穹之力扣血；数值为 WEGO 项目参数"],
    [9699, 9614, "碧幽三", "direct"],
    [8253, 8251, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [12100, 9610, "紫电一", "direct", "回合末按敌方动物毒数量回怒，单回合上限5"],
    [12101, 9611, "紫电二", "direct", "自身附加动物毒的目标倒地后回10点怒气"],
    [12102, 9612, "紫电三", "direct", "星穹之力扣血后的动物毒由回合结算器按30%/3回合消费"],
    [9902, 9902, "觉醒之力-气血", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1076, "100-119", "wuzhuang-qiankun", [
    [1763, 7801, "星穹之力", "direct"],
    [9289, 9217, "青冥", "direct"],
    [9290, 9218, "蓝玉一", "direct", "低血受法伤后按原文写入仅敌方法术护罩，并附带法术降防"],
    [9291, 9219, "蓝玉二", "direct", "回合末己方人物低于30%魔法时写入3回合凝神聚气；恢复倍率沿用当前状态模型"],
    [9292, 9203, "蓝玉三", "direct", "法术击倒后按原文写入仅敌方法术护罩，不附带低血降防"],
    [9293, 9204, "橙光一", "direct", "获得生生不息后由状态写入器实际增加5点愤怒"],
    [9294, 9220, "橙光二", "direct", "群体净心/清心逐目标按原文30%写入3回合生生不息"],
    [9295, 9206, "修心", "direct", "项目从梦幻西游五庄观奇经八脉移入，替换原生橙光三；由 xiuxinManaCost 在特技扣愤怒时结算"],
    [9296, 9221, "碧幽一", "direct", "封印成功后按自身已有状态选择自身或随机其他己方，写入3回合生生不息"],
    [9297, 9222, "碧幽二", "direct"],
    [9298, 11725, "碧幽三", "direct", "由 starTalentEnergyCost 把日月同辉的能量消耗改为 0"],
    [7857, 7802, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9299, 9224, "紫电一", "direct", "回合末按敌方自身释放的袖里乾坤状态数量×5回怒"],
    [11700, 9225, "紫电二", "direct"],
    [11701, 11701, "紫电三", "direct", "袖里乾坤目标失败行动后回20点怒气，每个状态一次"],
    [9904, 9904, "觉醒之力-速度", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1048, "100-119", "tiangong-zhenxie", [
    [1561, 7501, "星穹之力", "direct"],
    [11406, 8917, "青冥", "direct"],
    [11407, 8918, "蓝玉一", "direct", "天罡法障写入时持续回合增加2；属性幅度沿用 sets.ts 项目值"],
    [11408, 8919, "蓝玉二", "direct", "首回合入场写入3回合天罡法障；属性幅度沿用 sets.ts 项目值"],
    [11409, 8920, "蓝玉三", "direct"],
    [11410, 8904, "橙光一", "direct"],
    [11411, 11479, "橙光二", "direct"],
    [11412, 8922, "橙光三", "direct"],
    [11413, 11480, "碧幽一", "direct"],
    [11414, 8924, "碧幽二", "direct"],
    [11415, 8925, "碧幽三", "direct", "额外宠物、对宠物封印降低、连续封印额外降低和PVP回合下限由resolver消费；固定降低与连续降低均按WEGO项目参数10个百分点"],
    [7504, 7502, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [11416, 11481, "紫电一", "direct", "降魔塔封印成功后按原文30%写入3回合天罡法障"],
    [11417, 8927, "紫电二", "direct"],
    [11418, 8928, "紫电三", "direct"],
    [9908, 9908, "觉醒之力-封印成功率", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1126, "100-119", "wuming-duocui", [
    [2324, 8301, "星穹之力", "direct"],
    [9789, 9700, "青冥", "direct"],
    [9790, 9701, "蓝玉一", "direct"],
    [9791, 12216, "蓝玉二", "direct"],
    [9792, 9718, "蓝玉三", "direct"],
    [9793, 9704, "橙光一", "direct"],
    [9794, 9705, "橙光二", "direct"],
    [9795, 12221, "橙光三", "direct"],
    [9796, 12222, "碧幽一", "direct"],
    [9797, 12223, "碧幽二", "direct"],
    [9798, 12224, "碧幽三", "direct"],
    [8357, 8351, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9799, 9710, "紫电一", "direct"],
    [12200, 9726, "紫电二", "direct"],
    [12201, 12220, "紫电三", "direct"],
    [9904, 9904, "觉醒之力-速度", "side-effect", "觉醒属性由角色成长系统接入"],
  ]),
  ...bindRules(1045, "120-149", "tiangong-zhenxie", [
    [11403, 8929, "赤霄一", "direct"],
    [11404, 8930, "赤霄二", "direct"],
    [11405, 11405, "赤霄三", "direct"],
  ]),
  ...bindRules(1042, "150+", "tiangong-zhenxie", [
    [8929, 8929, "赤霄一", "direct"],
    [8930, 8930, "赤霄二", "direct"],
    [8950, 8950, "赤霄三", "direct"],
    [8931, 8931, "褐晶", "direct"],
  ]),
  ...bindRules(1033, "120-149", "tianmo-shadow-bind", [
    [8848, 11317, "赤霄一", "direct"],
    [8849, 8814, "赤霄二", "direct"],
    [8850, 11318, "赤霄三", "direct"],
  ]),
  ...bindRules(1031, "150+", "tianmo-shadow-bind", [
    [8813, 11317, "赤霄一", "direct"],
    [8814, 8814, "赤霄二", "direct"],
    [8805, 11318, "赤霄三", "direct"],
    [8816, 11319, "褐晶", "direct"],
  ]),
  ...bindRules(1024, "120-149", "fangcun-curse-script", [
    [8783, 11218, "紫电一", "direct"],
    [8784, 8718, "紫电二", "direct"],
    [8786, 8737, "赤霄一", "direct"],
    [8787, 8794, "赤霄二", "direct"],
    [8788, 8738, "赤霄三", "direct"],
  ]),
  ...bindRules(1022, "150+", "fangcun-curse-script", [
    [8736, 11218, "紫电一", "direct"],
    [8718, 8718, "紫电二", "direct"],
    [8737, 8737, "赤霄一", "direct"],
    [8738, 8738, "赤霄三", "direct"],
    [8733, 8733, "褐晶", "direct"],
  ]),
  ...bindRules(1023, "120-149", "fangcun-talisman-guard", [
    [8746, 8712, "紫电三", "direct"],
    [8747, 8754, "赤霄一", "direct"],
    [8748, 11220, "赤霄二", "direct"],
    [8749, 8715, "赤霄三", "direct"],
  ]),
  ...bindRules(1021, "150+", "fangcun-talisman-guard", [
    [8712, 8712, "紫电三", "direct"],
    [8713, 8713, "赤霄一", "direct"],
    [8714, 11220, "赤霄二", "direct"],
    [8715, 8715, "赤霄三", "direct"],
    [8716, 8716, "褐晶", "direct"],
  ]),
  ...bindRules(1113, "120-149", "pansi-manwu", [
    [9643, 9622, "碧幽二", "direct"],
    [9648, 9646, "赤霄一", "direct"],
    [9649, 9647, "赤霄二", "direct"],
    [9650, 9648, "赤霄三", "direct"],
  ]),
  ...bindRules(1111, "150+", "pansi-manwu", [
    [9622, 9622, "碧幽二", "direct"],
    [9627, 9627, "赤霄一", "direct"],
    [9620, 9620, "赤霄二", "direct"],
    [9629, 9629, "赤霄三", "direct"],
    [9630, 9630, "褐晶", "direct"],
  ]),
  ...bindRules(1114, "120-149", "pansi-wange", [
    [9687, 9607, "赤霄一", "direct"],
    [9688, 9615, "赤霄二", "direct"],
    [9689, 9609, "赤霄三", "direct"],
  ]),
  ...bindRules(1112, "150+", "pansi-wange", [
    [9607, 9607, "赤霄一", "direct"],
    [9615, 9615, "赤霄二", "direct"],
    [9609, 9609, "赤霄三", "direct"],
    [9616, 9616, "褐晶", "direct"],
  ]),
  ...bindRules(1074, "120-149", "wuzhuang-qiankun", [
    [9282, 9223, "碧幽三", "direct"],
    [9284, 11723, "紫电二", "direct"],
    [9285, 9226, "紫电三", "direct"],
    [9286, 9227, "赤霄一", "direct"],
    [9287, 11724, "赤霄二", "direct"],
    [9288, 9229, "赤霄三", "direct"],
  ]),
  ...bindRules(1072, "150+", "wuzhuang-qiankun", [
    [9223, 9223, "碧幽三", "direct"],
    [9226, 11718, "紫电三", "direct"],
    [9227, 9227, "赤霄一", "direct"],
    [9228, 11724, "赤霄二", "direct"],
    [9229, 9229, "赤霄三", "direct"],
    [9230, 9230, "褐晶", "direct"],
  ]),
  ...bindRules(1124, "120-149", "wuming-duocui", [
    [9786, 12226, "赤霄一", "direct"],
    [9787, 9714, "赤霄二", "direct"],
    [9788, 9724, "赤霄三", "direct"],
  ]),
  ...bindRules(1122, "150+", "wuming-duocui", [
    [9733, 12226, "赤霄一", "direct"],
    [9714, 9714, "赤霄二", "direct"],
    [9715, 9724, "赤霄三", "direct"],
    [9716, 9716, "褐晶", "direct"],
  ]),
];

const rulesByTalentId = indexStarRules(rules);

/** Checks whether a node is lit by native skill id; the same effect shares one skill id across level pages. */
export function hasSealStarSkill(
  unit: { readonly starTalentIds?: readonly number[]; readonly starTalentPageId?: number },
  nativeSkillId: number,
): boolean {
  return starTalentSealRulesFor(unit.starTalentIds ?? [], unit.starTalentPageId)
    .some(rule => rule.nativeSkillId === nativeSkillId);
}

/**
 * Wuzhuang "Xiuxin" (WEGO setting): moved in from the Wuzhuang Guan meridian system of Fantasy Westward Journey, replacing
 * Qiankun Orange III (formerly 30 rage on entry) and Jianyi Orange III (formerly a damage bonus for Chuanyun Zhan on pets).
 * Source text: the NetEase Fantasy Westward Journey wiki entry for the Wuzhuang Guan meridians (public material). When rage
 * is short, a divine skill (except Cihang Pudu, which is WEGO's Niepan Chongsheng) costs required rage x 20 MP instead,
 * once per battle.
 * Returns the MP to deduct this time; returns 0 when it does not apply (enough rage, not learned, already used this
 * battle, not enough MP, or Niepan Chongsheng).
 */
/** Native node ids of Orange III on the four level pages of the Qiankun and Jianyi paths; ids are globally unique, so they are checked directly. */
export const XIUXIN_TALENT_IDS: readonly number[] = [9233, 9279, 9295, 11708, 9206, 9240, 9256, 9269];
export const XIUXIN_MANA_PER_RAGE = 20;
export function xiuxinManaCost(
  unit: { starTalentIds?: readonly number[]; starTalentPageId?: number; starTalentBattle?: { wuzhuangXiuxinUsed?: boolean }; rage?: number; mp: number },
  ability: Pick<AbilityDefinition, "id" | "tags">,
  rageCost: number,
  otherManaCost = 0,
): number {
  if (rageCost <= (unit.rage ?? 0) || !ability.tags.includes("rage") || ability.id === "rage_phoenix_return") return 0;
  if (unit.starTalentBattle?.wuzhuangXiuxinUsed === true) return 0;
  if (!(unit.starTalentIds ?? []).some((talentId) => XIUXIN_TALENT_IDS.includes(talentId))) return 0;
  const mana = rageCost * XIUXIN_MANA_PER_RAGE;
  return unit.mp >= mana + otherManaCost ? mana : 0;
}

/** Filters exactly by page, so nodes with the same name are not picked from another path or level page. */
export function starTalentSealRulesFor(
  talentIds: readonly number[],
  pageId?: number,
): StarTalentSealRule[] {
  const result: StarTalentSealRule[] = [];
  for (const talentId of talentIds) {
    for (const rule of rulesByTalentId.get(talentId) ?? []) {
      if (pageId === undefined || pageId === rule.pageId) result.push(rule);
    }
  }
  return result;
}

function sourceDescriptionFor(rule: StarTalentSealRule): string {
  return nativeStarTalentDefinition(rule.nativeTalentId, rule.pageId)?.description ?? "原生节点定义未找到";
}

export function unhandledStarTalentSealEffectsFor(
  talentIds: readonly number[],
  pageId?: number,
): StarTalentSealUnresolvedEffect[] {
  return starTalentSealRulesFor(talentIds, pageId)
    .filter(rule => rule.handling !== "direct")
    .map(rule => ({
      nativeTalentId: rule.nativeTalentId,
      nativeSkillId: rule.nativeSkillId,
      pageId: rule.pageId,
      tier: rule.tier,
      path: rule.path,
      name: rule.name,
      sourceDescription: sourceDescriptionFor(rule),
      reason: rule.unhandledEvent ?? "该节点含有本模块未直接消费的战斗事件",
    }));
}

const TIANMO_SHADOW_BIND = "sect_tianmo_li_swift_seal_shadow_bind";
const FANG_TIANSHI_SEALS = new Set([
  "sect_qixing_fangcun_talisman_guard_armor_break",
  "sect_qixing_fangcun_talisman_guard_returning_seal",
  "sect_qixing_fangcun_talisman_guard_binding_light",
  "sect_qixing_fangcun_talisman_guard_talisman_focus",
  "sect_qixing_fangcun_talisman_guard_divine_seal",
  "sect_qixing_fangcun_talisman_guard_soul_lock",
]);
const FANG_ARMOR_OR_SOUL_SEALS = new Set([
  "sect_qixing_fangcun_talisman_guard_armor_break",
  "sect_qixing_fangcun_talisman_guard_returning_seal",
  "sect_qixing_fangcun_curse_script_armor_break",
  "sect_qixing_fangcun_curse_script_soul_seal",
]);
const FANG_BINDING_LIGHT = "sect_qixing_fangcun_talisman_guard_binding_light";
/** Luopo Mifu: a Yuhun formula with one built-in extra roll on a miss; a different skill from the sect skill Shihun Luopo. */
export const FANG_HEART_LOSS_SEAL = "soul_qixing_fangcun_heart-loss-seal";
const FANG_DIVINE_SEAL = "sect_qixing_fangcun_talisman_guard_divine_seal";
const PANSI_MANWU_SEALS = new Set([
  "sect_pansi_ling_silk_bind_silk_seal",
  "sect_pansi_ling_silk_bind_web_slow",
]);
const PANSI_WANGE_LAMENT = "sect_pansi_ling_mourning_song_lament";
const WUZHUANG_HEAVEN_LOCK = "sect_zhenyuan_wuzhuang_heavenly_seal_heaven_lock";
const TIANGONG_SUPPRESS = "sect_lingxiao_tiangong_exorcist_seal_suppress";

function hasStatus(unit: UnitState, statusId: StatusInstance["statusId"]): boolean {
  return unit.statuses.some(status => status.statusId === statusId);
}

function endsWithAny(value: string, suffixes: readonly string[]): boolean {
  return suffixes.some(suffix => value.endsWith(suffix));
}

function isSingleTargetSeal(input: StarTalentSealInput): boolean {
  if (input.isSingleTargetSeal !== undefined) return input.isSingleTargetSeal;
  if (FANG_TIANSHI_SEALS.has(input.abilityId) || FANG_ARMOR_OR_SOUL_SEALS.has(input.abilityId)
    || PANSI_MANWU_SEALS.has(input.abilityId) || input.abilityId === PANSI_WANGE_LAMENT
    || input.abilityId === WUZHUANG_HEAVEN_LOCK || input.abilityId === TIANGONG_SUPPRESS
    || input.abilityId === TIANMO_SHADOW_BIND) return true;
  return input.ability?.tags.includes("control") === true && input.ability.maximumTargets === 1;
}

function isAnySectSeal(input: StarTalentSealInput): boolean {
  return isSingleTargetSeal(input) || input.ability?.tags.includes("control") === true;
}

function actorHpBps(input: StarTalentSealInput): number | undefined {
  if (input.actorCurrentHpBps !== undefined) return input.actorCurrentHpBps;
  if (input.actor.baseStats.maxHp <= 0) return undefined;
  return Math.floor(input.actor.hp * 10_000 / input.actor.baseStats.maxHp);
}

function lifeBreathCount(input: StarTalentSealInput): number | undefined {
  if (input.lifeBreathStatusCount !== undefined) return Math.max(0, input.lifeBreathStatusCount);
  if (input.friendlyLifeBreathCount !== undefined) return Math.max(0, input.friendlyLifeBreathCount);
  if (input.allies === undefined) return undefined;
  const seen = new Set<string>();
  return [input.actor, ...input.allies].filter(unit => {
    if (seen.has(unit.id)) return false;
    seen.add(unit.id);
    return hasStatus(unit, "lifeBreath");
  }).length;
}

function addChance(
  chances: StarTalentSealChance[],
  input: StarTalentSealInput,
  rule: StarTalentSealRule,
  checkId: string,
  chanceBps: number,
): boolean | undefined {
  const success = input.roll?.(checkId, chanceBps);
  chances.push({
    nativeTalentId: rule.nativeTalentId,
    checkId,
    chanceBps,
    ...(success === undefined ? {} : { success }),
  });
  return success;
}

function pushHook(
  hooks: StarTalentSealHook[],
  rule: StarTalentSealRule,
  kind: StarTalentSealHookKind,
  event: string,
  values: Omit<StarTalentSealHook, "nativeTalentId" | "kind" | "event"> = {},
): void {
  hooks.push({ nativeTalentId: rule.nativeTalentId, kind, event, ...values });
}

function emptyStats(): StarTalentSealStats {
  return {
    sealHitBonusBps: 0,
    sealHitPenaltyBps: 0,
    sealChanceCapBonusBps: 0,
    sealResistanceBonusBps: 0,
    magicDamageReductionBps: 0,
    physicalDodgeRateBonusBps: 0,
    skillDodgeRateBonusBps: 0,
    negativeStatusDurationReductionRounds: 0,
    attributeReductionBonusBps: 0,
    firstRoundAttributeReductionBonusBps: 0,
    magicDamageFlat: 0,
    magicDamageBonusBps: 0,
    physicalCriticalChanceBonusBps: 0,
    physicalDamageFlat: 0,
    physicalDamageBonusBps: 0,
    damageBonusBps: 0,
    physicalAttackFlat: 0,
    criticalImmune: false,
    magicCriticalChanceBonusBps: 0,
    outgoingDamageReductionBps: 0,
  };
}

function shouldApplyPansiSeal(input: StarTalentSealInput): boolean {
  return isAnySectSeal(input) || input.abilityId.includes("pansi_ling");
}

function shouldApplyFangSeal(input: StarTalentSealInput): boolean {
  return isAnySectSeal(input) || input.abilityId.includes("qixing_fangcun");
}

/**
 * Computes the direct values of the seal paths currently learned and returns event hooks for the main resolver to consume.
 * Without a caller roll, chances are only recorded as chance and the event is not assumed to succeed; unconfirmed native values are not filled in.
 */
export function evaluateStarTalentSeal(input: StarTalentSealInput): StarTalentSealEvaluation {
  const talentIds = input.talentIds ?? input.actor.starTalentIds ?? [];
  const pageId = input.pageId ?? input.actor.starTalentPageId;
  const matchedRules = starTalentSealRulesFor(talentIds, pageId);
  const stats = emptyStats();
  const ability: StarTalentSealAbilityChanges = {};
  const chances: StarTalentSealChance[] = [];
  const hooks: StarTalentSealHook[] = [];
  const level = input.actor.level ?? 0;
  const singleSeal = isSingleTargetSeal(input);
  const pansiSeal = shouldApplyPansiSeal(input);
  const fangSeal = shouldApplyFangSeal(input);
  const hpBps = actorHpBps(input);
  const isWumingTianDaoOrGuShen = input.abilityIsTianDaoOrGuShen === true
    || input.abilityId === "sect_wuming_gu_wind_guard_wind_cut"
    || input.abilityId === "sect_wuming_gu_wind_guard_harvest"
    || input.abilityId === "sect_wuming_gu_soul_harvest_harvest"
    || input.abilityId === "sect_wuming_gu_soul_harvest_falling_edge";
  const hasSkill = (nativeSkillId: number): boolean => matchedRules.some(rule => rule.nativeSkillId === nativeSkillId);
  const addSealChanceAndCap = (bps: number): void => {
    stats.sealHitBonusBps += bps;
    stats.sealChanceCapBonusBps += bps;
  };

  for (const rule of matchedRules) {
    switch (starTalentEffectId(rule.nativeTalentId)) {
      case 9289:
      case 11702:
        stats.physicalDamageBonusBps -= 1_500;
        break;

      // Tianmo Li: Yingfu
      case 8853:
      case 8866:
        if (input.afterMagicDamage === true && (hpBps ?? 10_000) < 3_000) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.stealth`, 3_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "tianmo-low-hp-stealth", { statusId: "stealthed", remainingRounds: 1, chanceBps: 3_000 });
        }
        break;
      case 8872:
        if (input.afterMagicDamage === true && (hpBps ?? 10_000) < 3_000) {
          const success = addChance(chances, input, rule, "star-talent.8872.empty-cicada", 3_000);
          if (success === true) {
            pushHook(hooks, rule, "apply-status", "tianmo-low-hp-empty-cicada", {
              statusId: "emptyCicada",
              remainingRounds: 1,
              chanceBps: 3_000,
              formula: "免疫敌方法术伤害以及攻击或诅咒类特技",
            });
          }
        }
        break;
      case 8859:
        if (input.afterYanFan === true) {
          pushHook(hooks, rule, "apply-status", "tianmo-yanfan-seal-immunity", { statusId: "sealImmune", remainingRounds: 1 });
        }
        break;
      case 8861:
        if (input.abilityId === TIANMO_SHADOW_BIND) stats.sealHitBonusBps += 300;
        break;
      case 8862:
        if (input.fluteBonusPending === true && singleSeal) {
          const amount = input.walkerYinActive === true ? 250 : 500;
          stats.sealHitBonusBps += amount;
          stats.sealChanceCapBonusBps += amount;
        }
        break;
      case 8863:
        if (singleSeal && input.actorWasRevivedWithinRounds !== undefined
          && input.actorWasRevivedWithinRounds >= 0 && input.actorWasRevivedWithinRounds <= 3) {
          stats.sealHitBonusBps += 1_000;
          stats.sealChanceCapBonusBps += 1_000;
        }
        break;

      // Fangcun: Tianshi
      case 8752:
      case 8765:
        if (FANG_ARMOR_OR_SOUL_SEALS.has(input.abilityId)) stats.attributeReductionBonusBps += 500;
        break;
      case 8753:
      case 8766:
        if (FANG_ARMOR_OR_SOUL_SEALS.has(input.abilityId)) stats.firstRoundAttributeReductionBonusBps += 1_000;
        break;
      case 8755:
      case 8768:
        if (input.carriesPiaoMiao === true || hasStatus(input.actor, "firstAttackImmune")) {
          pushHook(hooks, rule, "damage-reduction", "fangcun-piaomiao-first-damage-reduction", { amountBps: 2_000 });
        }
        break;
      case 8757:
      case 8770:
        if (input.actorWasSealed === true) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.piaomiao`, 3_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "fangcun-sealed-gain-piaomiao", { statusId: "firstAttackImmune", remainingRounds: 2, chanceBps: 3_000 });
        }
        break;
      case 8758:
      case 8771:
        if (input.afterYuhunSpell === true) {
          pushHook(hooks, rule, "apply-status", "fangcun-yuhun-seal-ward", { statusId: "sealWard", remainingRounds: 2, amountBps: 2_000 });
        }
        break;
      case 8759:
        if (input.abilityId === FANG_DIVINE_SEAL
          && (input.carriesPiaoMiao === true || hasStatus(input.actor, "firstAttackImmune"))
          && input.sealFailed === true) {
          ability.sealSuccessDurationOverrideRounds = 1;
          pushHook(hooks, rule, "retry-seal", "fangcun-piaomiao-seal-retry", { chanceBps: 10_000, remainingRounds: 1 });
        }
        break;
      case 8769:
        if (input.atRoundEnd === true && (input.actorCannotCast ?? false) === false && (hpBps ?? 10_000) <= 3_000) {
          const success = addChance(chances, input, rule, "star-talent.8769.piaomiao", 3_000);
          if (success === true) {
            pushHook(hooks, rule, "apply-status", "fangcun-round-end-gain-piaomiao", {
              statusId: "firstAttackImmune",
              remainingRounds: 2,
              chanceBps: 3_000,
            });
          }
        }
        break;
      case 8772:
        if (input.abilityId === FANG_HEART_LOSS_SEAL && input.sealFailed === true) {
          const success = addChance(chances, input, rule, "star-talent.8772.retry-seal", 1_500);
          if (success === true) {
            pushHook(hooks, rule, "retry-seal", "fangcun-luopo-double-failure-retry", { chanceBps: 1_500 });
          }
        }
        break;
      case 8760:
        if (input.abilityId === FANG_BINDING_LIGHT && input.target?.kind === "hero"
          && (input.target.level ?? Number.MAX_SAFE_INTEGER) <= level
          && (input.sealUseCountThisBattle ?? 2) < 2) {
          stats.sealHitBonusBps += 5_000;
          stats.sealChanceCapBonusBps += 5_000;
        }
        break;
      case 8761:
        if (FANG_ARMOR_OR_SOUL_SEALS.has(input.abilityId)) stats.sealHitBonusBps += 500;
        break;
      case 8762:
        if (input.fangcunBindingLightReplacementActive === true) {
          // The native text only says "greatly raises hit rate" with no verifiable percentage; this is an explicit current
          // WEGO setting, not presented as a native value, and it does not raise the success rate cap.
          stats.sealHitBonusBps += FANGCUN_BINDING_LIGHT_REPLACEMENT_HIT_BONUS_BPS;
        }
        break;

      // Fangcun: Zhouhun
      case 8789:
      case 11202:
        if (fangSeal) stats.sealHitPenaltyBps += 1_500;
        // The native text says "when dealing damage" and "magic damage result", not limited to thunder spells.
        if (input.targetHasFangcunMark === true) stats.magicDamageFlat += level;
        if (input.afterDamage === true) {
          pushHook(hooks, rule, "apply-status", "fangcun-curse-spell-mark", {
            statusId: "spellMarked",
            remainingRounds: 4,
            amount: 24,
            amountBps: 2_400,
            formula: "造成伤害后留下1张持续4回合的符印",
          });
        }
        break;
      case 11203:
      case 8790:
        if (input.abilityIsShenxiaoLeiFa === true) {
          const markCount = Math.max(0, input.targetFangcunMarkCount
            ?? (input.targetHasFangcunMark === true ? 1 : 0));
          stats.magicDamageBonusBps += markCount * 500;
        }
        break;
      case 11204:
      case 8791:
        if (input.abilityIsShenxiaoLeiFa === true) stats.magicDamageFlat += 100;
        break;
      case 11205:
      case 8792:
        if (input.abilityIsShenxiaoLeiFa === true && input.afterDamage === true) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.extra-mark`, 3_000);
          if (success === true) {
            pushHook(hooks, rule, "apply-status", "fangcun-shenxiao-extra-mark", {
              statusId: "spellMarked",
              remainingRounds: 4,
              amount: 24,
              amountBps: 2_400,
              chanceBps: 3_000,
            });
          }
        }
        break;
      case 11206:
      case 8793:
        if (input.abilityIsTaiyiShenLei === true && input.afterDamage === true) {
          pushHook(hooks, rule, "apply-status", "fangcun-taiyi-double-mark", {
            statusId: "spellMarked",
            remainingRounds: 4,
            amount: 24,
            amountBps: 2_400,
            stackCount: 2,
            formula: "太乙神雷目标直接获得2张符印；状态存储器需支持层数",
          });
        }
        break;
      case 11207:
      case 8794:
        if (input.abilityIsTaiyiShenLei === true && input.afterDamage === true
          && input.targetHasFangcunMark === true) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.extend-mark`, 3_000);
          if (success === true) {
            pushHook(hooks, rule, "extend-status", "fangcun-taiyi-extend-own-mark", {
              statusId: "spellMarked",
              amount: 1,
              chanceBps: 3_000,
            });
          }
        }
        break;
      case 11208:
      case 8795:
        if (input.abilityIsTaiyiShenLei === true && input.target?.kind !== "hero") {
          stats.magicDamageBonusBps += 1_000;
        }
        break;
      case 11209:
      case 8796:
        if (input.abilityIsShenxiaoLeiFa === true && input.isPassiveDamage !== true && input.target?.kind === "summon") {
          stats.magicDamageBonusBps += 3_000;
        }
        break;
      case 8797:
        if (input.abilityIsQixingCurseSpell === true && input.carriesPiaoMiao === true) {
          stats.magicDamageBonusBps += 1_500;
        }
        break;
      case 8798:
      case 11211: {
        if (input.abilityIsTaiyiShenLei !== true) break;
        const defeatedHeroCount = Math.max(0, input.fangcunDefeatedHeroTargetCount ?? 0);
        const chanceBps = Math.min(10_000, defeatedHeroCount * 2_000);
        if (chanceBps <= 0) break;
        const success = addChance(chances, input, rule, "star-talent.11211.extra-target", chanceBps);
        if (success === true) {
          pushHook(hooks, rule, "target-selection", "fangcun-taiyi-extra-target", {
            amount: 1,
            chanceBps,
            formula: "每个曾被太乙神雷击倒的人物目标贡献20%，每个目标仅贡献一次",
          });
        }
        break;
      }
      case 11210:
        if (input.afterDamage !== true && input.abilityIsShenxiaoLeiFa === true && input.targetHasFangcunMark === true) {
          const success = addChance(chances, input, rule, "star-talent.11210.extra-attack", 3_000);
          if (success === true) {
            pushHook(hooks, rule, "target-selection", "fangcun-shenxiao-extra-marked-target-attack", {
              targetPriorityKind: "hero",
              chanceBps: 3_000,
              formula: "额外攻击处于符印状态的目标；每个目标分别判断",
            });
            pushHook(hooks, rule, "remove-status", "fangcun-shenxiao-consume-one-mark", {
              statusId: "spellMarked",
              amount: 1,
            });
          }
        }
        break;
      case 11201:
        if (input.targetHasFangcunMark === true && input.ability?.tags.includes("rage") === true) {
          stats.magicDamageBonusBps += 2_000;
        }
        break;

      // Pansi: Manwu
      case 2257:
      case 2258:
      case 2254:
      case 2255:
        // HP loss at each round end on targets under the sect seal is resolved in round/star-talent-seal-nodes.ts; only the guard net is handled here.
        if (input.isMonsterBattle !== undefined && input.actorWasDowned === true) {
          const extraCocoonChanceBps = input.actorHasSilkwormCocoon === true
            && matchedRules.some(r => [9657, 9670].includes(starTalentEffectId(r.nativeTalentId)))
            ? 1_500
            : 0;
          const removesRoundLimit = matchedRules.some(r => [9660, 9673].includes(starTalentEffectId(r.nativeTalentId)));
          const maxPerBattle = removesRoundLimit ? 4 : 3;
          const triggerCount = Math.max(0, input.guardNetTriggerCountThisBattle ?? 0);
          const repeatDivisor = 2 ** triggerCount;
          const chanceBps = Math.min(
            BASIS_POINTS,
            Math.floor(((input.isMonsterBattle ? 10_000 : 5_000) + extraCocoonChanceBps) / repeatDivisor),
          );
          if ((removesRoundLimit || input.guardNetTriggeredThisRound !== true)
            && triggerCount < maxPerBattle) {
            const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.guard-net`, chanceBps);
            if (success === true) pushHook(hooks, rule, "apply-status", "pansi-guard-net", {
              statusId: "guardNet", chanceBps, maxPerBattle,
              ...(removesRoundLimit ? {} : { maxPerRound: 1 }),
              formula: "触发概率=(基础概率+天蚕茧15%)/2^本场已触发次数；回复同样按2^次数减半；保留气血基准取WEGO项目值10%最大气血",
            });
          }
        }
        break;
      case 9652:
      case 9665:
        if (input.sealSucceeded === true) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.extend-abnormal`, 5_000);
          if (success === true) pushHook(hooks, rule, "extend-status", "pansi-seal-extend-target-abnormal", { amount: 2, chanceBps: 5_000 });
        }
        break;
      case 9653:
      case 9666:
        if (input.guardNetTriggered === true) pushHook(hooks, rule, "restore", "pansi-guard-net-extra-recovery", { amountBps: 4_000, capPerLevel: 8, formula: "同场多次触发时效果持续减半" });
        break;
      case 9654:
      case 9667:
        if (input.actorWasSealedOrDowned === true) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.silkworm-cocoon`, 5_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "pansi-gain-silkworm-cocoon", { statusId: "silkwormCocoon", remainingRounds: 3, chanceBps: 5_000 });
        }
        break;
      case 9655:
      case 9668:
        if (input.sealSucceeded === true) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.confusion`, 3_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "pansi-seal-apply-confusion", { statusId: "confused", remainingRounds: 2, chanceBps: 3_000, amountBps: 3_000 });
        }
        break;
      case 9659:
        pushHook(hooks, rule, "lifecycle", "pansi-shadow-companion-cast-soul-confusion", {
          targetPriorityKind: "hero",
          chanceBps: 3_000,
          formula: "原文只写有几率；WEGO项目参数按30%执行，优先人物目标",
        });
        break;
      case 9660:
      case 9673:
        pushHook(hooks, rule, "lifecycle", "pansi-guard-net-remove-round-limit", { amount: 1, formula: "总触发次数+1" });
        break;
      case 9661:
        if (pansiSeal) stats.sealHitBonusBps += 300;
        break;
      case 9662:
        if (input.abilityId.endsWith("silk_seal") || input.abilityId.endsWith("web_slow")) stats.sealHitBonusBps += 500;
        break;
      case 9663:
        if (pansiSeal && (input.targetHasSectAbnormal === true || input.targetHasPansiAbnormal === true)) {
          stats.sealHitBonusBps += 500;
          stats.sealChanceCapBonusBps += 500;
        }
        break;

      // Pansi: Wange
      case 9691:
      case 12104:
        if (input.guardNetTriggered === true) pushHook(hooks, rule, "restore", "pansi-wange-guard-net-extra-recovery", { amountBps: 4_000, capPerLevel: 8, formula: "同场多次触发时效果持续减半" });
        break;
      case 9692:
      case 12105:
        if (input.isMonsterBattle === false) {
          stats.sealHitPenaltyBps += 1_000;
          stats.sealChanceCapBonusBps -= 1_000;
        }
        if (input.abilityId === PANSI_WANGE_LAMENT) stats.sealHitBonusBps += 1_500;
        break;
      case 9693:
        if (input.actorWasSealedOrDowned === true) {
          const success = addChance(chances, input, rule, "star-talent.9693.silkworm-cocoon", 5_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "pansi-wange-gain-silkworm-cocoon", { statusId: "silkwormCocoon", remainingRounds: 3, chanceBps: 5_000 });
        }
        break;
      case 9695:
      case 12108:
        if (input.abilityId === PANSI_WANGE_LAMENT) stats.sealHitBonusBps += 500;
        break;
      case 9697:
        if (input.abilityId === PANSI_WANGE_LAMENT
          && (input.pansiWangeLamentUseCountThisBattle ?? 0) === 0) {
          stats.sealHitBonusBps += 4_000;
        }
        break;
      case 9696:
      case 12109:
        if ((input.targetWasHeroAttack === true || input.target?.kind === "hero") && input.actorHasSilkwormCocoon === true) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.animal-poison`, 3_500);
          if (success === true) pushHook(hooks, rule, "apply-status", "pansi-cocoon-animal-poison", { statusId: "poison", remainingRounds: 3, chanceBps: 3_500, formula: "每个天蚕茧最多触发一次" });
        }
        break;
      case 9699:
      case 12112:
        if (input.afterRageSkill === true && input.abilityId === PANSI_WANGE_LAMENT) stats.sealHitBonusBps += 1_000;
        break;
      case 12102:
      case 12111:
        if (input.starPowerHpLossEvent === true) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.animal-poison`, 3_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "pansi-star-power-animal-poison", { statusId: "poison", remainingRounds: 3, chanceBps: 3_000 });
        }
        break;
      case 9694:
      case 12107:
        if (input.applyingAnimalPoison === true) {
          pushHook(hooks, rule, "extend-status", "pansi-animal-poison-plus-one", {
            statusId: "poison",
            amount: 1,
          });
        }
        break;
      case 12110:
        if ((input.abilityId.endsWith("silk_seal") || input.abilityId.endsWith("_3407"))
          && input.targetHasAnimalPoison === true) {
          stats.sealHitBonusBps += 500;
          stats.sealChanceCapBonusBps += 500;
        }
        break;
      // Wuzhuang: Qiankun
      case 1763:
      case 1764:
        stats.negativeStatusDurationReductionRounds = 1;
        stats.negativeStatusDurationMinimumRounds = 2;
        break;
      case 9290:
      case 11703:
        if (input.afterMagicDamage === true && (hpBps ?? 10_000) < 3_000) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.spell-shield`, 1_500);
          if (success === true) pushHook(hooks, rule, "apply-status", "wuzhuang-low-hp-spell-shield", {
            statusId: "magicImmune", remainingRounds: 1, amountBps: 3_000, chanceBps: 1_500,
            formula: "仅免疫敌方法术，持续1回合；自身法术防御降低30%",
          });
        }
        break;
      case 9292:
      case 11705:
        if (input.actorWasDowned === true && input.afterMagicDamage === true) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.spell-shield`, 5_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "wuzhuang-magic-defeat-spell-shield", {
            statusId: "magicImmune", remainingRounds: 2, chanceBps: 5_000,
            formula: "法术击倒后仅免疫敌方法术，持续2回合",
          });
        }
        break;
      case 9293:
      case 11706:
        if (input.gainedLifeBreath === true) {
          pushHook(hooks, rule, "rage-gain", "wuzhuang-life-breath-rage", {
            amount: 5,
            formula: "自身获得生生不息时额外获得5点愤怒",
          });
        }
        break;
      case 9294:
      case 11707:
        if (input.afterGroupCleanse === true) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.group-cleanse-life-breath`, 3_000);
          if (success === true) {
            pushHook(hooks, rule, "apply-status", "wuzhuang-group-cleanse-life-breath", {
              statusId: "lifeBreath",
              remainingRounds: 3,
              chanceBps: 3_000,
            });
          }
        }
        break;
      case 9296:
      case 11709:
        if (input.sealSucceeded === true) pushHook(hooks, rule, "apply-status", "wuzhuang-seal-gain-life-breath", { statusId: "lifeBreath", remainingRounds: 3 });
        break;
      case 9297:
      case 11710: {
        const count = lifeBreathCount(input);
        if (count !== undefined) stats.magicDamageReductionBps += count * 200;
        break;
      }
      case 11700: {
        if (input.abilityId === WUZHUANG_HEAVEN_LOCK) {
          const count = lifeBreathCount(input);
          if (count !== undefined) stats.sealHitBonusBps += Math.min(700, Math.max(0, count) * 100);
        }
        break;
      }

      // Lingxiao Tiangong: Zhenxie
      case 11406:
      case 11419:
        // Tianhuo's switch to fixed damage and its monster-battle crits are handled by the cast entry and the fixed-damage crit check; this only lowers own physical and magic damage results.
        stats.outgoingDamageReductionBps += 1_500;
        break;
      case 1561:
      case 1562:
      {
        // Chance doubles under Tiangang Fazhang (11427), first-round effect doubles (8931); both are on the same page and do not coexist.
        const barrierDoubled = hasSkill(11427)
          && (input.actorHasCelestialBarrier === true || hasStatus(input.actor, "setCelestialBarrier"));
        const multiplier = barrierDoubled || (hasSkill(8931) && input.atBattleStart === true) ? 2 : 1;
        stats.physicalDodgeRateBonusBps += 500 * multiplier;
        stats.skillDodgeRateBonusBps += (hasSkill(8930) ? 1_000 : 500) * multiplier;
        break;
      }
      case 11407:
      case 11420:
        if (input.actorHasCelestialBarrier === true || hasStatus(input.actor, "setCelestialBarrier")) {
          pushHook(hooks, rule, "extend-status", "tiangong-celestial-barrier-plus-two", { statusId: "setCelestialBarrier", amount: 2 });
        }
        break;
      case 11408:
      case 11421:
        if (input.atBattleStart === true) pushHook(hooks, rule, "apply-status", "tiangong-battle-start-celestial-barrier", { statusId: "setCelestialBarrier", remainingRounds: 3 });
        break;
      case 11409:
      case 11422:
        if (input.actorHasCelestialBarrier === true || hasStatus(input.actor, "setCelestialBarrier")) stats.sealResistanceBonusBps += 500;
        break;
      case 11410:
      case 11423:
        if ((input.friendlyOutputSectCount ?? 0) >= 3) {
          stats.sealResistanceBonusBps += 500;
          stats.physicalCriticalChanceBonusBps += 500;
          stats.magicCriticalChanceBonusBps += 500;
        }
        break;
      case 11412:
      case 11425:
        if (input.actorWasSealed === true) {
          pushHook(hooks, rule, "rage-gain", "tiangong-seal-hit-rage", {
            amount: input.starPowerTriggered === true ? 10 : 5,
            formula: input.starPowerTriggered === true
              ? "基础5点；本次封印事件触发星穹之力时额外5点"
              : "基础5点",
          });
        }
        break;
      case 11415:
      case 11428:
        if (input.abilityId === TIANGONG_SUPPRESS) {
          // The native text gives no amounts: WEGO project values of a flat -10 percentage points on pets,
          // plus -10 percentage points per consecutive use since last round.
          if (input.target?.kind === "summon") stats.sealHitPenaltyBps += 1_000 + (input.suppressStreak ?? 0) * 1_000;
        }
        break;
      case 11416:
        if (input.abilityId === TIANGONG_SUPPRESS && input.sealSucceeded === true) {
          const success = addChance(chances, input, rule, "star-talent.11416.celestial-barrier", 3_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "tiangong-suppress-gain-celestial-barrier", { statusId: "setCelestialBarrier", remainingRounds: 3, chanceBps: 3_000 });
        }
        break;
      case 11417:
        if (input.abilityId === TIANGONG_SUPPRESS) stats.sealHitBonusBps += 500;
        break;
      case 11418:
        if (input.abilityId === TIANGONG_SUPPRESS && input.sealSucceeded === true) {
          const success = addChance(chances, input, rule, "star-talent.11418.isolated", 5_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "tiangong-suppress-isolated", { statusId: "isolated", remainingRounds: 3, chanceBps: 5_000 });
        }
        break;

      // wuming_gu: duocui. This path has no direct seal hit nodes; confirmed events are kept as hooks.
      case 9789:
      case 12202:
        if (input.isMonsterBattle === true && isWumingTianDaoOrGuShen) {
          stats.physicalCriticalChanceBonusBps += 1_500;
        }
        break;
      case 9792:
      case 12205:
        if (isWumingTianDaoOrGuShen) stats.physicalDamageFlat += Math.floor(level * 0.7);
        break;
      case 9795:
      case 12208:
        if ((hpBps ?? 0) >= 7_000) {
          stats.criticalImmune = true;
        }
        break;
      case 12200:
        if (isWumingTianDaoOrGuShen && ((hpBps ?? 0) > 7_000 || input.hasStarHarvestShield === true)) {
          stats.physicalDamageBonusBps += 1_000;
        }
        break;
      case 12201:
        if (input.ability?.tags.includes("physical") === true) {
          stats.physicalAttackFlat += Math.floor(level * 0.4);
        }
        break;
      case 2324:
      case 2325:
        if (input.targetWasDefeated === true) {
          pushHook(hooks, rule, "restore", "wuming-duocui-star-power-guaranteed-restore", { amountBps: 2_000, formula: "气血、伤势、魔法均为本次伤害结果×20%" });
        } else if (input.ability?.tags.includes("physical") === true) {
          const success = addChance(chances, input, rule, "star-talent.2324.restore", 2_000);
          if (success === true) pushHook(hooks, rule, "restore", "wuming-duocui-star-power-restore", { amountBps: 2_000, chanceBps: 2_000 });
        }
        break;
      case 9790:
      case 12203:
        pushHook(hooks, rule, "lifecycle", "wuming-duocui-star-power-bonus", { amountBps: 1_000, formula: "恢复效果和触发几率各增加10%，原文未说明加法/乘法" });
        break;
      case 9793:
      case 12206:
        if (input.afterDamage === true && (hpBps ?? 10_000) < 3_000) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.turnaround`, 1_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "wuming-duocui-turnaround", { statusId: "turnaround", remainingRounds: 1, chanceBps: 1_000 });
        }
        break;
      case 9794:
      case 12207:
        if ((hpBps ?? 10_000) < 5_000) pushHook(hooks, rule, "lifecycle", "wuming-duocui-low-hp-star-power", { amountBps: 1_500 });
        break;
      case 9797:
      case 12210:
        if (input.afterYuhunSpell === true) pushHook(hooks, rule, "lifecycle", "wuming-duocui-yuhun-guaranteed-star-power", { chanceBps: 10_000 });
        break;
      default:
        break;
    }
  }

  // Nodes that appear only on pages for level 120+ are checked by skill id, shared by both high-level pages.
  if (hasSkill(8712) && input.noEnemySealed === true && input.isPrimaryTarget === true
    && input.abilityId !== FANG_DREAM_TALISMAN) stats.sealHitBonusBps += 1_000;
  if (hasSkill(8715) && input.abilityId === FANG_DREAM_TALISMAN && (input.dreamSealUseCount ?? 0) < 2) addSealChanceAndCap(1_000);
  if (hasSkill(8716) && singleSeal && input.carriesPiaoMiao === true) addSealChanceAndCap(500);
  if (hasSkill(9630) && input.targetHasAbnormal === true) addSealChanceAndCap(500);
  if (hasSkill(9229) && input.transferSealBonusActive === true) addSealChanceAndCap(1_000);
  if (hasSkill(11723) && input.abilityId === WUZHUANG_HEAVEN_LOCK) {
    stats.sealHitBonusBps += Math.min(500, (lifeBreathCount(input) ?? 0) * 100);
  }
  if (hasSkill(12226) && input.target?.kind === "summon") stats.damageBonusBps += 1_500;
  if (hasSkill(9724) && input.abilityId === WUMING_CLOUD_TRIPLE) stats.physicalAttackFlat += level;
  // Star-sky shield: absorbs damage and raises physical damage results by 10%; Biyou III and Brown give the same shield, added only once.
  if (input.hasStarHarvestShield === true) stats.physicalDamageBonusBps += 1_000;

  return {
    rules: matchedRules,
    stats,
    ability,
    chances,
    hooks,
    unhandled: unhandledStarTalentSealEffectsFor(talentIds, pageId),
  };
}
