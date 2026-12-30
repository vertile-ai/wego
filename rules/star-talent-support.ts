import { nativeStarTalentDefinition, starEffectSkillId } from "./star-talents";
import type { AbilityDefinition, StatusInstance, UnitState } from "./types";

/** Star talent nodes come from static reference client data; at runtime they bind only by native talent/skill id. */

export type StarTalentSupportPath =
  | "wuliang-recovery"
  | "wuliang-benediction"
  | "nanhai-putuo-spring-rain"
  | "nanhai-putuo-compassion"
  | "youming-difu-dominion"
  | "youming-difu-spirit-link"
  | "youming-difu-mingwang";

export type StarTalentSupportHandling = "direct" | "hook" | "unhandled";

export interface StarTalentSupportRule {
  nativeTalentId: number;
  nativeSkillId: number;
  pageId: number;
  path: StarTalentSupportPath;
  name: string;
  handling: StarTalentSupportHandling;
  unhandledEvent?: string;
}

export interface StarTalentSupportUnresolvedEffect {
  nativeTalentId: number;
  nativeSkillId: number;
  pageId: number;
  path: StarTalentSupportPath;
  name: string;
  sourceDescription: string;
  reason: string;
}

export type StarTalentSupportRoll = (checkId: string, chanceBps: number) => boolean;

/**
 * The resolver passes an already-decided event context when calling this module.
 * Fields such as `isHealingAction`, target HP and first use are not inferred from the Chinese descriptions;
 * the current skill / round handler supplies them explicitly.
 */
export interface StarTalentSupportInput {
  actor: UnitState;
  talentIds?: readonly number[];
  pageId?: number;
  abilityId: string;
  target?: UnitState;
  allies?: ReadonlyArray<Pick<UnitState, "id">>;
  isMonsterBattle?: boolean;
  isPlayerBattle?: boolean;
  isNight?: boolean;
  isHealingAction?: boolean;
  isReviveAction?: boolean;
  isFirstRound?: boolean;
  isFirstUse?: boolean;
  isSelectedTarget?: boolean;
  isCritical?: boolean;
  targetCurrentHpBps?: number;
  targetHasLotus?: boolean;
  targetHasGreatCompassion?: boolean;
  targetHasSpirit?: boolean;
  targetHasSpiritGlowFromActor?: boolean;
  targetHasGalan?: boolean;
  targetHasTaunt?: boolean;
  isSingleTargetAction?: boolean;
  targetIsPet?: boolean;
  targetHasLifeSiphon?: boolean;
  actorIsGhostPet?: boolean;
  isActionDamage?: boolean;
  targetWasDefeated?: boolean;
  /** The battle resolver reads the persistent cooldown of 8611; the module only skips this trigger. */
  wuliangSharedBreathLuohanOnCooldown?: boolean;
  /** The once-per-hero limit of 11517 is read from the caster's battle snapshot. */
  putuoSoulReviveBonusAlreadyUsed?: boolean;
  actorHasSenluo?: boolean;
  twoUnderworldCompanions?: boolean;
  targetEnteredMidBattle?: boolean;
  roundsSinceLotus?: number;
  roundNumber?: number;
  consecutiveUseCount?: number;
  friendlyOutputSectCount?: number;
  guStatusCount?: number;
  abilityCategory?: "sect" | "soulFormula" | "starBurst";
  statusIdToApply?: string;
  roll?: StarTalentSupportRoll;
}

export type StarTalentSupportHookKind =
  | "apply-status"
  | "extend-status"
  | "revive-follow-up"
  | "healing-follow-up"
  | "target-selection"
  | "round-end"
  | "summon-follow-up"
  | "damage-follow-up"
  | "ability-cost"
  | "damage-guard"
  | "rage-follow-up";

/**
 * Event hooks use native effect semantics; statusId is an explicit status name, not a generic fake buff.
 * The main resolver creates / updates the actual `StatusInstance` and its lifecycle.
 */
export interface StarTalentSupportHook {
  nativeTalentId: number;
  nativeSkillId: number;
  kind: StarTalentSupportHookKind;
  event: string;
  statusId?:
    | "lotus"
    | "greatCompassion"
    | "liuli"
    | "galanZhanqi"
    | "luohanJinshen"
    | "mingwangZhenyu"
    | "lingXing"
    | "senluo"
    | "lotusIntent"
    | "lifeSiphon"
    | "hueiMing"
    | "deathTether"
    | "fearOnFirstHit"
    | "feared";
  remainingRounds?: number;
  chanceBps?: number;
  amountBps?: number;
  amountFlat?: number;
  targetCount?: number;
  maxStacks?: number;
  intervalRounds?: number;
  targetPriorityKind?: "lower-physical-defense" | "lower-magic-attack" | "lowest-pet-hp";
  targetScope?: "selected" | "other" | "allies" | "lowest";
}

export interface StarTalentSupportStats {
  healingPowerBonusBps: number;
  /** Biyou III restores injury equal to 30% of healing only on the two Wuliang soul formulas. */
  healingInjuryBonusBps?: number;
  healingReceivedBonusBps: number;
  healingCriticalChanceBonusBps: number;
  healingWeaponAttackBps: number;
  healingFlatBonus: number;
  /** Counts toward base healing, affected by healing bonuses and falloff. */
  healingBaseFlat: number;
  /** Healing bonus added only when this heal is critical. */
  healingCriticalPowerBonusBps: number;
  healingRollMinBps?: number;
  healingRollMaxBps?: number;
  healingIgnoresReduction: boolean;
  magicCriticalChanceBonusBps: number;
  magicDamageReductionBps: number;
  physicalDamageReductionBps: number;
  incomingPhysicalDamageReductionBps: number;
  magicAbsorbChanceBonusBps: number;
  magicAbsorbChancePenaltyBps: number;
  damageBonusBps: number;
  physicalAttackFlat: number;
  physicalHitRateBonusBps: number;
  /** Application success rate of statuses such as Dark Aura; do not mix it into physical hit rate. */
  statusApplicationChanceBonusBps: number;
  nightDefensePenaltyIgnored: boolean;
}

export interface StarTalentSupportAbilityChanges {
  rageCostDelta: number;
  rageCostMultiplierBps?: number;
  additionalTargetCount: number;
  /** Native "targets fixed at N": N is the final total target count, not the extra target count. */
  fixedTargetCount?: number;
  extraTargetChanceBps: number;
  targetPriorityKind?: "lower-physical-defense" | "lower-magic-attack" | "lowest-pet-hp";
  endRoundHealingFlat?: number;
}

export interface StarTalentSupportChance {
  nativeTalentId: number;
  checkId: string;
  chanceBps: number;
  success?: boolean;
}

export interface StarTalentSupportEvaluation {
  rules: readonly StarTalentSupportRule[];
  stats: StarTalentSupportStats;
  ability: StarTalentSupportAbilityChanges;
  hooks: readonly StarTalentSupportHook[];
  chances: readonly StarTalentSupportChance[];
  unhandled: readonly StarTalentSupportUnresolvedEffect[];
}

