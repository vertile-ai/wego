import { indexStarRules, starEffectSkillId, starTalentEffectId } from "./star-talents";
import { createBattleRandom } from "./battle-random";
import type { AbilityDefinition, BattleState, UnitId, UnitState } from "./types";

/**
 * Lingyue star-talent nodes for levels 100-119, built from offline evidence. At runtime they bind only by
 * native ID and never look up skills from Chinese text.
 */

export const LINGYUE_QINGHUI_PAGE_ID = 1143;
export const LINGYUE_LIUGUANG_PAGE_ID = 1147;
export const LINGYUE_QINGHUI_PATH_SKILL_ID = 13018;
export const LINGYUE_LIUGUANG_PATH_SKILL_ID = 13118;
/** The Lingyue base skill exposes no native color enum; WEGO snapshots use one stable internal mark ID. */
export const LINGYUE_MARK_ID = "lingyue-mark";
/** Official text: marks come in three shapes, butterfly, moon and flower, drawn at random on each gain. */
const LINGYUE_MARK_SHAPES = ["butterfly", "moon", "flower"] as const;
type LingyueRoll = (checkId: string, chanceBps: number) => boolean;

export type LingyuePath = "qinghui" | "liuguang";
export type LingyueHandling = "direct" | "hook" | "star-burst";

/**
 * Minimal Lingyue fields the resolver battle snapshot needs. types.ts mounts them at
 * UnitStateBase.starTalentBattle.lingyue; this file keeps the structure so offline tests and older battle
 * snapshots still run when the field is missing.
 */
export interface LingyueBattleState {
  marks: string[];
  consumedMarksThisBattle: number;
  consumedMarksThisRound: number;
  infusionUses: number;
  guwuUntilRound?: number;
  qinghuiInfusionCooldownUntilRound?: number;
  liuguangAutoConsumeCooldownUntilRound?: number;
  liuguangHealingStacks?: number;
  liuguangHealingUntilRound?: number;
  /** Liuguang chixiao 2: damage-reduction stacks and end round from consumed marks. */
  liuguangGuardStacks?: number;
  liuguangGuardUntilRound?: number;
  /** Liuguang hejing: rage already gained this round from consuming marks. */
  consumeRage?: { round: number; amount: number };
  /** Liuguang chixiao 1: cooldown end round for the yueyou added by kumu fengchun. */
  moonBlessingCooldownUntilRound?: number;
  /** Qinghui chixiao 1: times medicine spirit has been gained this battle. */
  medicineSpiritUses?: number;
  /** Qinghui chixiao 3: target of the last kumu fengchun and the consecutive count. */
  springReviveStreak?: { targetId: UnitId; count: number };
  markRoundEndTriggeredRound?: number;
  consumeTriggerRound?: number;
  entryMarksGranted?: boolean;
  automaticMarkId?: string;
  /** Threshold at which Liuguang's star power last triggered guwu from cumulative consumption. */
  guwuTriggerConsumedMarks?: number;
  /** Settled "every two marks consumed" cumulative tiers for Liuguang lanyu 2. */
  liuguangHealingPairsConsumed?: number;
  /** When the native color enum is not exported by the current offline script, WEGO uses a stable rotation of the mark shapes. */
  automaticMarkSequenceIndex?: number;
  /** Snapshot taken before the action entry consumes marks, read by later healing and damage effects of the same action. */
  lastActionId?: string;
  lastActionAbilityId?: string;
  lastActionMarks?: string[];
  lastActionGuwuUntilRound?: number;
  /** Zidian 2: this action already paid guwu or marks, so duanhun and quzhu-yin targets revive at round end instead. */
  lastActionDelaysRevive?: boolean;
}

export interface LingyueBattleStateHolder {
  lingyue?: LingyueBattleState;
}

export function ensureLingyueBattleState(holder: LingyueBattleStateHolder): LingyueBattleState {
  if (holder.lingyue === undefined) {
    holder.lingyue = {
      marks: [],
      consumedMarksThisBattle: 0,
      consumedMarksThisRound: 0,
      infusionUses: 0,
      automaticMarkId: LINGYUE_MARK_ID,
    };
  }
  holder.lingyue.marks ??= [];
  holder.lingyue.consumedMarksThisBattle ??= 0;
  holder.lingyue.consumedMarksThisRound ??= 0;
  holder.lingyue.infusionUses ??= 0;
  holder.lingyue.automaticMarkId ??= LINGYUE_MARK_ID;
  holder.lingyue.automaticMarkSequenceIndex ??= 0;
  return holder.lingyue;
}

/**
 * Returns a read-only view from before this action consumed marks.
 * The action entry must validate and consume marks first, but later healing, fixed damage and revive in the
 * same action still settle by the mark and guwu conditions from before the action; the next action overwrites
 * these two temporary snapshot fields.
 */
export function lingyueActionStateView(
  state: LingyueBattleState | undefined,
  actionId: string | undefined,
  abilityId: string | undefined,
): LingyueBattleState | undefined {
  if (state === undefined
    || actionId === undefined
    || state.lastActionId !== actionId
    || (abilityId !== undefined && state.lastActionAbilityId !== abilityId)
    || state.lastActionMarks === undefined) {
    return state;
  }
  return {
    ...state,
    marks: [...state.lastActionMarks],
    guwuUntilRound: state.lastActionGuwuUntilRound,
  };
}

export interface LingyueRule {
  nativeTalentId: number;
  nativeSkillId: number;
  pageId: number;
  path: LingyuePath;
  name: string;
  handling: LingyueHandling;
}

export interface LingyueUnresolvedEffect {
  nativeTalentId: number;
  nativeSkillId: number;
  pageId: number;
  path: LingyuePath;
  name: string;
  sourceDescription: string;
  reason: string;
}

/** Stable key convention for native skills, reused by sects.ts when registering skills. */
export const LINGYUE_ABILITY_KEYS = {
  butterfly: "butterfly-dance",
  spring: "wulin-spring-dawn",
  jadeHeal: "jade-branch-heal",
  revive: "revive",
  dance: "dance-formation",
  marks: "draw-moon-mark",
  markInfusion: "moon-mark-infusion",
  moonStrike: "moon-curse-assault",
  moonGuard: "moon-curse-guard",
  moonChain: "moon-curse-chain",
  moonWind: "moon-curse-wind",
  moonTrueWar: "moon-curse-true-war",
  voidGuard: "void-guard",
  baiJie: "bai-jie",
  shield: "mysterious-shield",
  fox: "fox-heart",
  starBurst: "star-burst",
} as const;