type RuleTuple = [nativeSkillId: number, path: StarTalentSupportPath, name: string, handling: StarTalentSupportHandling, unhandledEvent?: string];

/**
 * sourceSkillId comes from the static merged table of 01422/01346. It is stable across level pages,
 * so the native talentIds of 0-99 and 100-119 need not be written as two rule sets.
 */
const RULE_TUPLES: readonly RuleTuple[] = [
  [7201, "wuliang-recovery", "无量星穹之力", "direct"],
  [7201, "wuliang-benediction", "无量星穹之力", "direct"],
  [8600, "wuliang-recovery", "青冥", "direct"],
  [8600, "wuliang-benediction", "青冥", "direct"],
  [8601, "wuliang-recovery", "蓝玉一", "direct"],
  [8649, "wuliang-recovery", "蓝玉一", "direct"],
  [8662, "wuliang-recovery", "蓝玉一", "direct"],
  [11113, "wuliang-recovery", "蓝玉二", "direct"],
  [8603, "wuliang-recovery", "蓝玉三", "direct"],
  [11115, "wuliang-recovery", "橙光一", "direct"],
  [8605, "wuliang-recovery", "橙光二", "direct"],
  [8606, "wuliang-recovery", "橙光三", "direct"],
  [8607, "wuliang-recovery", "碧幽一", "direct"],
  [8608, "wuliang-recovery", "碧幽二", "direct"],
  [8609, "wuliang-recovery", "碧幽三", "direct"],
  [8610, "wuliang-recovery", "紫电一", "direct"],
  [8611, "wuliang-recovery", "紫电二", "direct"],
  [8612, "wuliang-recovery", "紫电三", "direct"],
  [8615, "wuliang-recovery", "赤霄三", "direct"],
  [8616, "wuliang-recovery", "褐晶", "direct"],
  [7251, "wuliang-recovery", "无量星爆二", "hook", "星爆状态下治疗、复活和异常清除由星爆事件接线"],
  [8617, "wuliang-benediction", "蓝玉一", "direct"],
  [8618, "wuliang-benediction", "蓝玉二", "direct"],
  [8619, "wuliang-benediction", "蓝玉三", "direct"],
  [8604, "wuliang-benediction", "橙光一", "direct"],
  [11110, "wuliang-benediction", "橙光二", "direct"],
  [8620, "wuliang-benediction", "橙光三", "direct"],
  [11119, "wuliang-benediction", "橙光三", "direct"],
  [8626, "wuliang-benediction", "碧幽一", "direct"],
  [8622, "wuliang-benediction", "碧幽二", "direct"],
  [8612, "wuliang-benediction", "碧幽三", "direct"],
  [8623, "wuliang-benediction", "紫电一", "direct"],
  [8628, "wuliang-benediction", "紫电二", "direct"],
  [8699, "wuliang-benediction", "紫电三", "direct"],
  [11109, "wuliang-benediction", "碧幽三", "direct"],
  [11120, "wuliang-recovery", "橙光二", "direct"],
  [8669, "wuliang-recovery", "碧幽二", "direct"],
  [8613, "wuliang-recovery", "赤霄一", "direct"],
  [11114, "wuliang-recovery", "赤霄二", "direct"],
  [11114, "wuliang-benediction", "赤霄二", "direct"],
  [11117, "wuliang-benediction", "蓝玉三", "direct"],
  [11118, "wuliang-benediction", "橙光一", "direct"],
  [8621, "wuliang-benediction", "紫电三", "direct"],
  [8684, "wuliang-benediction", "赤霄一", "direct"],
  [11111, "wuliang-benediction", "赤霄一", "direct"],
  [8685, "wuliang-benediction", "赤霄二", "direct"],
  [11121, "wuliang-benediction", "赤霄三", "direct"],
  [8631, "wuliang-benediction", "赤霄三", "direct"],
  [7202, "wuliang-benediction", "无量星爆一", "hook", "星爆复活和降生状态由星爆事件接线"],

  [7601, "nanhai-putuo-spring-rain", "普陀星穹之力", "direct"],
  [7601, "nanhai-putuo-compassion", "普陀星穹之力", "direct"],
  [9000, "nanhai-putuo-spring-rain", "青冥", "direct"],
  [9000, "nanhai-putuo-compassion", "青冥", "direct"],
  [9028, "nanhai-putuo-spring-rain", "蓝玉一", "direct"],
  [9002, "nanhai-putuo-spring-rain", "蓝玉二", "direct"],
  [9003, "nanhai-putuo-spring-rain", "蓝玉三", "direct"],
  [9030, "nanhai-putuo-spring-rain", "橙光一", "direct"],
  [9005, "nanhai-putuo-spring-rain", "橙光二", "direct"],
  [9006, "nanhai-putuo-spring-rain", "橙光三", "direct"],
  [9007, "nanhai-putuo-spring-rain", "碧幽一", "direct"],
  [9008, "nanhai-putuo-spring-rain", "碧幽二", "direct"],
  [11517, "nanhai-putuo-spring-rain", "碧幽二", "direct"],
  [9009, "nanhai-putuo-spring-rain", "碧幽三", "direct"],
  [11511, "nanhai-putuo-spring-rain", "紫电一", "direct"],
  [9060, "nanhai-putuo-spring-rain", "紫电二", "direct"],
  [9011, "nanhai-putuo-spring-rain", "紫电二", "direct"],
  [9012, "nanhai-putuo-spring-rain", "紫电三", "direct"],
  [9070, "nanhai-putuo-spring-rain", "碧幽二", "direct"],
  [11515, "nanhai-putuo-spring-rain", "碧幽三", "direct"],
  [9029, "nanhai-putuo-spring-rain", "赤霄一", "direct"],
  [9014, "nanhai-putuo-spring-rain", "赤霄二", "direct"],
  [11512, "nanhai-putuo-spring-rain", "赤霄二", "direct"],
  [9015, "nanhai-putuo-spring-rain", "赤霄三", "direct"],
  [9016, "nanhai-putuo-spring-rain", "褐晶", "direct"],
  [7651, "nanhai-putuo-spring-rain", "普陀星爆二", "hook", "星爆额外目标和复活目标选择由星爆事件接线"],
  [9001, "nanhai-putuo-compassion", "蓝玉一", "direct"],
  [9031, "nanhai-putuo-compassion", "蓝玉二", "direct"],
  [9017, "nanhai-putuo-compassion", "蓝玉三", "direct"],
  [9004, "nanhai-putuo-compassion", "橙光一", "direct"],
  [9025, "nanhai-putuo-compassion", "橙光二", "direct"],
  [11513, "nanhai-putuo-compassion", "橙光三", "direct"],
  [9026, "nanhai-putuo-compassion", "碧幽一", "direct"],
  [9061, "nanhai-putuo-compassion", "碧幽二", "direct"],
  [9032, "nanhai-putuo-compassion", "碧幽三", "direct"],
  [9020, "nanhai-putuo-compassion", "紫电一", "direct"],
  [9011, "nanhai-putuo-compassion", "紫电二", "direct"],
  [11500, "nanhai-putuo-compassion", "紫电三", "direct"],
  [11503, "nanhai-putuo-compassion", "蓝玉二", "direct"],
  [11516, "nanhai-putuo-compassion", "橙光三", "direct"],
  [11509, "nanhai-putuo-compassion", "碧幽二", "direct"],
  [11510, "nanhai-putuo-compassion", "碧幽三", "direct"],
  [9021, "nanhai-putuo-compassion", "紫电三", "direct"],
  [9027, "nanhai-putuo-compassion", "赤霄一", "direct"],
  [11514, "nanhai-putuo-compassion", "赤霄二", "direct"],
  [9022, "nanhai-putuo-compassion", "赤霄三", "direct"],
  [9024, "nanhai-putuo-compassion", "褐晶", "direct"],
  [7602, "nanhai-putuo-compassion", "普陀星爆一", "hook", "星爆复活和驱逐/断魂清除由星爆事件接线"],

  [8101, "youming-difu-dominion", "地府星穹之力", "direct"],
  [8101, "youming-difu-spirit-link", "地府星穹之力", "direct"],
  [9500, "youming-difu-dominion", "青冥", "direct"],
  [12076, "youming-difu-dominion", "蓝玉一", "direct"],
  [9502, "youming-difu-dominion", "蓝玉二", "direct"],
  [12077, "youming-difu-dominion", "蓝玉三", "direct"],
  [9504, "youming-difu-dominion", "橙光一", "direct"],
  [12078, "youming-difu-dominion", "橙光二", "direct"],
  [9506, "youming-difu-dominion", "橙光三", "direct"],
  [9549, "youming-difu-dominion", "碧幽一", "direct"],
  [9508, "youming-difu-dominion", "碧幽二", "direct"],
  [9569, "youming-difu-dominion", "碧幽三", "direct"],
  [9510, "youming-difu-dominion", "紫电一", "direct"],
  [12079, "youming-difu-dominion", "紫电三", "direct"],
  [9554, "youming-difu-dominion", "赤霄一", "direct"],
  [9516, "youming-difu-dominion", "褐晶", "direct"],
  [9595, "youming-difu-dominion", "碧幽一", "direct"],
  [9596, "youming-difu-dominion", "碧幽二", "direct"],
  [9550, "youming-difu-dominion", "紫电二", "direct"],
  [12080, "youming-difu-dominion", "赤霄二", "direct"],
  [9555, "youming-difu-dominion", "赤霄三", "direct"],
  [8102, "youming-difu-dominion", "地府星爆一", "direct"],
  [9532, "youming-difu-spirit-link", "青冥", "direct"],
  [9533, "youming-difu-spirit-link", "蓝玉一", "direct"],
  [9534, "youming-difu-spirit-link", "蓝玉二", "direct"],
  [9535, "youming-difu-spirit-link", "蓝玉三", "direct"],
  [9536, "youming-difu-spirit-link", "橙光一", "direct"],
  [9537, "youming-difu-spirit-link", "橙光二", "direct"],
  [9538, "youming-difu-spirit-link", "橙光三", "direct"],
  [9540, "youming-difu-spirit-link", "碧幽一", "direct"],
  [9539, "youming-difu-spirit-link", "碧幽二", "direct"],
  [9547, "youming-difu-spirit-link", "碧幽二", "direct"],
  [9541, "youming-difu-spirit-link", "碧幽三", "direct"],
  [9542, "youming-difu-spirit-link", "紫电一", "direct"],
  [12085, "youming-difu-spirit-link", "赤霄二", "direct"],
  [9544, "youming-difu-spirit-link", "紫电三", "direct"],
  [12073, "youming-difu-spirit-link", "碧幽一", "direct"],
  [12084, "youming-difu-spirit-link", "紫电二", "direct"],
  [9545, "youming-difu-spirit-link", "赤霄一", "direct"],
  [12086, "youming-difu-spirit-link", "赤霄三", "direct"],
  [9548, "youming-difu-spirit-link", "褐晶", "direct"],
  [8152, "youming-difu-spirit-link", "地府星爆三", "direct"],

  // Youming Difu: Mingwang (page 1108, bound by native sourceSkillId).
  [8101, "youming-difu-mingwang", "地府星穹之力", "direct"],
  [9517, "youming-difu-mingwang", "青冥", "direct"],
  [9518, "youming-difu-mingwang", "蓝玉一", "direct"],
  [9502, "youming-difu-mingwang", "蓝玉二", "direct"],
  [12087, "youming-difu-mingwang", "蓝玉三", "direct"],
  [9522, "youming-difu-mingwang", "橙光一", "direct"],
  [12081, "youming-difu-mingwang", "橙光二", "direct"],
  [9521, "youming-difu-mingwang", "橙光三", "direct"],
  [9551, "youming-difu-mingwang", "碧幽一", "direct"],
  [9520, "youming-difu-mingwang", "碧幽二", "direct"],
  [9552, "youming-difu-mingwang", "碧幽三", "direct"],
  [8151, "youming-difu-mingwang", "星爆", "direct"],
  [9525, "youming-difu-mingwang", "紫电一", "direct"],
  [12025, "youming-difu-mingwang", "紫电二", "direct"],
  [12082, "youming-difu-mingwang", "紫电三", "direct"],
  [12034, "youming-difu-mingwang", "碧幽一", "direct"],
  [12036, "youming-difu-mingwang", "碧幽三", "direct"],
  [9526, "youming-difu-mingwang", "紫电二", "direct"],
  [9556, "youming-difu-mingwang", "赤霄一", "direct"],
  [12083, "youming-difu-mingwang", "赤霄二", "direct"],
  [9557, "youming-difu-mingwang", "赤霄三", "direct"],
  [9531, "youming-difu-mingwang", "褐晶", "direct"],
];