const RULES: readonly LingyueRule[] = [
  // Qinghui page 1143
  { nativeTalentId: 13052, nativeSkillId: 13000, pageId: 1143, path: "qinghui", name: "星穹之力", handling: "hook" },
  { nativeTalentId: 13038, nativeSkillId: 13036, pageId: 1143, path: "qinghui", name: "青冥", handling: "direct" },
  { nativeTalentId: 13039, nativeSkillId: 13002, pageId: 1143, path: "qinghui", name: "蓝玉一", handling: "direct" },
  { nativeTalentId: 13040, nativeSkillId: 13038, pageId: 1143, path: "qinghui", name: "蓝玉二", handling: "direct" },
  { nativeTalentId: 13041, nativeSkillId: 13039, pageId: 1143, path: "qinghui", name: "蓝玉三", handling: "direct" },
  { nativeTalentId: 13042, nativeSkillId: 13040, pageId: 1143, path: "qinghui", name: "橙光一", handling: "hook" },
  { nativeTalentId: 13043, nativeSkillId: 13041, pageId: 1143, path: "qinghui", name: "橙光二", handling: "hook" },
  { nativeTalentId: 13044, nativeSkillId: 13072, pageId: 1143, path: "qinghui", name: "橙光三", handling: "hook" },
  { nativeTalentId: 13045, nativeSkillId: 13042, pageId: 1143, path: "qinghui", name: "碧幽一", handling: "direct" },
  { nativeTalentId: 13046, nativeSkillId: 13044, pageId: 1143, path: "qinghui", name: "碧幽二", handling: "direct" },
  { nativeTalentId: 13047, nativeSkillId: 13045, pageId: 1143, path: "qinghui", name: "碧幽三", handling: "direct" },
  { nativeTalentId: 13051, nativeSkillId: 13018, pageId: 1143, path: "qinghui", name: "星爆", handling: "star-burst" },
  { nativeTalentId: 13048, nativeSkillId: 13067, pageId: 1143, path: "qinghui", name: "紫电一", handling: "direct" },
  { nativeTalentId: 13049, nativeSkillId: 13012, pageId: 1143, path: "qinghui", name: "紫电二", handling: "hook" },
  { nativeTalentId: 13050, nativeSkillId: 13068, pageId: 1143, path: "qinghui", name: "紫电三", handling: "direct" },
  // Liuguang page 1147
  { nativeTalentId: 13137, nativeSkillId: 13100, pageId: 1147, path: "liuguang", name: "星穹之力", handling: "hook" },
  { nativeTalentId: 13138, nativeSkillId: 13101, pageId: 1147, path: "liuguang", name: "青冥", handling: "direct" },
  { nativeTalentId: 13139, nativeSkillId: 13102, pageId: 1147, path: "liuguang", name: "蓝玉一", handling: "direct" },
  { nativeTalentId: 13140, nativeSkillId: 13103, pageId: 1147, path: "liuguang", name: "蓝玉二", handling: "hook" },
  { nativeTalentId: 13141, nativeSkillId: 13104, pageId: 1147, path: "liuguang", name: "蓝玉三", handling: "hook" },
  { nativeTalentId: 13142, nativeSkillId: 13105, pageId: 1147, path: "liuguang", name: "橙光一", handling: "hook" },
  { nativeTalentId: 13143, nativeSkillId: 13106, pageId: 1147, path: "liuguang", name: "橙光二", handling: "hook" },
  { nativeTalentId: 13144, nativeSkillId: 13107, pageId: 1147, path: "liuguang", name: "橙光三", handling: "hook" },
  { nativeTalentId: 13145, nativeSkillId: 13108, pageId: 1147, path: "liuguang", name: "碧幽一", handling: "hook" },
  { nativeTalentId: 13146, nativeSkillId: 13109, pageId: 1147, path: "liuguang", name: "碧幽二", handling: "hook" },
  { nativeTalentId: 13147, nativeSkillId: 13110, pageId: 1147, path: "liuguang", name: "碧幽三", handling: "direct" },
  { nativeTalentId: 13151, nativeSkillId: 13118, pageId: 1147, path: "liuguang", name: "星爆", handling: "star-burst" },
  { nativeTalentId: 13148, nativeSkillId: 13111, pageId: 1147, path: "liuguang", name: "紫电一", handling: "hook" },
  { nativeTalentId: 13149, nativeSkillId: 13112, pageId: 1147, path: "liuguang", name: "紫电二", handling: "hook" },
  { nativeTalentId: 13150, nativeSkillId: 13113, pageId: 1147, path: "liuguang", name: "紫电三", handling: "hook" },
  // Nodes that appear only on some level pages: biyou on the level-0 page, chixiao on the 120 and 150 pages, hejing on the 150 page. Resolution checks skillId.
  { nativeTalentId: 13060, nativeSkillId: 13056, pageId: 1144, path: "qinghui", name: "碧幽一", handling: "direct" },
  { nativeTalentId: 13061, nativeSkillId: 13057, pageId: 1144, path: "qinghui", name: "碧幽二", handling: "direct" },
  { nativeTalentId: 13033, nativeSkillId: 13033, pageId: 1142, path: "qinghui", name: "赤霄一", handling: "direct" },
  { nativeTalentId: 13034, nativeSkillId: 13034, pageId: 1142, path: "qinghui", name: "赤霄二", handling: "direct" },
  { nativeTalentId: 13035, nativeSkillId: 13035, pageId: 1142, path: "qinghui", name: "赤霄三", handling: "direct" },
  { nativeTalentId: 13014, nativeSkillId: 13069, pageId: 1141, path: "qinghui", name: "赤霄一", handling: "direct" },
  { nativeTalentId: 13015, nativeSkillId: 13070, pageId: 1141, path: "qinghui", name: "赤霄二", handling: "direct" },
  { nativeTalentId: 13016, nativeSkillId: 13071, pageId: 1141, path: "qinghui", name: "赤霄三", handling: "direct" },
  { nativeTalentId: 13017, nativeSkillId: 13017, pageId: 1141, path: "qinghui", name: "褐晶", handling: "direct" },
  { nativeTalentId: 13133, nativeSkillId: 13114, pageId: 1146, path: "liuguang", name: "赤霄一", handling: "direct" },
  { nativeTalentId: 13134, nativeSkillId: 13115, pageId: 1146, path: "liuguang", name: "赤霄二", handling: "direct" },
  { nativeTalentId: 13135, nativeSkillId: 13116, pageId: 1146, path: "liuguang", name: "赤霄三", handling: "direct" },
  { nativeTalentId: 13114, nativeSkillId: 13114, pageId: 1145, path: "liuguang", name: "赤霄一", handling: "direct" },
  { nativeTalentId: 13115, nativeSkillId: 13115, pageId: 1145, path: "liuguang", name: "赤霄二", handling: "direct" },
  { nativeTalentId: 13116, nativeSkillId: 13116, pageId: 1145, path: "liuguang", name: "赤霄三", handling: "direct" },
  { nativeTalentId: 13117, nativeSkillId: 13117, pageId: 1145, path: "liuguang", name: "褐晶", handling: "direct" },
];

const DESCRIPTION: Record<number, string> = {
  13052: "每个战斗回合获得1个灵印，使用物品时自身额外治疗10%且物品气血恢复提高10%",
  13038: "怪物战斗中蝶舞暴击率提高20%",
  13039: "月咒奇袭、月咒守御效果提高5%",
  13040: "巫林春晓额外恢复武器攻击×4%×灵印数，古巫按4个灵印计算",
  13041: "舞阵持续时间增加2回合",
  13042: "回合末35%获得1个灵印",
  13043: "进入战斗获得2个相同灵印",
  13044: "4个灵印时获得3次注灵，触发后4回合不能再次触发",
  13045: "月咒奇袭、月咒守御作用目标增加1；奇袭附加偷袭，守御目标不会受到暴击",
  13046: "4个灵印或古巫时巫林春晓、琼枝愈心恢复效果提高20%",
  13047: "玄盾御坚、狐心焕影作用目标增加1；输出门派不少于3时狐心持续时间增加1",
  13051: "进入古巫1回合，消耗95星爆值",
  13048: "月咒连诀触发后不消失，但该状态下被封印成功率和受到的伤害提高20%",
  13049: "消耗古巫复活带断魂或驱逐阴目标，回合末复活且本回合不能行动",
  13050: "舞阵、虚护伤害效果和百解暴击率效果提高5%",
  13137: "低于30%气血的治疗目标额外提高10%；灵印超过4个不再获得注灵，注灵消耗1个当前灵印",
  13138: "怪物战斗中每个灵印使蝶舞暴击率和伤害提高5%",
  13139: "舞阵作用目标增加1",
  13140: "每消耗2个灵印，巫林春晓额外恢复武器攻击×5%，最多25%，持续4回合且不刷新",
  13141: "有灵印时巫林春晓额外消耗1个灵印，额外恢复武器攻击×15%",
  13142: "4个灵印时获得3个灵印并立即消耗，触发后4回合不能再次触发",
  13143: "回合末35%获得1个灵印",
  13144: "消耗灵印时35%+消耗前灵印数×5%获得1个灵印，每回合最多一次",
  13145: "使用月咒连诀时自身额外获得3回合月咒连诀，该状态下被封印成功率和受到的伤害提高20%",
  13146: "玄盾御坚消耗1个灵印，造成伤害的25%恢复气血并增加1个目标，古巫时同时恢复伤势",
  13147: "玄盾御坚、狐心焕影消耗1个灵印并增加1个目标，输出门派不少于3时玄盾持续时间增加1",
  13151: "获得4个灵印并全部消耗；狐心、琼枝、玄盾、巫林、月咒连诀本回合目标增加1",
  13148: "月咒守御消耗3个灵印并改为增益状态",
  13149: "消耗3个灵印复活带断魂或驱逐阴目标，回合末复活且本回合不能行动",
  13150: "有2个灵印时琼枝愈心消耗2个并增加1个目标，优先气血最低目标",
};

const lingyueIndex = indexStarRules(RULES);

export function lingyueRulesFor(
  talentIds: readonly number[] = [],
  pageId?: number,
): LingyueRule[] {
  return [...new Set(talentIds)].flatMap(id => lingyueIndex.get(id) ?? [])
    .filter(rule => pageId === undefined || rule.pageId === pageId);
}

/** Same naming as the report adapters of the other star-talent modules; still binds by native talent ID. */
export function lingyueStarTalentRulesFor(
  talentIds: readonly number[],
  pageId: number,
): LingyueRule[] {
  return lingyueRulesFor(talentIds, pageId);
}

export function unhandledStarTalentLingyueEffectsFor(
  talentIds: readonly number[] = [],
  pageId?: number,
): LingyueUnresolvedEffect[] {
  // All 30 Qinghui and Liuguang nodes for 100-119 have direct rules or status hooks in the current V1.
  // Without a pageId, report only learned Lingyue IDs, so same-numbered nodes of other sects are not mixed in.
  // This adapter lists only nodes still missing an execution hook; all 30 nodes in the current V1 already have
  // a direct calculation, status application or round-event hook, so the result is empty.
  return [];
}

export function lingyueStarTalentUnhandledEffectsFor(
  talentIds: readonly number[],
  pageId: number,
): LingyueUnresolvedEffect[] {
  return unhandledStarTalentLingyueEffectsFor(talentIds, pageId);
}

export type LingyueAbilityKey = keyof typeof LINGYUE_ABILITY_KEYS;

const ABILITY_ALIASES: Record<LingyueAbilityKey, readonly string[]> = {
  butterfly: ["butterfly", "die_wu", "diewu"],
  spring: ["wulin", "spring_dawn", "spring-dawn", "springdew", "spring_dew"],
  jadeHeal: ["jade_branch", "jade-branch", "qiong", "jade_heal", "jade-heal"],
  revive: ["revive", "revival", "resurrection", "return_soul"],
  dance: ["dance_formation", "dance-formation", "danceformation"],
  markInfusion: ["moon_mark_infusion", "moon-mark-infusion", "draw_moon_infusion", "draw-moon-infusion"],
  marks: ["draw_moon", "draw-moon", "drawmoon", "spirit_prayer", "spirit-prayer", "infuse", "mark"],
  moonStrike: ["moon_curse_assault", "moon-curse-assault", "moon_strike", "moon-strike", "moon_assault"],
  moonGuard: ["moon_curse_guard", "moon-curse-guard", "moon_guard", "moon-guard", "moon_defense"],
  moonChain: ["moon_curse_chain", "moon-curse-chain", "moon_chain", "moon-chain", "moon_combo"],
  moonWind: ["moon_curse_wind", "moon-curse-wind", "moon_wind", "moon-wind"],
  moonTrueWar: ["moon_curse_true_war", "moon-curse-true-war", "moon_true_war"],
  voidGuard: ["void_guard", "void-guard", "moon_blessing", "moon-blessing", "xuhu", "xu_hu", "xu-hu"],
  baiJie: ["bai_jie", "bai-jie", "baijie"],
  shield: ["mysterious_shield", "mysterious-shield", "xuan_shield", "xuan-shield", "shield_guard"],
  fox: ["fox_heart", "fox-heart", "foxheart", "shadow_fox"],
  starBurst: ["star_burst", "star-burst", "starburst"],
};

export function lingyueAbilityKey(abilityId: string): LingyueAbilityKey | undefined {
  const value = abilityId.toLowerCase();
  // A shared skill suffix must not make other sects' dance formations or group heals count as Lingyue skills.
  if ((value.startsWith("sect_") || value.startsWith("soul_"))
    && !value.startsWith("sect_lingyue_") && !value.startsWith("soul_lingyue_")) return undefined;
  for (const [key, aliases] of Object.entries(ABILITY_ALIASES) as Array<[LingyueAbilityKey, readonly string[]]>) {
    if (aliases.some(alias => value.includes(alias))) return key;
  }
  return undefined;
}

export interface LingyueEvaluation {
  path?: LingyuePath;
  rules: LingyueRule[];
  damageBonusBps: number;
  /** Fixed damage still uses the separate damageKind=direct pipeline; that pipeline consumes these bonuses. */
  fixedDamageBonusBps: number;
  physicalCriticalChanceBonusBps: number;
  fixedCriticalChanceBonusBps: number;
  /** Native values of the yuezhou and yuhun statuses, read per skill by the status and damage pipelines. */
  moonStrikeCriticalChanceBps: number;
  moonStrikeCriticalDamageBps: number;
  moonGuardDamageReductionBps: number;
  moonChainIncomingDamageBonusBps: number;
  moonChainSealVulnerabilityBps: number;
  moonChainPersistentAfterAction: boolean;
  foxDamageBonusBps: number;
  foxDefenseIgnoreBps: number;
  shieldDamageReductionBps: number;
  currentRoundCriticalChanceBonusBps: number;
  statusDamageBonusBps: number;
  healingPowerBonusBps: number;
  healingReceivedBonusBps: number;
  healingWeaponAttackBps: number;
  healingInjuryBonusBps: number;
  additionalTargetCount: number;
  targetPriorityKind?: "output" | "lowest-hp";
  targetCannotBeCritical: boolean;
  ignoresRebound: boolean;
  physicalDamageBonusBps: number;
  ambushDamageBonusBps: number;
  incomingDamageBonusBps: number;
  sealVulnerabilityBps: number;
  statusDurationBonusRounds: number;
  damageToHealingBps: number;
  alsoRecoverInjury: boolean;
  markConsumption: number;
  markGainChanceBps: number;
  hooks: LingyueHook[];
}

export interface LingyueHook {
  nativeTalentId: number;
  event: "gain-guwu" | "delayed-revive";
  amount?: number;
  chanceBps?: number;
  remainingRounds?: number;
  cooldownRounds?: number;
  targetPriorityKind?: "output" | "lowest-hp";
}

export interface LingyueInput {
  actor: UnitState;
  talentIds?: readonly number[];
  pageId?: number;
  abilityId: string;
  ability?: Pick<AbilityDefinition, "tags" | "maximumTargets" | "targetSide" | "targetSelection">;
  state?: LingyueBattleState;
  target?: UnitState;
  isMonsterBattle?: boolean;
  targetCurrentHpBps?: number;
  marks?: readonly string[];
  guwuActive?: boolean;
  roundNumber?: number;
  friendlyOutputSectCount?: number;
  starBurstActive?: boolean;
  isMarkConsumptionEvent?: boolean;
  markCountBeforeConsumption?: number;
  /** This action revives a downed target: revive spells, revive medicine, revive divine skills. */
  isReviveAction?: boolean;
}