const rulesBySkillId = new Map<number, StarTalentSupportRule[]>();
for (const [nativeSkillId, path, name, handling, unhandledEvent] of RULE_TUPLES) {
  // page/talent are read from nativeStarTalentDefinition at call time; the 0 here
  // is only a static rule index placeholder and is never returned to the resolver as the current page definition.
  const entries = rulesBySkillId.get(nativeSkillId) ?? [];
  entries.push({
    nativeTalentId: 0,
    nativeSkillId,
    pageId: 0,
    path,
    name,
    handling,
    ...(unhandledEvent === undefined ? {} : { unhandledEvent }),
  });
  rulesBySkillId.set(nativeSkillId, entries);
}

function supportPathForDefinition(definition: { pathName: string }): StarTalentSupportPath | undefined {
  // Reads only the path field of 01422, never guesses the path from effect text.
  if (definition.pathName.startsWith("悬壶")) return "wuliang-recovery";
  if (definition.pathName.startsWith("禅心")) return "wuliang-benediction";
  if (definition.pathName.startsWith("春雨")) return "nanhai-putuo-spring-rain";
  if (definition.pathName.startsWith("慈恩")) return "nanhai-putuo-compassion";
  if (definition.pathName.startsWith("主宰")) return "youming-difu-dominion";
  if (definition.pathName.startsWith("通灵")) return "youming-difu-spirit-link";
  if (definition.pathName.startsWith("冥王")) return "youming-difu-mingwang";
  return undefined;
}