function initialEvaluation(path?: LingyuePath, rules: LingyueRule[] = []): LingyueEvaluation {
  return {
    path,
    rules,
    damageBonusBps: 0,
    fixedDamageBonusBps: 0,
    physicalCriticalChanceBonusBps: 0,
    fixedCriticalChanceBonusBps: 0,
    moonStrikeCriticalChanceBps: 0,
    moonStrikeCriticalDamageBps: 0,
    moonGuardDamageReductionBps: 0,
    moonChainIncomingDamageBonusBps: 0,
    moonChainSealVulnerabilityBps: 0,
    moonChainPersistentAfterAction: false,
    foxDamageBonusBps: 0,
    foxDefenseIgnoreBps: 0,
    shieldDamageReductionBps: 0,
    currentRoundCriticalChanceBonusBps: 0,
    statusDamageBonusBps: 0,
    healingPowerBonusBps: 0,
    healingReceivedBonusBps: 0,
    healingWeaponAttackBps: 0,
    healingInjuryBonusBps: 0,
    additionalTargetCount: 0,
    targetCannotBeCritical: false,
    ignoresRebound: false,
    physicalDamageBonusBps: 0,
    ambushDamageBonusBps: 0,
    incomingDamageBonusBps: 0,
    sealVulnerabilityBps: 0,
    statusDurationBonusRounds: 0,
    damageToHealingBps: 0,
    alsoRecoverInjury: false,
    markConsumption: 0,
    markGainChanceBps: 0,
    hooks: [],
  };
}

/** Qinghui infusion uses can only be spent on infusion, which has no other cost; Liuguang infusion consumes one mark. */
export function lingyueInfusionIsFree(actor: UnitState): boolean {
  return lingyuePathForPage(actor.starTalentPageId) === "qinghui";
}

export function lingyuePathForPage(pageId?: number): LingyuePath | undefined {
  if (pageId === LINGYUE_QINGHUI_PAGE_ID || pageId === 1142 || pageId === 1141 || pageId === 1144) return "qinghui";
  if (pageId === LINGYUE_LIUGUANG_PAGE_ID || pageId === 1146 || pageId === 1145 || pageId === 1148) return "liuguang";
  return undefined;
}

function lingyueRuleIds(ids: readonly number[], pageId?: number): readonly number[] {
  return lingyueRulesFor(ids, pageId).map(rule => starTalentEffectId(rule.nativeTalentId));
}

/** Equivalent skillId of a learned node; nodes unique to the 120 and 150 pages are checked by it. */
function lingyueSkillIds(ids: readonly number[] = [], pageId?: number): ReadonlySet<number> {
  return new Set(lingyueRulesFor(ids, pageId).map(rule => starEffectSkillId(rule.nativeSkillId)));
}

export function hasLingyueStarSkill(
  actor: { readonly starTalentIds?: readonly number[]; readonly starTalentPageId?: number },
  skillId: number,
): boolean {
  return lingyuePathForPage(actor.starTalentPageId) !== undefined
    && lingyueSkillIds(actor.starTalentIds, actor.starTalentPageId).has(skillId);
}

/** Chixiao 2: Qinghui reduces damage by current marks (3% each, at most 10%, guwu counts as 4); Liuguang reduces damage by recently consumed marks. */
export function lingyueDamageReductionBps(
  actor: { readonly starTalentIds?: readonly number[]; readonly starTalentPageId?: number },
  state: LingyueBattleState | undefined,
  roundNumber: number,
): number {
  if (state === undefined) return 0;
  if (hasLingyueStarSkill(actor, 13034)) {
    return Math.min(1_000, ((state.guwuUntilRound ?? 0) >= roundNumber ? 4 : state.marks.length) * 300);
  }
  return (state.liuguangGuardUntilRound ?? 0) >= roundNumber ? (state.liuguangGuardStacks ?? 0) * 300 : 0;
}

function hasTalent(talents: ReadonlySet<number>, nativeTalentId: number): boolean {
  return talents.has(nativeTalentId);
}

export function evaluateStarTalentLingyue(input: LingyueInput): LingyueEvaluation {
  const pageId = input.pageId ?? input.actor.starTalentPageId;
  const path = lingyuePathForPage(pageId);
  if (path === undefined) return initialEvaluation();
  const talentIds = input.talentIds ?? input.actor.starTalentIds ?? [];
  const talents = new Set(lingyueRuleIds(talentIds, pageId));
  const rules = lingyueRulesFor(talentIds, pageId);
  const skills = lingyueSkillIds(talentIds, pageId);
  const result = initialEvaluation(path, rules);
  const key = lingyueAbilityKey(input.abilityId);
  const marks = input.marks ?? input.state?.marks ?? [];
  const markCount = marks.length;
  const round = input.roundNumber ?? 1;
  const guwu = input.guwuActive ?? ((input.state?.guwuUntilRound ?? 0) >= round);
  const has = (nativeTalentId: number): boolean => hasTalent(talents, nativeTalentId);
  const isItemUse = key === undefined && (input.abilityId === "useItem" || input.ability?.tags?.includes("item") === true);
  const isHealing = key === "spring" || key === "jadeHeal" || isItemUse;

  // Qinghui: butterfly dance crit in monster battles, both yuezhou effects, wulin/qiongzhi healing and target count.
  if (has(13038) && key === "butterfly" && input.isMonsterBattle === true) {
    // Butterfly dance is fixed damage (damageKind=direct) and must not enter the hero physical crit pool.
    result.fixedCriticalChanceBonusBps += 2_000;
  }
  if (has(13039) && (key === "moonStrike" || key === "moonGuard")) {
    if (key === "moonStrike") {
      // The base status values of 462 (20% crit, 30% crit damage) come from the skill status; lanyu 1
      // only adds the "effect +5%" increment here.
      result.moonStrikeCriticalChanceBps += 500;
      result.moonStrikeCriticalDamageBps += 500;
    } else {
      // Yuezhou shouyu base status is 20% damage reduction; lanyu 1 adds 5 percentage points.
      result.moonGuardDamageReductionBps += 500;
    }
  }
  if (has(13040) && key === "spring") {
    result.healingWeaponAttackBps += 400 * (guwu ? 4 : markCount);
  }
  if (has(13041) && key === "dance") result.statusDurationBonusRounds += 2;
  if (has(13045) && (key === "moonStrike" || key === "moonGuard")) {
    result.additionalTargetCount += 1;
    if (key === "moonStrike") {
      result.ignoresRebound = true;
      // Sneak attack: physical damage result +5%, another +5% while invisible; neither applies to magic.
      result.physicalDamageBonusBps = 500;
      result.ambushDamageBonusBps = 500;
    } else {
      result.targetCannotBeCritical = true;
    }
  }
  if (has(13046) && (key === "spring" || key === "jadeHeal") && (markCount >= 4 || guwu)) {
    result.healingPowerBonusBps += 2_000;
  }
  // Level-0 page biyou 1 and 2: lianjue gains one target and adds a seal weakness; "recovery effect" raises both HP and injury recovery.
  if (skills.has(13056) && key === "moonChain") {
    result.additionalTargetCount += 1;
    result.moonChainSealVulnerabilityBps = 2_000;
  }
  if (skills.has(13057) && (key === "spring" || key === "jadeHeal") && (markCount >= 4 || guwu)) {
    result.healingPowerBonusBps += 2_000;
    result.healingInjuryBonusBps += 2_000;
  }
  if (has(13047) && (key === "shield" || key === "fox")) {
    result.additionalTargetCount += 1;
    if (key === "fox" && (input.friendlyOutputSectCount ?? 0) >= 3) {
      result.statusDurationBonusRounds += 1;
    }
  }
  if (has(13048) && key === "moonChain") {
    // Zidian 1 keeps the yuezhou lianjue and writes that status's seal and damage-taken weaknesses into the status instance.
    result.moonChainIncomingDamageBonusBps = 2_000;
    result.moonChainSealVulnerabilityBps = 2_000;
    result.moonChainPersistentAfterAction = true;
  }
  if (has(13050) && (key === "dance" || key === "voidGuard" || key === "baiJie")) {
    if (key === "baiJie") result.currentRoundCriticalChanceBonusBps += 500;
    else result.statusDamageBonusBps += 500;
  }
  // The baijie base skill contract requires holding at least one mark and consumes one on a successful cast.
  // The precondition is checked at the action entry in resolve-round; this consumption amount feeds the shared mark ledger.
  if (key === "baiJie" && markCount >= 1) {
    result.markConsumption = Math.max(result.markConsumption, 1);
  }
  if (has(13052) && isItemUse) {
    // The medicine's own HP recovery rises by 10%; "the caster receives an extra 10% recovery" is consumed by the resolver
    // as healingReceivedBonusBps when sourceId===targetId.
    result.healingPowerBonusBps += 1_000;
    result.healingReceivedBonusBps += 1_000;
  }
  const delayedReviveTarget = input.target?.condition === "downed"
    && input.target.statuses.some(status => status.statusId === "soulSevered" || status.statusId === "banishedYin");
  const isRevive = key === "revive" || input.isReviveAction === true;
  if (has(13049) && isRevive && guwu && delayedReviveTarget) {
    result.markConsumption = 0;
    result.hooks.push({ nativeTalentId: 13049, event: "delayed-revive", remainingRounds: 1 });
  }
  if (has(13051) && input.starBurstActive === true) {
    result.hooks.push({ nativeTalentId: 13051, event: "gain-guwu", amount: 1, remainingRounds: 1 });
  }

  // Liuguang: mark-driven butterfly dance, healing, target selection and yuezhou lianjue status.
  if (has(13138) && key === "butterfly" && input.isMonsterBattle === true) {
    result.fixedCriticalChanceBonusBps += markCount * 500;
    result.fixedDamageBonusBps += markCount * 500;
  }
  if (has(13139) && key === "dance") result.additionalTargetCount += 1;
  if (has(13140) && key === "spring") {
    // Lanyu 2 counts every real mark consumption; the action itself does not force two extra marks to be spent.
    const stacks = Math.min(5, input.state?.liuguangHealingStacks ?? 0);
    result.healingWeaponAttackBps += stacks * 500;
  }
  if (has(13141) && key === "spring" && markCount >= 1) {
    result.markConsumption = Math.max(result.markConsumption, 1);
    result.healingWeaponAttackBps += 1_500;
  }
  // Liuguang chixiao 3: yueyou consumes 1 mark and affects 1 more hero of a damage sect.
  if (skills.has(13116) && key === "voidGuard" && markCount >= 1) {
    result.markConsumption = Math.max(result.markConsumption, 1);
    result.additionalTargetCount += 1;
    result.targetPriorityKind = "output";
  }
  // Liuguang hejing: wulin chunxiao heals units below 30% HP for 20% more.
  if (skills.has(13117) && key === "spring" && (input.targetCurrentHpBps ?? 10_000) < 3_000) {
    result.healingPowerBonusBps += 2_000;
  }
  if (has(13146) && key === "shield" && markCount >= 1) {
    result.markConsumption = Math.max(result.markConsumption, 1);
    result.additionalTargetCount += 1;
    result.targetPriorityKind = "output";
    result.damageToHealingBps = 2_500;
    result.alsoRecoverInjury = guwu;
  }
  if (has(13147) && (key === "shield" || key === "fox") && markCount >= 1) {
    result.markConsumption = Math.max(result.markConsumption, 1);
    result.additionalTargetCount += 1;
    if (key === "shield" && (input.friendlyOutputSectCount ?? 0) >= 3) result.statusDurationBonusRounds += 1;
  }
  if (has(13148) && key === "moonGuard" && markCount >= 3) {
    result.markConsumption = Math.max(result.markConsumption, 3);
  }
  if (has(13149) && isRevive && markCount >= 3 && delayedReviveTarget) {
    result.markConsumption = Math.max(result.markConsumption, 3);
    result.hooks.push({ nativeTalentId: 13149, event: "delayed-revive", remainingRounds: 1 });
  }
  if (has(13150) && key === "jadeHeal" && markCount >= 2) {
    result.markConsumption = Math.max(result.markConsumption, 2);
    result.additionalTargetCount += 1;
    result.targetPriorityKind = "lowest-hp";
  }
  if (has(13151) && input.starBurstActive === true) {
    if (["fox", "jadeHeal", "shield", "spring", "moonChain"].includes(key ?? "")) {
      result.additionalTargetCount += 1;
      if ((input.friendlyOutputSectCount ?? 0) >= 3) result.targetPriorityKind = "output";
    }
  }

  if (input.isMarkConsumptionEvent === true && has(13144)) {
    const before = input.markCountBeforeConsumption ?? markCount;
    result.markGainChanceBps = Math.min(10_000, 3_500 + Math.max(0, before) * 500);
  }
  return result;
}

export interface LingyueActionStateInput {
  abilityId: string;
  /** Current root action ID, used to pass the pre-consumption snapshot to the damage and healing phases of the same action. */
  actionId?: string;
  roundNumber: number;
  talentIds?: readonly number[];
  pageId?: number;
  ability?: LingyueInput["ability"];
  isMonsterBattle?: boolean;
  friendlyOutputSectCount?: number;
  markId?: string;
  starBurstActive?: boolean;
  target?: UnitState;
  isReviveAction?: boolean;
  /** Standalone operations that do not use a battle action: infusion through the authenticated API, and star burst opened with a command. */
  operation?: "infusion" | "star-burst";
  roll?: (checkId: string, chanceBps: number) => boolean;
}

export interface LingyueActionStateResult {
  evaluation: LingyueEvaluation;
  consumedMarks: string[];
  gainedMarks: string[];
  gainedInfusionUses: number;
  gainedGuwuRounds: number;
  /** Liuguang hejing: rage earned by this mark consumption. */
  gainedRage: number;
  /** This action spent guwu to revive duanhun or quzhu-yin targets. */
  endedGuwu: boolean;
}

export function consumeLingyueMarks(state: LingyueBattleState, amount: number): string[] {
  const consumed = state.marks.splice(0, Math.max(0, Math.min(amount, state.marks.length)));
  state.consumedMarksThisBattle += consumed.length;
  state.consumedMarksThisRound += consumed.length;
  return consumed;
}

/**
 * Draws a mark shape with equal probability: first checks the first shape at one third, otherwise splits evenly
 * between the other two.
 * Entries without a battle random source (hero-dungeon stage entry) rotate in a fixed order.
 */
function drawLingyueShape(state: LingyueBattleState, roll?: LingyueRoll): string {
  if (roll === undefined) {
    const sequenceIndex = state.automaticMarkSequenceIndex ?? 0;
    state.automaticMarkSequenceIndex = sequenceIndex + 1;
    return LINGYUE_MARK_SHAPES[sequenceIndex % LINGYUE_MARK_SHAPES.length]!;
  }
  if (roll("lingyue.mark-shape", 3_334)) return LINGYUE_MARK_SHAPES[0];
  return roll("lingyue.mark-shape", 5_000) ? LINGYUE_MARK_SHAPES[1] : LINGYUE_MARK_SHAPES[2];
}

export function gainLingyueMarks(state: LingyueBattleState, amount: number, markId?: string, roll?: LingyueRoll): string[] {
  const requested = markId ?? state.automaticMarkId;
  if (requested === undefined || amount <= 0) return [];
  const gained: string[] = [];
  for (let index = 0; index < amount; index += 1) {
    gained.push(requested !== LINGYUE_MARK_ID ? requested : drawLingyueShape(state, roll));
  }
  state.marks.push(...gained);
  return gained;
}

/** Qinghui's entry grant of "two identical marks" draws the color once and writes two marks. */
function gainLingyueSameMark(state: LingyueBattleState, amount: number, markId?: string, roll?: LingyueRoll): string[] {
  if (amount <= 0) return [];
  const requested = markId ?? state.automaticMarkId;
  if (requested === undefined) return [];
  const selected = requested !== LINGYUE_MARK_ID ? requested : drawLingyueShape(state, roll);
  const gained = Array.from({ length: amount }, () => selected);
  state.marks.push(...gained);
  return gained;
}

/** Qinghui holds at most 4 marks; official text: marks gained while holding 4 convert to 1-2 infusion uses, rolled one by one. */
function capQinghuiMarks(state: LingyueBattleState, roll?: LingyueRoll): number {
  const overflow = Math.max(0, state.marks.length - 4);
  if (overflow === 0) return 0;
  state.marks.splice(4, overflow);
  let gained = 0;
  for (let index = 0; index < overflow; index += 1) {
    gained += roll?.("lingyue.overflow-infusion", 5_000) === true ? 2 : 1;
  }
  state.infusionUses += gained;
  return gained;
}