const supportRulesCache = new Map<string, readonly StarTalentSupportRule[]>();

/** Returns rules exactly by the native talentId of the current battle page; queried on every damage during resolution, cached by input, return value is read-only. */
export function starTalentSupportRulesFor(
  talentIds: readonly number[],
  pageId?: number,
): readonly StarTalentSupportRule[] {
  const key = `${pageId ?? ""}|${talentIds.join(",")}`;
  const cached = supportRulesCache.get(key);
  if (cached) return cached;
  const result: StarTalentSupportRule[] = [];
  for (const talentId of talentIds) {
    const definition = nativeStarTalentDefinition(talentId, pageId);
    if (!definition) continue;
    const path = supportPathForDefinition(definition);
    for (const rule of rulesBySkillId.get(starEffectSkillId(definition.sourceSkillId)) ?? []) {
      if (path !== rule.path) continue;
      result.push({
        ...rule,
        nativeTalentId: definition.sourceTalentId,
        nativeSkillId: definition.sourceSkillId,
        pageId: definition.pageId,
      });
    }
  }
  supportRulesCache.set(key, result);
  return result;
}

function sourceDescriptionFor(rule: StarTalentSupportRule): string {
  return nativeStarTalentDefinition(rule.nativeTalentId, rule.pageId)?.description ?? "原生节点定义未找到";
}

/** Rage cost changes from support star talents (9027, 11513, 11516, 12081); shared by command validation, skill bar display and actual spending. */
export function abilityWithSupportStarRage(unit: UnitState, ability: AbilityDefinition, round: number): AbilityDefinition {
  if (!ability.rageCost) return ability;
  const lastGuard = unit.starTalentBattle?.putuoLotusGuardRound;
  const change = evaluateStarTalentSupport({ actor: unit, abilityId: ability.id,
    consecutiveUseCount: lastGuard !== undefined && lastGuard >= round - 1 ? 1 : 0 }).ability;
  if (change.rageCostDelta === 0) return ability;
  return { ...ability, rageCost: Math.floor(Math.max(0, ability.rageCost + change.rageCostDelta)
    * (change.rageCostMultiplierBps ?? 10_000) / 10_000) };
}

/** Returns native events still to be consumed by the main resolver, with their evidence. */
export function unhandledStarTalentSupportEffectsFor(
  talentIds: readonly number[],
  pageId?: number,
): StarTalentSupportUnresolvedEffect[] {
  return starTalentSupportRulesFor(talentIds, pageId)
    .filter(rule => rule.handling !== "direct")
    .map(rule => ({
      nativeTalentId: rule.nativeTalentId,
      nativeSkillId: rule.nativeSkillId,
      pageId: rule.pageId,
      path: rule.path,
      name: rule.name,
      sourceDescription: sourceDescriptionFor(rule),
      reason: rule.unhandledEvent ?? "该节点含有本模块未直接消费的战斗事件",
    }));
}

const WULIANG_HEAL_SKILLS = new Set([
  "sect_wuliang_recovery_spring_dew",
  "sect_wuliang_recovery_shared_breath",
  "sect_wuliang_recovery_revive_blessing",
  "sect_wuliang_recovery_clear_mind",
  "sect_wuliang_recovery_steady_pulse",
  "sect_wuliang_benediction_spring_dew",
  "sect_wuliang_benediction_shared_breath",
  "sect_wuliang_benediction_revive_blessing",
  "sect_wuliang_benediction_clear_mind",
  "sect_wuliang_benediction_steady_pulse",
]);
export const WULIANG_GROUP_HEALS: ReadonlySet<string> = new Set([
  "sect_wuliang_recovery_shared_breath",
  "sect_wuliang_recovery_steady_pulse",
  "sect_wuliang_benediction_shared_breath",
  "sect_wuliang_benediction_steady_pulse",
]);
const WULIANG_REVIVES = new Set([
  "sect_wuliang_recovery_fury_control",
  "sect_wuliang_recovery_revive_blessing",
  "sect_wuliang_benediction_fury_control",
  "sect_wuliang_benediction_revive_blessing",
]);
const WULIANG_TARGETED_HEALS = new Set([
  "sect_wuliang_recovery_spring_dew",
  "sect_wuliang_recovery_steady_pulse",
  "sect_wuliang_benediction_spring_dew",
  "sect_wuliang_benediction_steady_pulse",
]);
const WULIANG_PVE_CRITICAL_SPELLS = new Set([
  "sect_wuliang_recovery_pure_chant",
  "sect_wuliang_benediction_pure_chant",
]);
const PUTUO_LOTUS = new Set([
  "sect_nanhai_putuo_spring_rain_rain_touch",
  "sect_nanhai_putuo_compassion_rain_touch",
]);
const PUTUO_REVIVES = new Set([
  "sect_nanhai_putuo_spring_rain_kindle_life",
  "sect_nanhai_putuo_compassion_kindle_life",
  "soul_nanhai_putuo_sara-double",
  "soul_nanhai_putuo_paradise-return",
]);
/** The native text of 11517 only names Huihun Ganlu; same-named revivals of Suoluo Shuang / Jile Huitian are not generalized into it. */
const PUTUO_SOUL_REVIVE = new Set(["sect_nanhai_putuo_spring_rain_kindle_life"]);
const PUTUO_TARGETED_HEALS = new Set([
  ...PUTUO_LOTUS,
  "sect_nanhai_putuo_spring_rain_compassion_wave",
  "sect_nanhai_putuo_compassion_compassion_wave",
]);
const PUTUO_ELEMENTAL_SPELLS = new Set([
  "sect_nanhai_putuo_compassion_sun_radiance",
  "sect_nanhai_putuo_compassion_water_spirit",
  "sect_nanhai_putuo_compassion_thunder_spirit",
]);
const PUTUO_LOTUS_CASHOUT = new Set([
  "sect_nanhai_putuo_spring_rain_compassion_wave",
  "sect_nanhai_putuo_compassion_compassion_wave",
]);
const PUTUO_PARADISE_RETURN = "soul_nanhai_putuo_paradise-return";
/** WEGO setting: Qingming only says the first-round healing of Lianhua Dushi increases, without an amount; 20% is used. */
const PUTUO_LOTUS_FIRST_ROUND_HEALING_BPS = 2_000;
/** Linguan Sanjie applies the spirituality (lingXing) status; spirituality added by star talents is carried by lingXing, and both count as being in spirituality. */
export const isPutuoSpirit = (status: StatusInstance): boolean => status.statusId === "lingXing"
  || (status.statusId === "defenseUp" && status.sourceSkillId?.startsWith("sect_nanhai_putuo_") === true
    && status.sourceSkillId.endsWith("_rain_field"));