/**
 * Official text: when Qinghui holds 4 identical marks, it consumes all of them and enters guwu for 3 rounds, with
 * no manual action.
 * Entering at round end counts from the next round; entering during a round or in the planning phase counts the
 * current round as the first.
 */
function settleQinghuiGuwu(state: LingyueBattleState, roundNumber: number, fromRoundEnd: boolean): boolean {
  if ((state.guwuUntilRound ?? 0) >= roundNumber + (fromRoundEnd ? 1 : 0) || !fourIdenticalLingyueMarks(state)) return false;
  consumeLingyueMarks(state, state.marks.length);
  state.guwuUntilRound = roundNumber + (fromRoundEnd ? 3 : 2);
  return true;
}

function maybeGrantQinghuiInfusionUses(
  state: LingyueBattleState,
  talentIds: readonly number[],
  roundNumber: number,
): number {
  if (!talentIds.includes(13044) || state.marks.length !== 4
    || (state.qinghuiInfusionCooldownUntilRound ?? 0) >= roundNumber) return 0;
  state.infusionUses += 3;
  state.qinghuiInfusionCooldownUntilRound = roundNumber + 4;
  return 3;
}

function settleLiuguangMarkGain(
  state: LingyueBattleState, talentIds: readonly number[], roundNumber: number, markId?: string, roll?: LingyueRoll,
): { gained: string[]; consumed: string[] } {
  const consumed = state.marks.splice(4);
  const gained: string[] = [];
  if (talentIds.includes(13142) && state.marks.length === 4
    && (state.liuguangAutoConsumeCooldownUntilRound ?? 0) < roundNumber) {
    gained.push(...gainLingyueMarks(state, 3, markId, roll));
    consumed.push(...state.marks.splice(4));
    state.liuguangAutoConsumeCooldownUntilRound = roundNumber + 4;
  }
  state.consumedMarksThisBattle += consumed.length;
  state.consumedMarksThisRound += consumed.length;
  return { gained, consumed };
}

/** Cumulative effects after each Liuguang mark consumption: lanyu 2 healing, chixiao 2 damage reduction, hejing rage. Returns the rage earned. */
function settleLiuguangConsumption(
  state: LingyueBattleState,
  talentIds: readonly number[],
  skills: ReadonlySet<number>,
  roundNumber: number,
  consumedNow: number,
  fromRoundEnd = false,
): number {
  if (consumedNow <= 0) return 0;
  if (talentIds.includes(13140)) updateLiuguangHealingAfterConsumption(state, roundNumber, consumedNow, fromRoundEnd);
  if (skills.has(13115)) {
    // Stacking does not refresh the 3-round window; consumption at round end counts from the next round.
    if ((state.liuguangGuardUntilRound ?? 0) < roundNumber + (fromRoundEnd ? 1 : 0)) {
      state.liuguangGuardStacks = 0;
      state.liuguangGuardUntilRound = roundNumber + (fromRoundEnd ? 3 : 2);
    }
    state.liuguangGuardStacks = Math.min(5, (state.liuguangGuardStacks ?? 0) + consumedNow);
  }
  if (!skills.has(13117)) return 0;
  const gainedBefore = state.consumeRage?.round === roundNumber ? state.consumeRage.amount : 0;
  const rage = Math.min(40 - gainedBefore, consumedNow * 8);
  state.consumeRage = { round: roundNumber, amount: gainedBefore + rage };
  return rage;
}

function updateLiuguangHealingAfterConsumption(
  state: LingyueBattleState,
  roundNumber: number,
  consumedNow: number,
  fromRoundEnd: boolean,
): void {
  if (consumedNow <= 0) return;
  const totalPairs = Math.floor(state.consumedMarksThisBattle / 2);
  const priorPairs = state.liuguangHealingPairsConsumed
    ?? Math.floor((state.consumedMarksThisBattle - consumedNow) / 2);
  if (totalPairs > priorPairs) {
    // Adding stacks does not refresh the current four-round window; a new window opens only after the old one ends. Consumption at round end counts from the next round.
    if ((state.liuguangHealingUntilRound ?? 0) < roundNumber + (fromRoundEnd ? 1 : 0)) {
      state.liuguangHealingStacks = 0;
      state.liuguangHealingUntilRound = roundNumber + (fromRoundEnd ? 4 : 3);
    }
    state.liuguangHealingStacks = Math.min(5,
      (state.liuguangHealingStacks ?? 0) + totalPairs - priorPairs);
    state.liuguangHealingPairsConsumed = totalPairs;
  } else {
    state.liuguangHealingPairsConsumed ??= priorPairs;
  }
}

function fourIdenticalLingyueMarks(state: LingyueBattleState): boolean {
  return state.marks.length >= 4 && new Set(state.marks).size === 1;
}

function maybeGrantLiuguangGuwu(
  state: LingyueBattleState,
  talentIds: readonly number[],
  roundNumber: number,
  hadFourIdenticalMarksBeforeConsumption = false,
  fromRoundEnd = false,
): boolean {
  if (!talentIds.includes(13137) || state.consumedMarksThisBattle < 9) return false;
  const threshold = Math.floor(state.consumedMarksThisBattle / 9) * 9;
  if (threshold <= (state.guwuTriggerConsumedMarks ?? 0)) return false;
  // The text states that four identical marks cannot grant guwu through this cumulative consumption rule; still record
  // the checked threshold so the same threshold does not trigger again in later actions.
  state.guwuTriggerConsumedMarks = threshold;
  if (hadFourIdenticalMarksBeforeConsumption || fourIdenticalLingyueMarks(state)) return false;
  // Guwu for 3 rounds: gained at round end, it counts from the next round.
  state.guwuUntilRound = Math.max(state.guwuUntilRound ?? 0, roundNumber + (fromRoundEnd ? 3 : 2));
  return true;
}