/** The radiance (lingyao) status applied by Lingyao Jiuzhou. */
export const isPutuoRadiance = (status: StatusInstance): boolean => status.statusId === "setDamageBoost"
  && status.sourceSkillId?.startsWith("sect_nanhai_putuo_") === true && status.sourceSkillId.endsWith("_flowing_step");
export const isPutuoLotus = (status: StatusInstance): status is Extract<StatusInstance, { statusId: "regeneration" }> => (
  status.statusId === "regeneration" && status.sourceSkillId !== undefined && PUTUO_LOTUS.has(status.sourceSkillId)
);
const WULIANG_INJURY_HEAL_FORMULAS = new Set([
  "soul_wuliang_marrow-cleansing",
  "soul_wuliang_all-things-revive",
]);
export const WULIANG_LUOHAN_ABILITY_ID = "sect_wuliang_benediction_circle_of_care";
export const WULIANG_GALAN_ABILITY_ID = "sect_wuliang_benediction_golden_chant";
export const isWuliangLuohanAbility = (abilityId: string | undefined): boolean => abilityId === WULIANG_LUOHAN_ABILITY_ID
  || abilityId === "sect_wuliang_recovery_circle_of_care";
/** Luohan Jinshen: Chanxin and Xuanhu use different skill ids for the same status. */
export const isWuliangLuohan = (status: StatusInstance): boolean => (
  isWuliangLuohanAbility(status.sourceSkillId)
);
/** Qielan Zhanqi: Chanxin and Xuanhu use different skill ids for the same status. */
export const isWuliangGalan = (status: StatusInstance): boolean => status.statusId === "attackUp"
  && (status.sourceSkillId === WULIANG_GALAN_ABILITY_ID || status.sourceSkillId === "sect_wuliang_recovery_mercy_mark");
export const isWuliangMingwang = (status: StatusInstance): boolean => (
  status.sourceSkillId === "sect_wuliang_benediction_quiet_step"
);
const WULIANG_BENEDICTION_FORMULAS = new Set([
  "soul_wuliang_all-things-revive",
  "soul_wuliang_maha-infinite",
]);
/** Skill key shared by the three Difu paths, while abilityId still keeps a stable namespace per path. */
const DIFY_DARK_AURA = new Set([
  "sect_youming_difu_dominion_dark_aura",
  "sect_youming_difu_spirit_link_dark_aura",
  "sect_youming_difu_nether_king_dark_aura",
]);
const DIFY_DEATH_TETHER = new Set([
  "sect_youming_difu_dominion_death_tether",
  "sect_youming_difu_spirit_link_death_tether",
  "sect_youming_difu_nether_king_death_tether",
]);
const DIFY_DEATH_CONTRACT = new Set([
  "sect_youming_difu_dominion_death_contract",
  "sect_youming_difu_spirit_link_death_contract",
  "sect_youming_difu_nether_king_death_contract",
]);
const DIFY_NETHER_STRIKE = new Set([
  "sect_youming_difu_dominion_nether_strike",
  "sect_youming_difu_nether_king_nether_strike",
]);

export function isYoumingDarkAuraAbilityId(abilityId: string | undefined): boolean {
  return abilityId !== undefined && DIFY_DARK_AURA.has(abilityId);
}

export function isYoumingDeathTetherAbilityId(abilityId: string | undefined): boolean {
  return abilityId !== undefined && DIFY_DEATH_TETHER.has(abilityId);
}

export function isYoumingDeathContractAbilityId(abilityId: string | undefined): boolean {
  return abilityId !== undefined && DIFY_DEATH_CONTRACT.has(abilityId);
}

export function isYoumingNetherStrikeAbilityId(abilityId: string | undefined): boolean {
  return abilityId !== undefined && DIFY_NETHER_STRIKE.has(abilityId);
}

function hasAbility(abilityId: string, values: ReadonlySet<string>): boolean {
  return values.has(abilityId);
}