export function applyLingyueActionState(
  state: LingyueBattleState,
  actor: UnitState,
  input: LingyueActionStateInput,
): LingyueActionStateResult {
  const preActionMarks = [...state.marks];
  const hadFourIdenticalMarksBeforeConsumption = fourIdenticalLingyueMarks(state);
  const preActionGuwuUntilRound = state.guwuUntilRound;
  const path = lingyuePathForPage(input.pageId ?? actor.starTalentPageId);
  const talents = lingyueRuleIds(input.talentIds ?? actor.starTalentIds ?? [], input.pageId ?? actor.starTalentPageId);
  const skills = lingyueSkillIds(input.talentIds ?? actor.starTalentIds ?? [], input.pageId ?? actor.starTalentPageId);
  state.lastActionId = input.actionId;
  state.lastActionAbilityId = input.abilityId;
  state.lastActionMarks = preActionMarks;
  state.lastActionGuwuUntilRound = preActionGuwuUntilRound;
  const baseEvaluation = evaluateStarTalentLingyue({
    actor,
    talentIds: input.talentIds,
    pageId: input.pageId,
    abilityId: input.abilityId,
    ability: input.ability,
    state,
    isMonsterBattle: input.isMonsterBattle,
    roundNumber: input.roundNumber,
    friendlyOutputSectCount: input.friendlyOutputSectCount,
    starBurstActive: input.starBurstActive,
    target: input.target,
    isReviveAction: input.isReviveAction,
  });
  state.lastActionDelaysRevive = baseEvaluation.hooks.some(hook => hook.event === "delayed-revive");
  const evaluation = input.operation === "infusion"
    && path === "liuguang"
    && talents.includes(13137)
    && state.marks.length > 0
    ? { ...baseEvaluation, markConsumption: Math.max(1, baseEvaluation.markConsumption) }
    : baseEvaluation;
  const consumedMarks = consumeLingyueMarks(state, evaluation.markConsumption);
  const gainedMarks: string[] = [];
  const key = lingyueAbilityKey(input.abilityId);
  let gainedInfusionUses = 0;
  if (key === "marks" && input.operation !== "infusion") {
    gainedMarks.push(...gainLingyueMarks(state, 1, input.markId, input.roll));
    if (path === "qinghui") gainedInfusionUses += capQinghuiMarks(state, input.roll);
  }
  if (key === "markInfusion") {
    gainedMarks.push(...gainLingyueMarks(state, 4, input.markId, input.roll));
    const overflow = Math.max(0, state.marks.length - 4);
    if (overflow > 0) state.marks.splice(4, overflow);
    const infusionUses = 2 + overflow;
    if (path === "liuguang") {
      // In Liuguang, yinyue's infusion uses convert directly into consumption count and leave no reusable uses.
      state.consumedMarksThisBattle += infusionUses;
      state.consumedMarksThisRound += infusionUses;
      consumedMarks.push(...Array.from({ length: infusionUses }, () => LINGYUE_MARK_ID));
    } else {
      state.infusionUses += infusionUses;
      gainedInfusionUses += infusionUses;
    }
  }
  if (input.operation === "star-burst" && evaluation.hooks.some(hook => hook.event === "gain-guwu")) {
    // Star burst grants guwu for this round; it does not shorten the remaining rounds when already in guwu.
    state.guwuUntilRound = Math.max(state.guwuUntilRound ?? 0, input.roundNumber);
  }
  if (input.operation === "star-burst" && path === "liuguang" && talents.includes(13151)) {
    gainedMarks.push(...gainLingyueMarks(state, 4, input.markId, input.roll));
    consumedMarks.push(...consumeLingyueMarks(state, state.marks.length));
  }
  if (path === "qinghui") gainedInfusionUses += maybeGrantQinghuiInfusionUses(state, talents, input.roundNumber);
  if (path === "liuguang") {
    const settled = settleLiuguangMarkGain(state, talents, input.roundNumber, input.markId, input.roll);
    gainedMarks.push(...settled.gained);
    consumedMarks.push(...settled.consumed);
  }
  // The consumption check must read the mark count before consumption; otherwise 13144 always undercounts after the action entry deducts marks, and
  // same-action effects of 13141/13150/13049 lose the conditions the last mark provides. Automatic
  // consumption is also folded into the same once-per-round check here.
  const preActionState: LingyueBattleState = {
    ...state,
    marks: preActionMarks,
    guwuUntilRound: preActionGuwuUntilRound,
  };
  const consumptionEvaluation = consumedMarks.length > 0
    ? evaluateStarTalentLingyue({
        actor,
        talentIds: input.talentIds,
        pageId: input.pageId,
        abilityId: input.abilityId,
        ability: input.ability,
        state: preActionState,
        isMonsterBattle: input.isMonsterBattle,
        roundNumber: input.roundNumber,
        friendlyOutputSectCount: input.friendlyOutputSectCount,
        starBurstActive: input.starBurstActive,
        target: input.target,
        isMarkConsumptionEvent: true,
        markCountBeforeConsumption: preActionMarks.length,
      })
    : evaluation;
  // Automatically triggered mark consumption is also a "consume marks" event for 13144; it is checked once after all of this
  // action's consumption is done, still at most once per round.
  if (consumptionEvaluation.markGainChanceBps > 0 && consumedMarks.length > 0
    && state.consumeTriggerRound !== input.roundNumber) {
    state.consumeTriggerRound = input.roundNumber;
    if (input.roll?.(`lingyue.${input.pageId ?? actor.starTalentPageId}.consume-mark`, consumptionEvaluation.markGainChanceBps) === true) {
      gainedMarks.push(...gainLingyueMarks(state, 1, input.markId, input.roll));
    }
  }
  const endedGuwu = path === "qinghui" && state.lastActionDelaysRevive;
  if (endedGuwu) state.guwuUntilRound = undefined;
  let gainedRage = 0;
  if (path === "liuguang") {
    const settled = settleLiuguangMarkGain(state, talents, input.roundNumber, input.markId, input.roll);
    gainedMarks.push(...settled.gained);
    consumedMarks.push(...settled.consumed);
    gainedRage = settleLiuguangConsumption(state, talents, skills, input.roundNumber, consumedMarks.length);
  }
  const gainedGuwuFromConsumption = maybeGrantLiuguangGuwu(
    state,
    talents,
    input.roundNumber,
    hadFourIdenticalMarksBeforeConsumption,
  ) || (path === "qinghui" && settleQinghuiGuwu(state, input.roundNumber, false));
  return {
    evaluation,
    consumedMarks,
    gainedMarks,
    gainedInfusionUses,
    gainedGuwuRounds: gainedGuwuFromConsumption
      ? 3
      : state.guwuUntilRound === input.roundNumber ? 1 : 0,
    gainedRage,
    endedGuwu,
  };
}

export interface LingyueInfusionInput {
  roundNumber: number;
  pageId?: number;
  talentIds?: readonly number[];
  markId?: string;
  roll?: (checkId: string, chanceBps: number) => boolean;
}

export interface LingyueInfusionResult {
  success: boolean;
  consumedMarks: string[];
  gainedMarks: string[];
  gainedGuwuRounds: number;
  changedMarkIndex?: number;
  changedMarkId?: string;
  reason?: "wrong-path" | "talent-not-learned" | "no-mark" | "no-infusion-use"
    | "guwu-active" | "no-adjustable-mark";
}

const MAX_RAGE = 150;

/**
 * Standalone infusion entry for the authenticated API. Qinghui spends one infusion use and changes the earliest
 * off-color mark to the first mark's color; with four identical marks it automatically consumes all four and
 * enters guwu under the current WEGO setting. Liuguang 13137 consumes one current mark instead. Neither path
 * creates a battle action.
 */
export function applyLingyueInfusion(
  state: LingyueBattleState,
  actor: UnitState,
  input: LingyueInfusionInput,
): LingyueInfusionResult {
  const pageId = input.pageId ?? actor.starTalentPageId;
  const talentIds = lingyueRuleIds(input.talentIds ?? actor.starTalentIds ?? [], pageId);
  const path = lingyuePathForPage(pageId);
  if (path === undefined) {
    return { success: false, consumedMarks: [], gainedMarks: [], gainedGuwuRounds: 0, reason: "wrong-path" };
  }
  if (path === "liuguang" && !talentIds.includes(13137)) {
    return { success: false, consumedMarks: [], gainedMarks: [], gainedGuwuRounds: 0, reason: "talent-not-learned" };
  }
  if ((state.guwuUntilRound ?? 0) >= input.roundNumber) {
    return { success: false, consumedMarks: [], gainedMarks: [], gainedGuwuRounds: 0, reason: "guwu-active" };
  }
  if (state.marks.length === 0) {
    return { success: false, consumedMarks: [], gainedMarks: [], gainedGuwuRounds: 0, reason: "no-mark" };
  }
  if (path === "qinghui") {
    if (state.infusionUses <= 0) {
      return { success: false, consumedMarks: [], gainedMarks: [], gainedGuwuRounds: 0, reason: "no-infusion-use" };
    }
    state.infusionUses -= 1;
    if (fourIdenticalLingyueMarks(state)) {
      const consumedMarks = consumeLingyueMarks(state, 4);
      state.guwuUntilRound = Math.max(state.guwuUntilRound ?? 0, input.roundNumber + 2);
      return {
        success: consumedMarks.length === 4,
        consumedMarks,
        gainedMarks: [],
        gainedGuwuRounds: consumedMarks.length === 4 ? 3 : 0,
      };
    }
    const firstMark = state.marks[0];
    if (firstMark === undefined) {
      state.infusionUses += 1;
      return { success: false, consumedMarks: [], gainedMarks: [], gainedGuwuRounds: 0, reason: "no-mark" };
    }
    const changedMarkIndex = state.marks.findIndex((mark, index) => index > 0 && mark !== firstMark);
    if (changedMarkIndex < 0) {
      state.infusionUses += 1;
      return { success: false, consumedMarks: [], gainedMarks: [], gainedGuwuRounds: 0, reason: "no-adjustable-mark" };
    }
    state.marks[changedMarkIndex] = firstMark;
    const enteredGuwu = settleQinghuiGuwu(state, input.roundNumber, false);
    return {
      success: true,
      consumedMarks: enteredGuwu ? Array.from({ length: 4 }, () => firstMark) : [],
      gainedMarks: [],
      changedMarkIndex,
      changedMarkId: firstMark,
      gainedGuwuRounds: enteredGuwu ? 3 : 0,
    };
  }
  const result = applyLingyueActionState(state, actor, {
    operation: "infusion",
    abilityId: "lingyue-infuse",
    roundNumber: input.roundNumber,
    pageId,
    talentIds: input.talentIds,
    markId: input.markId,
    roll: input.roll,
  });
  // The planning phase has no battle units; rage is written straight back to the snapshot so it can be used in this round's commands.
  if (result.gainedRage > 0) actor.rage = Math.min(MAX_RAGE, (actor.rage ?? 0) + result.gainedRage);
  return {
    success: result.consumedMarks.length === 1,
    consumedMarks: result.consumedMarks,
    gainedMarks: result.gainedMarks,
    gainedGuwuRounds: result.gainedGuwuRounds,
  };
}