function chance(
  chances: StarTalentSupportChance[],
  input: StarTalentSupportInput,
  rule: StarTalentSupportRule,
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

function emptyStats(): StarTalentSupportStats {
  return {
    healingPowerBonusBps: 0,
    healingInjuryBonusBps: 0,
    healingReceivedBonusBps: 0,
    healingCriticalChanceBonusBps: 0,
    healingWeaponAttackBps: 0,
    healingFlatBonus: 0,
    healingBaseFlat: 0,
    healingCriticalPowerBonusBps: 0,
    healingIgnoresReduction: false,
    magicCriticalChanceBonusBps: 0,
    magicDamageReductionBps: 0,
    physicalDamageReductionBps: 0,
    incomingPhysicalDamageReductionBps: 0,
    magicAbsorbChanceBonusBps: 0,
    magicAbsorbChancePenaltyBps: 0,
    damageBonusBps: 0,
    physicalAttackFlat: 0,
    physicalHitRateBonusBps: 0,
    statusApplicationChanceBonusBps: 0,
    nightDefensePenaltyIgnored: false,
  };
}

function emptyAbilityChanges(): StarTalentSupportAbilityChanges {
  return {
    rageCostDelta: 0,
    additionalTargetCount: 0,
    extraTargetChanceBps: 0,
  };
}

function pushHook(
  hooks: StarTalentSupportHook[],
  rule: StarTalentSupportRule,
  kind: StarTalentSupportHookKind,
  event: string,
  values: Omit<StarTalentSupportHook, "nativeTalentId" | "nativeSkillId" | "kind" | "event"> = {},
): void {
  hooks.push({ nativeTalentId: rule.nativeTalentId, nativeSkillId: rule.nativeSkillId, kind, event, ...values });
}

/**
 * Computes value changes and explicit event hooks of Wuliang, Putuo and Difu star talents.
 * Without explicitly supplied context it stays at 0 / no hooks and never treats a chance or status as certain.
 */
export function evaluateStarTalentSupport(input: StarTalentSupportInput): StarTalentSupportEvaluation {
  const talentIds = input.talentIds ?? input.actor.starTalentIds ?? [];
  const pageId = input.pageId ?? input.actor.starTalentPageId;
  const matchedRules = starTalentSupportRulesFor(talentIds, pageId);
  const stats = emptyStats();
  const ability = emptyAbilityChanges();
  const hooks: StarTalentSupportHook[] = [];
  const chances: StarTalentSupportChance[] = [];
  const isHealing = input.isHealingAction ?? (WULIANG_HEAL_SKILLS.has(input.abilityId) || PUTUO_TARGETED_HEALS.has(input.abilityId));
  const actorLevel = input.actor.level ?? 0;

  for (const rule of matchedRules) {
    switch (starEffectSkillId(rule.nativeSkillId)) {
      // Wuliang: Xuanhu and Chanxin
      case 7201:
        if (isHealing) stats.healingCriticalChanceBonusBps += 300;
        break;
      case 8600:
        if (input.isMonsterBattle === true && WULIANG_PVE_CRITICAL_SPELLS.has(input.abilityId)) {
          stats.magicCriticalChanceBonusBps += 2_000;
        }
        break;
      case 8601:
      case 8649:
      case 8662:
        if (input.isSelectedTarget && WULIANG_GROUP_HEALS.has(input.abilityId)) {
          stats.healingPowerBonusBps += rule.nativeSkillId === 8601 ? 5_000 : 3_000;
        }
        break;
      case 11113:
        if (isHealing) stats.healingWeaponAttackBps += 1_700;
        break;
      case 8603:
        if (WULIANG_GROUP_HEALS.has(input.abilityId)) {
          stats.healingRollMinBps = Math.max(stats.healingRollMinBps ?? 0, 10_000);
          stats.healingRollMaxBps = Math.max(stats.healingRollMaxBps ?? 0, 13_000);
        }
        break;
      case 11115:
        if (WULIANG_TARGETED_HEALS.has(input.abilityId)) stats.healingPowerBonusBps += 2_000;
        break;
      case 8605:
        if (input.abilityId.endsWith("clear_mind")) stats.healingCriticalChanceBonusBps += 3_000;
        break;
      case 8606:
        if (WULIANG_TARGETED_HEALS.has(input.abilityId) && (input.targetCurrentHpBps ?? 10_000) < 3_000) {
          stats.healingCriticalChanceBonusBps += 500;
        }
        break;
      case 8607:
        if (WULIANG_REVIVES.has(input.abilityId) && (input.friendlyOutputSectCount ?? 0) >= 3) {
          const success = chance(chances, input, rule, `star-talent.${rule.nativeTalentId}.revive-heal`, 3_000);
          if (success === true) pushHook(hooks, rule, "healing-follow-up", "wuliang-revive-heal-now", { targetScope: "selected" });
        }
        break;
      case 8608:
        // Normal targets +10%, critical targets +30% in total.
        if (isHealing && input.abilityCategory === "soulFormula") {
          stats.healingPowerBonusBps += 1_000;
          stats.healingCriticalPowerBonusBps += 2_000;
        }
        break;
      case 8669:
        if (isHealing && input.abilityCategory === "soulFormula") stats.healingPowerBonusBps += 700;
        break;
      case 11120:
        if (input.abilityId === "sect_wuliang_recovery_spring_dew") stats.healingPowerBonusBps += 10_000;
        break;
      case 11114:
        if (isHealing) stats.healingBaseFlat += Math.floor((input.actor.rage ?? 0) / 10) * 15;
        break;
      case 11118:
        // Star power's 3% healing critical rate gains another 2% when using Zhixue on a low-HP target.
        if (input.abilityId.endsWith("clear_mind") && (input.targetCurrentHpBps ?? 10_000) < 2_000) {
          stats.healingCriticalChanceBonusBps += 200;
        }
        break;
      case 8621:
        if (isHealing && input.actor.statuses.some(status => isWuliangLuohan(status) || isWuliangMingwang(status))) {
          stats.healingPowerBonusBps += 2_000;
        }
        break;
      case 8609:
        if (WULIANG_INJURY_HEAL_FORMULAS.has(input.abilityId)) {
          stats.healingInjuryBonusBps = (stats.healingInjuryBonusBps ?? 0) + 3_000;
        }
        break;
      case 8610:
        if (input.abilityId === "soul_wuliang_all-things-revive" || input.abilityId === "soul_wuliang_pharmacist-chant") {
          const success = chance(chances, input, rule, `star-talent.${rule.nativeTalentId}.luohan`, 3_000);
          pushHook(hooks, rule, "apply-status", "wuliang-heal-luohan", {
            statusId: "luohanJinshen", remainingRounds: 2, chanceBps: 3_000, targetScope: "selected",
          });
          if (success === true) pushHook(hooks, rule, "apply-status", "wuliang-heal-luohan-now", {
            statusId: "luohanJinshen", remainingRounds: 2, targetScope: "selected",
          });
        }
        break;
      case 8611:
        if (input.abilityId.endsWith("shared_breath") && input.wuliangSharedBreathLuohanOnCooldown !== true) {
          pushHook(hooks, rule, "apply-status", "wuliang-shared-breath-selected-luohan", {
            statusId: "luohanJinshen", remainingRounds: 2, chanceBps: 10_000, targetScope: "selected",
          });
          pushHook(hooks, rule, "apply-status", "wuliang-shared-breath-other-luohan", {
            statusId: "luohanJinshen", remainingRounds: 2, chanceBps: 3_000, targetScope: "other",
          });
          if (input.isSelectedTarget === true) {
            pushHook(hooks, rule, "apply-status", "wuliang-shared-breath-selected-luohan-now", {
              statusId: "luohanJinshen", remainingRounds: 2, targetScope: "selected",
            });
          } else {
            const success = chance(chances, input, rule, `star-talent.${rule.nativeTalentId}.shared-breath-other-luohan`, 3_000);
            if (success === true) pushHook(hooks, rule, "apply-status", "wuliang-shared-breath-other-luohan-now", {
              statusId: "luohanJinshen", remainingRounds: 2, targetScope: "other",
            });
          }
        }
        break;
      case 8612:
        if (input.abilityId.endsWith("circle_of_care")) {
          ability.additionalTargetCount += 1;
          ability.targetPriorityKind = "lower-physical-defense";
        }
        break;
      case 8615:
        if ((WULIANG_GROUP_HEALS.has(input.abilityId) || input.abilityId === "soul_wuliang_all-things-revive")
          && input.target?.statuses.some(isWuliangLuohan)) {
          stats.healingCriticalChanceBonusBps += 500;
        }
        break;
      case 8616:
        if (WULIANG_GROUP_HEALS.has(input.abilityId)) ability.additionalTargetCount += 1;
        break;
      // 8617, 8618, 8619 and 11117 change the status itself and are read by round/status.ts when applying it.
      case 8604:
        if (input.abilityId.endsWith("spring_dew") || input.abilityId.endsWith("clear_mind")) stats.healingPowerBonusBps += 2_000;
        break;
      case 8620:
        if (WULIANG_GROUP_HEALS.has(input.abilityId) && (input.targetCurrentHpBps ?? 10_000) < 5_000) stats.healingPowerBonusBps += 2_000;
        break;
      case 11119:
        if (WULIANG_GROUP_HEALS.has(input.abilityId) && (input.targetCurrentHpBps ?? 10_000) < 3_000) stats.healingPowerBonusBps += 1_500;
        break;
      case 8626:
        if (WULIANG_GROUP_HEALS.has(input.abilityId) && (input.friendlyOutputSectCount ?? 0) >= 3) {
          const success = chance(chances, input, rule, `star-talent.${rule.nativeTalentId}.extend-galan`, 5_000);
          pushHook(hooks, rule, "extend-status", "wuliang-heal-extend-galan", { statusId: "galanZhanqi", remainingRounds: 1, chanceBps: 5_000, targetScope: "selected" });
          if (success === true) pushHook(hooks, rule, "extend-status", "wuliang-heal-extend-galan-now", { statusId: "galanZhanqi", remainingRounds: 1, targetScope: "selected" });
        }
        break;
      case 8628:
        if (input.abilityId.endsWith("life_guard")) pushHook(hooks, rule, "damage-guard", "wuliang-bodhi-protection-physical-count-plus-two", { statusId: "luohanJinshen", amountFlat: 2 });
        break;
      case 8622:
        if (WULIANG_BENEDICTION_FORMULAS.has(input.abilityId) && input.target !== undefined) {
          // Summons all use the physical attack panel in the current WEGO battle catalog; heroes keep their entry role.
          // This matches the native "physical sect or physical pet" branch, without guessing skills from text.
          const physicalTarget = input.target.kind === "summon" || input.target.role === "physical";
          pushHook(hooks, rule, "extend-status", "wuliang-formula-benediction", {
            statusId: physicalTarget ? "galanZhanqi" : "luohanJinshen",
            remainingRounds: 2,
            targetScope: "selected",
          });
        }
        break;
      // Sanshi Jiachi's 8623, 8699 and 11109 are read directly by the skill and trigger site; see native-moves.ts and resolve-round.ts.

      // Nanhai Putuo: Chunyu and Cien
      case 9000:
        if (input.isMonsterBattle === true && PUTUO_ELEMENTAL_SPELLS.has(input.abilityId)) stats.magicCriticalChanceBonusBps += 2_000;
        if (input.isMonsterBattle === true && input.isFirstUse === true && hasAbility(input.abilityId, PUTUO_LOTUS)) {
          stats.healingPowerBonusBps += PUTUO_LOTUS_FIRST_ROUND_HEALING_BPS;
        }
        break;
      case 9028:
        if (hasAbility(input.abilityId, PUTUO_LOTUS) && input.isFirstUse === true) stats.healingWeaponAttackBps += 1_200;
        break;
      case 9003:
        if (hasAbility(input.abilityId, PUTUO_LOTUS) && input.targetIsPet === true) ability.additionalTargetCount += 1;
        break;
      case 9030:
        if (input.targetWasDefeated === true && input.targetHasLotus === true) {
          const success = chance(chances, input, rule, `star-talent.${rule.nativeTalentId}.lotus-transfer`, 3_000);
          pushHook(hooks, rule, "revive-follow-up", "putuo-lotus-transfer", { statusId: "lotus", remainingRounds: 3, chanceBps: 3_000, targetScope: "lowest" });
          if (success === true) pushHook(hooks, rule, "apply-status", "putuo-lotus-transfer-now", { statusId: "lotus", remainingRounds: 3, targetScope: "lowest" });
        }
        break;
      case 9005:
        if (input.statusIdToApply === "greatCompassion") pushHook(hooks, rule, "extend-status", "putuo-great-compassion-plus-three", { statusId: "greatCompassion", remainingRounds: 3 });
        break;
      case 9006:
        if (hasAbility(input.abilityId, PUTUO_LOTUS) || hasAbility(input.abilityId, PUTUO_LOTUS_CASHOUT)
          || input.abilityId === PUTUO_PARADISE_RETURN) stats.healingIgnoresReduction = true;
        break;
      case 9007:
      case 9009:
        if (rule.nativeSkillId === 9007
          ? PUTUO_SOUL_REVIVE.has(input.abilityId)
          : PUTUO_REVIVES.has(input.abilityId)) {
          const chanceBps = rule.nativeSkillId === 9007 ? 3_000 : 5_000;
          const statusId = rule.nativeSkillId === 9007 ? "liuli" : "lotus";
          const success = chance(chances, input, rule, `star-talent.${rule.nativeTalentId}.revive-${statusId}`, chanceBps);
          pushHook(hooks, rule, "revive-follow-up", `putuo-revive-${statusId}`, { statusId, remainingRounds: rule.nativeSkillId === 9007 ? 1 : 3, chanceBps });
          if (success === true) pushHook(hooks, rule, "apply-status", `putuo-revive-${statusId}-now`, { statusId, remainingRounds: rule.nativeSkillId === 9007 ? 1 : 3 });
        }
        break;
      case 9008:
        if (PUTUO_REVIVES.has(input.abilityId)) {
          const success = chance(chances, input, rule, `star-talent.${rule.nativeTalentId}.revive-great-compassion`, 5_000);
          pushHook(hooks, rule, "revive-follow-up", "putuo-revive-greatCompassion", {
            statusId: "greatCompassion",
            remainingRounds: 3,
            chanceBps: 5_000,
          });
          if (success === true) {
            pushHook(hooks, rule, "apply-status", "putuo-revive-greatCompassion-now", {
              statusId: "greatCompassion",
              remainingRounds: 3,
            });
          }
        }
        break;
      case 11517:
        if (input.isReviveAction === true
          && input.targetWasDefeated === true
          && input.targetIsPet !== true
          && PUTUO_SOUL_REVIVE.has(input.abilityId)
          && input.putuoSoulReviveBonusAlreadyUsed !== true) {
          pushHook(hooks, rule, "revive-follow-up", "putuo-revive-healing-plus-two-hundred", {
            amountBps: 20_000,
            targetScope: "selected",
          });
        }
        break;
      case 11511:
        if (hasAbility(input.abilityId, PUTUO_LOTUS) && input.targetHasGreatCompassion === true) {
          const success = chance(chances, input, rule, `star-talent.${rule.nativeTalentId}.lotus-double`, 3_000);
          pushHook(hooks, rule, "healing-follow-up", "putuo-lotus-double-heal", { chanceBps: 3_000 });
          if (success === true) pushHook(hooks, rule, "healing-follow-up", "putuo-lotus-double-heal-now", { amountBps: 10_000 });
        }
        break;
      case 9012:
        if (hasAbility(input.abilityId, PUTUO_LOTUS_CASHOUT) && (input.targetCurrentHpBps ?? 10_000) < 5_000) stats.healingPowerBonusBps += 1_500;
        break;
      case 9001:
        if (hasAbility(input.abilityId, PUTUO_LOTUS) && input.isFirstUse === true && (input.roundsSinceLotus ?? 0) >= 2) stats.healingFlatBonus += actorLevel;
        break;
      // 9031 and 11503 change the radiance status itself and are read by round/status.ts when applying it.
      case 9004:
        if (input.targetEnteredMidBattle === true) {
          const success = chance(chances, input, rule, `star-talent.${rule.nativeTalentId}.mid-battle-spirit`, 3_000);
          pushHook(hooks, rule, "apply-status", "putuo-mid-battle-spirit", { statusId: "lingXing", remainingRounds: 3, chanceBps: 3_000 });
          if (success === true) pushHook(hooks, rule, "apply-status", "putuo-mid-battle-spirit-now", { statusId: "lingXing", remainingRounds: 3 });
        }
        break;
      case 11513:
        if (input.abilityId.endsWith("lotus_guard")) {
          ability.rageCostDelta -= 10;
          if ((input.consecutiveUseCount ?? 0) > 0) ability.rageCostMultiplierBps = 20_000;
        }
        break;
      case 11516:
        if (input.abilityId.endsWith("lotus_guard")) ability.rageCostDelta -= 5;
        break;
      case 9027:
        if (input.abilityId === "rage_spell_ward" || input.abilityId === "rage_world_ward") ability.rageCostDelta -= 10;
        break;
      case 9026:
        stats.magicAbsorbChanceBonusBps += 300;
        if (input.targetHasSpirit === true) stats.magicAbsorbChanceBonusBps += 300;
        break;
      case 9061:
        if (input.targetHasSpiritGlowFromActor === true) stats.magicAbsorbChancePenaltyBps += 1_000;
        break;
      case 9032:
        if (PUTUO_REVIVES.has(input.abilityId)
          && input.isReviveAction === true
          && input.targetHasSpirit !== true) {
          pushHook(hooks, rule, "revive-follow-up", "putuo-revive-spirit", { statusId: "lingXing", remainingRounds: 3 });
        }
        break;
      case 9020:
        if (input.abilityId.endsWith("rain_field")) {
          ability.additionalTargetCount += 1;
          ability.targetPriorityKind = "lower-magic-attack";
        }
        break;
      case 9011:
        if (hasAbility(input.abilityId, PUTUO_LOTUS)) {
          ability.extraTargetChanceBps += 1_500 + ((input.friendlyOutputSectCount ?? 0) >= 3 ? 1_500 : 0);
        }
        break;
      case 11500:
        if (hasAbility(input.abilityId, PUTUO_LOTUS_CASHOUT)) {
          pushHook(hooks, rule, "damage-follow-up", "putuo-cashout-first-two-damage-to-heal");
        }
        break;
      case 9021:
        if (hasAbility(input.abilityId, PUTUO_LOTUS_CASHOUT)) {
          pushHook(hooks, rule, "damage-guard", "putuo-cashout-magic-damage-minus-thirty", { amountBps: 3_000, remainingRounds: 1 });
        }
        break;

      // Youming Difu: Zhuzai and Tongling. Wuming valley Fenghu / Duocui damage nodes are handled by the physical module.
      case 8101:
        // Mingwang Biyou III: star power effects double while cursed.
        {
          const factor = matchedRules.some(entry => entry.nativeSkillId === 12036)
            && input.actor.statuses.some(status => status.statusId === "deathTether") ? 2 : 1;
          stats.magicDamageReductionBps += 1_000 * factor;
          if (input.isNight === true) stats.physicalDamageReductionBps += 1_500 * factor;
        }
        break;
      case 9517:
        if (input.isMonsterBattle === true && input.abilityId.endsWith("shura_hunt")) {
          stats.magicCriticalChanceBonusBps += 2_000;
        }
        // Dark Aura already applies the PvP reduction through tauntGuard.
        break;
      case 9500:
        if (input.isMonsterBattle === true && input.abilityId.endsWith("shura_hunt")) stats.magicCriticalChanceBonusBps += 2_000;
        break;
      case 12076:
        if ((input.targetCurrentHpBps ?? 10_000) < 3_000 && input.actor.starTalentBattle?.difuMagicGuardRound !== input.roundNumber) stats.magicDamageReductionBps += 1_500;
        break;
      case 9502:
        if ((input.targetCurrentHpBps ?? 10_000) < 3_000) stats.healingReceivedBonusBps += 1_500;
        break;
      case 12077:
        if ((input.targetCurrentHpBps ?? 10_000) < 3_000 && input.actor.starTalentBattle?.difuPhysicalGuardRound !== input.roundNumber) stats.physicalDamageReductionBps += 1_500;
        break;
      case 9504:
        if (hasAbility(input.abilityId, DIFY_DARK_AURA)) pushHook(hooks, rule, "target-selection", "difu-dark-aura-extra-nonhero", { targetCount: 1 });
        break;
      case 12078:
        if (input.targetHasTaunt === true) stats.incomingPhysicalDamageReductionBps += 2_000;
        break;
      case 9596:
        if (input.targetHasTaunt === true && input.isSingleTargetAction === true) stats.incomingPhysicalDamageReductionBps += 1_500;
        break;
      case 9516:
        if (hasAbility(input.abilityId, DIFY_DARK_AURA) && input.isSelectedTarget === true) stats.statusApplicationChanceBonusBps += 1_000;
        break;
      case 9506:
        if (hasAbility(input.abilityId, DIFY_DARK_AURA)) {
          stats.statusApplicationChanceBonusBps += input.isSelectedTarget === true ? 1_500 : -500;
        }
        break;
      case 9508:
        if (hasAbility(input.abilityId, DIFY_DARK_AURA) && input.isSelectedTarget === true && input.actorHasSenluo === true) stats.statusApplicationChanceBonusBps += 1_000;
        break;
      case 9569:
        if (input.isNight === true) stats.nightDefensePenaltyIgnored = true;
        break;
      case 12081:
        if (input.abilityId === "rage_slow" || input.abilityId === "rage_group_slow") {
          ability.rageCostDelta -= 5;
        }
        break;
      case 9525:
        if (input.actorIsGhostPet === true && input.targetHasLifeSiphon === true && input.isActionDamage === true) {
          stats.damageBonusBps += 1_500;
        }
        break;
      case 12079:
        if (input.roundNumber !== undefined && (input.guStatusCount ?? 0) > 0) {
          ability.endRoundHealingFlat = Math.min(actorLevel * 10, actorLevel * 2 * (input.guStatusCount ?? 0));
        }
        break;
      case 9532:
        // Dark aura hits exactly 2 targets, with hit chance -10 percentage points.
        if (hasAbility(input.abilityId, DIFY_DARK_AURA)) {
          ability.fixedTargetCount = 2;
          stats.statusApplicationChanceBonusBps -= 1_000;
        }
        break;
      case 9538:
        if (input.twoUnderworldCompanions === true && input.target?.kind !== "hero") stats.damageBonusBps += 2_000;
        break;
      default:
        break;
    }
  }

  return {
    rules: matchedRules,
    stats,
    ability,
    hooks,
    chances,
    unhandled: unhandledStarTalentSupportEffectsFor(talentIds, pageId),
  };
}