/**
 * Applies one infusion to the battle snapshot in the planning phase; the server infusion API, offline training
 * and random tests share this rewrite.
 * Rolls use the given battle seed; on failure the snapshot stays unchanged. Callers validate side, alive state and sect.
 */
export function infuseLingyueInBattle(battle: BattleState, actorId: UnitId, seed: string): LingyueInfusionResult {
  const actor = battle.units[actorId]!;
  const previous = structuredClone(actor.starTalentBattle);
  const lingyue = ensureLingyueBattleState(actor.starTalentBattle ?? (actor.starTalentBattle = {}));
  const random = createBattleRandom(seed);
  const result = applyLingyueInfusion(lingyue, actor, {
    roundNumber: battle.round,
    pageId: actor.starTalentPageId,
    talentIds: actor.starTalentIds,
    markId: lingyue.automaticMarkId,
    roll: (_checkId, chanceBps) => random({
      round: battle.round,
      actionId: "lingyue-infuse",
      sourceId: actor.id,
      targetId: actor.id,
      checkId: "star-talent.lingyue-infuse",
    }) < chanceBps,
  });
  if (!result.success) {
    if (previous === undefined) delete actor.starTalentBattle;
    else actor.starTalentBattle = previous;
  }
  return result;
}

export interface LingyueRoundStartResult {
  gainedMarks: string[];
}

export function applyLingyueRoundStart(
  state: LingyueBattleState,
  actor: UnitState,
  input: { roundNumber: number; pageId?: number; talentIds?: readonly number[]; markId?: string; roll?: LingyueRoll },
): LingyueRoundStartResult {
  const pageId = input.pageId ?? actor.starTalentPageId;
  const path = lingyuePathForPage(pageId);
  if (path === undefined) return { gainedMarks: [] };
  const talents = new Set(lingyueRuleIds(input.talentIds ?? actor.starTalentIds ?? [], pageId));
  state.consumedMarksThisRound = 0;
  if ((state.liuguangHealingUntilRound ?? 0) < input.roundNumber) {
    state.liuguangHealingStacks = 0;
    state.liuguangHealingUntilRound = undefined;
  }
  const gained: string[] = [];
  const id = input.markId ?? state.automaticMarkId;
  if (input.roundNumber === 1 && state.entryMarksGranted !== true) {
    if (path === "qinghui" && talents.has(13043)) gained.push(...gainLingyueSameMark(state, 2, id, input.roll));
    if (talents.has(path === "qinghui" ? 13038 : 13138)) gained.push(...gainLingyueMarks(state, 2, id, input.roll));
    if (path === "qinghui") capQinghuiMarks(state, input.roll);
    state.entryMarksGranted = true;
  }
  if (path === "qinghui") {
    // Same as round end: first settle chengguang 3 infusion by "mark count is 4", then check four identical marks for guwu.
    maybeGrantQinghuiInfusionUses(state, [...talents], input.roundNumber);
    settleQinghuiGuwu(state, input.roundNumber, false);
  }
  return { gainedMarks: gained };
}

export interface LingyueRoundEndResult {
  gainedMarks: string[];
  consumedMarks: string[];
  gainedGuwuRounds: number;
  gainedRage: number;
}

export function applyLingyueRoundEnd(
  state: LingyueBattleState,
  actor: UnitState,
  input: {
    roundNumber: number;
    pageId?: number;
    talentIds?: readonly number[];
    markId?: string;
    roll?: (checkId: string, chanceBps: number) => boolean;
  },
): LingyueRoundEndResult {
  const pageId = input.pageId ?? actor.starTalentPageId;
  const path = lingyuePathForPage(pageId);
  if (path === undefined) return { gainedMarks: [], consumedMarks: [], gainedGuwuRounds: 0, gainedRage: 0 };
  const talents = new Set(lingyueRuleIds(input.talentIds ?? actor.starTalentIds ?? [], pageId));
  const gainedMarks: string[] = [];
  const consumedMarks: string[] = [];
  let gainedRage = 0;
  const markId = input.markId ?? state.automaticMarkId;
  const hadFourIdenticalMarksBeforeConsumption = fourIdenticalLingyueMarks(state);
  const mayGain = !(path === "qinghui" && (state.guwuUntilRound ?? 0) >= input.roundNumber);
  if (mayGain && talents.has(path === "qinghui" ? 13052 : 13137)) {
    gainedMarks.push(...gainLingyueMarks(state, 1, markId, input.roll));
  }
  const chanceTalent = path === "qinghui" ? 13042 : 13143;
  if (mayGain && talents.has(chanceTalent) && state.markRoundEndTriggeredRound !== input.roundNumber) {
    state.markRoundEndTriggeredRound = input.roundNumber;
    if (input.roll?.(`lingyue.${chanceTalent}.round-end-mark`, 3_500) === true) {
      gainedMarks.push(...gainLingyueMarks(state, 1, markId, input.roll));
    }
  }
  if (path === "qinghui") {
    capQinghuiMarks(state, input.roll);
    maybeGrantQinghuiInfusionUses(state, [...talents], input.roundNumber);
    const guwuMarks = [...state.marks];
    if (settleQinghuiGuwu(state, input.roundNumber, true)) consumedMarks.push(...guwuMarks);
  } else {
    const beforeConsumption = [...state.marks];
    const settled = settleLiuguangMarkGain(state, [...talents], input.roundNumber, markId, input.roll);
    gainedMarks.push(...settled.gained);
    consumedMarks.push(...settled.consumed);
    if (consumedMarks.length > 0 && talents.has(13144) && state.consumeTriggerRound !== input.roundNumber) {
      state.consumeTriggerRound = input.roundNumber;
      const chanceBps = Math.min(10_000, 3_500 + beforeConsumption.length * 500);
      if (input.roll?.(`lingyue.${pageId}.consume-mark`, chanceBps) === true) {
        gainedMarks.push(...gainLingyueMarks(state, 1, markId, input.roll));
        const extra = settleLiuguangMarkGain(state, [...talents], input.roundNumber, markId, input.roll);
        gainedMarks.push(...extra.gained);
        consumedMarks.push(...extra.consumed);
      }
    }
    gainedRage = settleLiuguangConsumption(state, [...talents],
      lingyueSkillIds(input.talentIds ?? actor.starTalentIds ?? [], pageId), input.roundNumber, consumedMarks.length, true);
    maybeGrantLiuguangGuwu(state, [...talents], input.roundNumber, hadFourIdenticalMarksBeforeConsumption, true);
  }
  // Guwu rounds usable after round end, counted from the next round.
  const gainedGuwuRounds = state.guwuUntilRound !== undefined && state.guwuUntilRound > input.roundNumber
    ? state.guwuUntilRound - input.roundNumber
    : 0;
  return { gainedMarks, consumedMarks, gainedGuwuRounds, gainedRage };
}
