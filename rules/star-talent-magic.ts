import { indexStarRules, nativeStarTalentDefinition, starTalentEffectId, targetIsNonPlayer } from "./star-talents";
import type { AbilityDefinition, StatusInstance, UnitState } from "./types";

/** Star talent nodes come from static reference client data; at runtime they bind only by native id and never parse the text. */

/**
 * WEGO setting for the Mowang mountain status. The reference client data only confirms "increases / also increases" and gives no amounts for the four stats;
 * WEGO uses 10% for all four for now and keeps the four fields in the status structure, so unconfirmed values are not passed off as native.
 */
export const MOWANG_WILL_PROJECT_STATUS = {
  damageBonusBps: 1_000,
  criticalChanceBonusBps: 1_000,
  incomingDamageBonusBps: 1_000,
  sealVulnerabilityBps: 1_000,
} as const;
export const MOWANG_WILL_ROUNDS = 3;

export type StarTalentMagicPath =
  | "donghai-longgong-tidal-wave"
  | "donghai-longgong-deep-current"
  | "lingxiao-tiangong-wind-lightning"
  | "mowang-shan-eruption"
  | "mowang-shan-red-flame";

export type StarTalentMagicTier = "0-99" | "100-119" | "120-149" | "150+";
export type StarTalentMagicHandling = "direct" | "mixed" | "side-effect" | "star-burst";

/**
 * Static binding from native node to rule. name is only reference metadata; battle branches never read or match it.
 */
export interface StarTalentMagicRule {
  nativeTalentId: number;
  nativeSkillId: number;
  pageId: number;
  tier: StarTalentMagicTier;
  path: StarTalentMagicPath;
  name: string;
  handling: StarTalentMagicHandling;
  unhandledEvent?: string;
}

export interface StarTalentMagicUnresolvedEffect {
  nativeTalentId: number;
  nativeSkillId: number;
  pageId: number;
  tier: StarTalentMagicTier;
  path: StarTalentMagicPath;
  name: string;
  sourceDescription: string;
  reason: string;
}

export type StarTalentMagicRoll = (checkId: string, chanceBps: number) => boolean;

/**
 * Event hooks are explicit wiring points for the resolver. They describe the native event and parameters,
 * and do not mean this module has already created a status, added an attack or resolved poison damage.
 */
export type StarTalentMagicHookKind =
  | "apply-status"
  | "extend-status"
  | "spell-combo"
  | "extra-target"
  | "instant-mp-loss"
  | "instant-poison-tick"
  | "rage-gain"
  | "persistent-stack"
  | "target-selection"
  | "force-critical"
  | "star-burst";

export interface StarTalentMagicHook {
  nativeTalentId: number;
  kind: StarTalentMagicHookKind;
  event: string;
  statusId?: string;
  remainingRounds?: number;
  chanceBps?: number;
  amount?: number;
  maxAmount?: number;
  amountBps?: number;
  maxAmountBps?: number;
  stacks?: number;
  damagePerLevel?: number;
  maxStacks?: number;
  /** Shared WEGO setting for Mowang mountain statuses; the native text only gives the direction, amounts are in MOWANG_WILL_PROJECT_STATUS. */
  damageBonusBps?: number;
  criticalChanceBonusBps?: number;
  incomingDamageBonusBps?: number;
  sealVulnerabilityBps?: number;
  intervalRounds?: number;
  noRoundConsume?: boolean;
  targetCount?: number;
  targetPriorityKind?: "low-mp" | "non-player" | "lowest-hp";
}

export interface StarTalentMagicInput {
  actor: UnitState;
  /** When passed explicitly, takes priority over the actor snapshot; used by pure function tests and resolver wiring. */
  talentIds?: readonly number[];
  pageId?: number;
  abilityId: string;
  /** Pass the actual skill definition; when omitted, only the skill ids listed in this file are used. */
  ability?: Pick<AbilityDefinition, "tags" | "maximumTargets" | "targetSide" | "targetSelection">;
  target?: UnitState;
  allies?: readonly UnitState[];
  /** The monster battle flag must be passed explicitly by the caller, never guessed from unit tags. */
  isMonsterBattle?: boolean;
  /** Skill level in the native description; defaults to hero level + 10. */
  skillLevel?: number;
  /** Target current MP and HP in basis points; when not passed, threshold conditions are not assumed to hold. */
  targetCurrentMpBps?: number;
  targetCurrentHpBps?: number;
  /** Round / action events supplied by the resolver. */
  atBattleStart?: boolean;
  atRoundEnd?: boolean;
  actorDownedAtRoundEnd?: boolean;
  targetWasDefeated?: boolean;
  targetWasRevivedThisRound?: boolean;
  targetDodged?: boolean;
  targetHasBeneficialStatus?: boolean;
  targetIsHidden?: boolean;
  /** Passed by the resolver from this battle's star talent state; when not passed, Dragon Heart counts as inactive. */
  actorHasDragonHeart?: boolean;
  /** Passed by the resolver from this battle's round field for Hualong Dianjing; no unregistered StatusInstance is faked. */
  actorHasPaintDragonEye?: boolean;
  isCritical?: boolean;
  starTalentTriggered?: boolean;
  /** Result of Shuanglong Xizhu Zidian I's own 10% star trigger; separate from the base star power trigger. */
  starTalent9169Triggered?: boolean;
  /** Whether the Shuanglong Xizhu Chengguang I combo was already triggered by this action; Biyou I must not be triggered by it. */
  starTalent9163ComboTriggered?: boolean;
  /** Temporary magic attack already on the Dragon Abyss (longyuan) star talent stacks; a new trigger adds to it through a hook. */
  dragonAbyssTalentAttackBonusFlat?: number;
  dragonAbyssStackCountThisRound?: number;
  /** Qianlong Zidian II: star power triggers in earlier actions this battle (9170). */
  donghaiStarPowerTriggerCount?: number;
  /** Permanent spell damage stacks after Shuanglong Xizhu (11608). */
  donghaiTidalPierceDamageStacks?: number;
  /** Qianlong Biyou III: remaining casts in the Thunder God Hammer star window triggered by a soul formula. */
  donghaiThunderHammerStarTriggerUsesRemaining?: number;
  friendlyDonghaiPathMemberCount?: number;
  /** Total East Sea Dragon Palace disciples on our side, any path. */
  friendlyDonghaiMemberCount?: number;
  friendlyMowangPathMemberCount?: number;
  friendlyOutputSectCount?: number;
  /** Permanent stacks from non-critical Nuyan group spells (9461/9474). */
  mowangGroupNonCriticalStacks?: number;
  /** Permanent spell damage stacks after magic poison knocks down a target (11900). */
  mowangPoisonKillDamageStacks?: number;
  /** The caller supplies this battle's magic-poisoned unit count explicitly, so this module does not guess battlefield state. */
  enemyMagicPoisonUnitCount?: number;
  /** The caller has confirmed this action applied magic poison to the target. */
  actorAppliedMagicPoison?: boolean;
  /** Chihuo Orange I already granted rage for applying magic poison this round (9495/11908). */
  poisonAppliedRageGainedThisRound?: boolean;
  /** Chengguang III restores rage at most once per round; only post-action resolution passes it, and the damage entry does not roll. */
  poisonedHitRageGainedThisRound?: boolean;
  /** Whether the target has magic poison; defaults to reading poisonKind of the poison status. */
  targetHasMagicPoison?: boolean;
  /** Whether the target is the selected primary target of this group spell / skill. */
  isPrimaryTarget?: boolean;
  /** Whether the target currently has flameSoul applied by this unit, and its current stack count. */
  targetHasFlameSoul?: boolean;
  flameSoulStacks?: number;
  /** Fenglei Chengguang II: Tianhuo uses so far this battle; when omitted, the first-three condition is not guessed. */
  windLightningTianhuoUsesThisBattle?: number;
  /** Fenglei Zidian II: Tianhuo damage stack count, passed by the resolver from this battle's field. */
  windLightningTianhuoDamageStacks?: number;
  /** Fenglei Biyou I: number of Tiangong disciples of the Fenglei path on our side. */
  friendlyWindLightningPathMemberCount?: number;
  /** Whether a one-off event of the same kind has already triggered this round. */
  eventAlreadyTriggeredThisRound?: boolean;
  /** Fenglei Biyou I: the Jifeng Lei double roll is allowed only when the resolver has confirmed the Fenglei state is held. */
  actorHasWindLightningState?: boolean;
  /** Battle round number for Qianlong Zidian III. */
  roundNumber?: number;
  /** Every chance needs an explicit roll from the caller; when omitted, chance events are not assumed to succeed. */
  roll?: StarTalentMagicRoll;
}

export interface StarTalentMagicStats {
  magicAttackFlat: number;
  magicHitRateBonusBps: number;
  physicalDodgeRateBonusBps: number;
  skillDodgeRateBonusBps: number;
  physicalCriticalChanceBonusBps: number;
  magicCriticalChanceBonusBps: number;
  sealResistanceBonusBps: number;
  sealHitPenaltyBps: number;
}

export interface StarTalentMagicAbilityChanges {
  mpCostDelta: number;
  rageCostDelta: number;
  energyCostDelta: number;
  additionalTargetCount: number;
  additionalTargetChanceBps: number;
  /** Targets added on top of the usual +1 when star power triggers. */
  starForceAdditionalTargetCount: number;
  targetPriorityChanceBps: number;
  targetPriorityTriggered?: boolean;
  targetPriorityKind?: "low-mp" | "non-player" | "lowest-hp";
  canTargetHidden: boolean;
}

export interface StarTalentMagicDamageChanges {
  /** Temporary attack or level-multiplied damage, in the resolver's panel value units. */
  attackPowerBonusFlat: number;
  damageFlat: number;
  damageBonusBps: number;
  fixedDamageBonusBps: number;
  criticalChanceBonusBps: number;
  defenseIgnoreBonusBps: number;
  /** Ratio of "damage reduction" ignored; not the same as ignoring magic defense. */
  damageIgnoreReductionBps: number;
  /** Only for Fenglei nodes whose native text explicitly bypasses spell absorption / immunity; consumed by the damage entry. */
  bypassMagicMitigation: boolean;
  /** Fenglei Biyou I: percentage damage bonuses do not apply, except formation restraint. */
  onlyFormationRestraintBonus: boolean;
  spellComboChanceBps: number;
  spellComboTriggered?: boolean;
  extraTargetChanceBps: number;
  extraTargetTriggered?: boolean;
  maxHpDamageBps: number;
  maxHpDamageCapPerLevel?: number;
  damageFluctuationMinBps?: number;
  damageFluctuationMaxBps?: number;
  criticalDamageFluctuationMinBps?: number;
  criticalDamageFluctuationMaxBps?: number;
  forceCriticalAgainstImmune: boolean;
  /** Kuangsha Zhiyi: also ignores critical immunity from Huolei and Shuitu charms. */
  ignoreAllCriticalImmunity: boolean;
}

export interface StarTalentMagicChance {
  nativeTalentId: number;
  checkId: string;
  chanceBps: number;
  success?: boolean;
}

export interface StarTalentMagicEvaluation {
  rules: readonly StarTalentMagicRule[];
  stats: StarTalentMagicStats;
  ability: StarTalentMagicAbilityChanges;
  damage: StarTalentMagicDamageChanges;
  chances: readonly StarTalentMagicChance[];
  hooks: readonly StarTalentMagicHook[];
  /** Lists only native events this module does not consume directly; they still need resolver wiring. */
  unhandled: readonly StarTalentMagicUnresolvedEffect[];
}

type RuleTuple = [
  nativeTalentId: number,
  nativeSkillId: number,
  name: string,
  handling: StarTalentMagicHandling,
  unhandledEvent?: string,
];

function bindRules(
  pageId: number,
  tier: StarTalentMagicTier,
  path: StarTalentMagicPath,
  nodes: readonly RuleTuple[],
): StarTalentMagicRule[] {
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

/** All non-empty native nodes on the ten pages currently in WEGO scope (145 in total). */
const rules: StarTalentMagicRule[] = [
  ...bindRules(1067, "0-99", "donghai-longgong-tidal-wave", [
    [1758, 7701, "星穹之力", "direct"],
    [9172, 9100, "青冥", "direct"],
    [9173, 9101, "蓝玉一", "direct"],
    [9174, 11616, "蓝玉二", "side-effect"],
    [9175, 9103, "蓝玉三", "direct"],
    [9176, 11618, "橙光一", "mixed"],
    [9177, 9172, "橙光二", "mixed"],
    [9178, 11619, "橙光三", "mixed"],
    [9179, 9109, "碧幽一", "side-effect"],
    [9180, 9165, "碧幽二", "direct"],
    [9181, 9176, "碧幽三", "side-effect"],
    [7754, 7751, "星爆", "star-burst", "星爆状态与星爆值由 star-burst.ts 与 resolve-round.ts 接管"],
    [9903, 9903, "觉醒之力-灵力", "side-effect", "觉醒属性占位值 {value} 由角色成长/觉醒系统接入"],
  ]),
  ...bindRules(1065, "100-119", "donghai-longgong-tidal-wave", [
    [1757, 7701, "星穹之力", "direct"],
    [9159, 9100, "青冥", "direct"],
    [9160, 9101, "蓝玉一", "direct"],
    [9161, 11616, "蓝玉二", "side-effect"],
    [9162, 9103, "蓝玉三", "direct"],
    [9163, 9158, "橙光一", "mixed"],
    [9164, 11618, "橙光二", "mixed"],
    [9165, 11619, "橙光三", "mixed"],
    [9166, 9161, "碧幽一", "mixed"],
    [9167, 9109, "碧幽二", "side-effect"],
    [9168, 9112, "碧幽三", "direct"],
    [7753, 7751, "星爆", "star-burst", "星爆状态与星爆值由 star-burst.ts 与 resolve-round.ts 接管"],
    [9169, 9164, "紫电一", "mixed"],
    [9170, 9165, "紫电二", "direct"],
    [9171, 9166, "紫电三", "side-effect"],
    [9903, 9903, "觉醒之力-灵力", "side-effect", "觉醒属性占位值 {value} 由角色成长/觉醒系统接入"],
  ]),
  ...bindRules(1068, "0-99", "donghai-longgong-deep-current", [
    [1755, 7701, "星穹之力", "direct"],
    [11611, 9100, "青冥", "direct"],
    [11612, 11607, "蓝玉一", "direct"],
    [11613, 9118, "蓝玉二", "direct"],
    [11614, 9103, "蓝玉三", "direct"],
    [11615, 11610, "橙光一", "mixed"],
    [11616, 11611, "橙光二", "direct"],
    [11617, 11619, "橙光三", "mixed"],
    [11618, 11631, "碧幽一", "mixed"],
    [11619, 11629, "碧幽二", "side-effect"],
    [11620, 11602, "碧幽三", "mixed"],
    [7705, 7702, "星爆", "star-burst"],
    [9903, 9903, "觉醒之力-灵力", "side-effect", "觉醒属性占位值 {value} 由角色成长/觉醒系统接入"],
  ]),
  ...bindRules(1066, "100-119", "donghai-longgong-deep-current", [
    [1754, 7701, "星穹之力", "direct"],
    [9198, 9100, "青冥", "direct"],
    [9199, 9194, "蓝玉一", "direct"],
    [11600, 9118, "蓝玉二", "direct"],
    [11601, 9103, "蓝玉三", "direct"],
    [11602, 9197, "橙光一", "mixed"],
    [11603, 9198, "橙光二", "direct"],
    [11604, 11619, "橙光三", "mixed"],
    [11605, 11600, "碧幽一", "mixed"],
    [11606, 11601, "碧幽二", "side-effect"],
    [11607, 11602, "碧幽三", "mixed"],
    [7704, 7702, "星爆", "star-burst"],
    [11608, 11603, "紫电一", "mixed"],
    [11609, 11629, "紫电二", "side-effect"],
    [11610, 9112, "紫电三", "direct"],
    [9903, 9903, "觉醒之力-灵力", "side-effect", "觉醒属性占位值 {value} 由角色成长/觉醒系统接入"],
  ]),
  ...bindRules(1063, "120-149", "donghai-longgong-tidal-wave", [
    [9147, 9142, "橙光一", "mixed"],
    [9150, 9107, "碧幽一", "mixed"],
    [9152, 9108, "碧幽三", "mixed"],
    [9156, 9127, "赤霄一", "mixed"],
    [9157, 9114, "赤霄二", "direct"],
    [9158, 9128, "赤霄三", "direct"],
  ]),
  ...bindRules(1061, "150+", "donghai-longgong-tidal-wave", [
    [9104, 11617, "橙光一", "mixed"],
    [9107, 9107, "碧幽一", "mixed"],
    [9109, 9108, "碧幽三", "mixed"],
    [9127, 9127, "赤霄一", "mixed"],
    [9114, 9114, "赤霄二", "direct"],
    [9128, 9128, "赤霄三", "direct"],
    [9129, 9129, "褐晶", "mixed"],
  ]),
  ...bindRules(1064, "120-149", "donghai-longgong-deep-current", [
    [9192, 9187, "紫电一", "mixed"],
    [9195, 9190, "赤霄一", "side-effect"],
    [9196, 9124, "赤霄二", "mixed"],
    [9197, 9125, "赤霄三", "mixed"],
  ]),
  ...bindRules(1062, "150+", "donghai-longgong-deep-current", [
    [9135, 11628, "紫电一", "mixed"],
    [9142, 9133, "紫电三", "mixed"],
    [9123, 11630, "赤霄一", "side-effect"],
    [9124, 9124, "赤霄二", "mixed"],
    [9125, 9125, "赤霄三", "mixed"],
    [9126, 9126, "褐晶", "mixed"],
  ]),
  ...bindRules(1060, "0-99", "lingxiao-tiangong-wind-lightning", [
    [1556, 7501, "星穹之力", "direct"],
    [11458, 8932, "青冥", "direct"],
    [11459, 8933, "蓝玉一", "mixed"],
    [11460, 8934, "蓝玉二", "mixed"],
    [11461, 8935, "蓝玉三", "side-effect"],
    [11462, 8904, "橙光一", "mixed"],
    [11463, 8936, "橙光二", "mixed"],
    [11464, 8937, "橙光三", "direct"],
    [11465, 11465, "碧幽一", "mixed"],
    [11466, 8939, "碧幽二", "mixed"],
    [11467, 8943, "碧幽三", "mixed"],
    [7558, 7552, "星爆", "star-burst", "星爆状态与炎魄溅射由 star-burst.ts 与 resolve-round.ts 接管"],
    [9903, 9903, "觉醒之力-灵力", "side-effect", "觉醒属性占位值 {value} 由角色成长/觉醒系统接入"],
  ]),
  ...bindRules(1049, "100-119", "lingxiao-tiangong-wind-lightning", [
    [1555, 7501, "星穹之力", "direct"],
    [11445, 8932, "青冥", "direct"],
    [11446, 8933, "蓝玉一", "mixed"],
    [11447, 8934, "蓝玉二", "mixed"],
    [11448, 8935, "蓝玉三", "side-effect"],
    [11449, 8904, "橙光一", "mixed"],
    [11450, 8936, "橙光二", "mixed"],
    [11451, 8937, "橙光三", "direct"],
    [11452, 8938, "碧幽一", "mixed"],
    [11453, 7540, "碧幽二", "mixed"],
    [11454, 8940, "碧幽三", "mixed"],
    [7557, 7552, "星爆", "star-burst", "星爆状态与炎魄溅射由 star-burst.ts 与 resolve-round.ts 接管"],
    [11455, 11455, "紫电一", "mixed"],
    [11456, 8942, "紫电二", "mixed"],
    [11457, 8943, "紫电三", "mixed"],
    [9903, 9903, "觉醒之力-灵力", "side-effect", "觉醒属性占位值 {value} 由角色成长/觉醒系统接入"],
  ]),
  ...bindRules(1046, "120-149", "lingxiao-tiangong-wind-lightning", [
    [11439, 8941, "紫电一", "direct"],
    [11442, 11442, "赤霄一", "side-effect"],
    [11443, 8944, "赤霄二", "direct"],
    [11444, 11444, "赤霄三", "side-effect"],
  ]),
  ...bindRules(1043, "150+", "lingxiao-tiangong-wind-lightning", [
    [8941, 8941, "紫电一", "direct"],
    [8947, 8947, "赤霄一", "side-effect"],
    [8944, 8944, "赤霄二", "direct"],
    [8945, 8945, "赤霄三", "side-effect"],
    [8946, 11482, "褐晶", "side-effect"],
  ]),
  ...bindRules(1097, "0-99", "mowang-shan-eruption", [
    [2021, 8001, "星穹之力", "direct"],
    [9465, 9417, "青冥", "direct"],
    [9466, 11922, "蓝玉一", "side-effect"],
    [9467, 9402, "蓝玉二", "direct"],
    [9468, 9419, "蓝玉三", "direct"],
    [9469, 9468, "橙光一", "side-effect"],
    [9470, 11923, "橙光二", "mixed"],
    [9471, 9420, "橙光三", "direct"],
    [9472, 9458, "碧幽一", "side-effect"],
    [9473, 9424, "碧幽二", "direct"],
    [9474, 11915, "碧幽三", "mixed"],
    [8054, 8051, "星爆", "star-burst", "星爆状态与群法至少暴击一目标由 star-burst.ts 与 resolve-round.ts 接管"],
    [9906, 9906, "觉醒之力-法暴", "side-effect", "觉醒属性占位值 {value} 由角色成长/觉醒系统接入"],
  ]),
  ...bindRules(1095, "100-119", "mowang-shan-eruption", [
    [2020, 8001, "星穹之力", "direct"],
    [9452, 9417, "青冥", "direct"],
    [9453, 11922, "蓝玉一", "side-effect"],
    [9454, 9402, "蓝玉二", "direct"],
    [9455, 9419, "蓝玉三", "direct"],
    [9456, 9455, "橙光一", "mixed"],
    [9457, 11923, "橙光二", "mixed"],
    [9458, 9420, "橙光三", "direct"],
    [9459, 9458, "碧幽一", "side-effect"],
    [9460, 9424, "碧幽二", "direct"],
    [9461, 11915, "碧幽三", "mixed"],
    [8053, 8051, "星爆", "star-burst", "星爆状态与群法至少暴击一目标由 star-burst.ts 与 resolve-round.ts 接管"],
    [9462, 9426, "紫电一", "mixed"],
    [9463, 9427, "紫电二", "direct"],
    [9464, 9428, "紫电三", "direct"],
    [9906, 9906, "觉醒之力-法暴", "side-effect", "觉醒属性占位值 {value} 由角色成长/觉醒系统接入"],
  ]),
  ...bindRules(1098, "0-99", "mowang-shan-red-flame", [
    [2024, 8001, "星穹之力", "direct"],
    [11904, 9400, "青冥", "mixed"],
    [11905, 9401, "蓝玉一", "mixed"],
    [11906, 9402, "蓝玉二", "direct"],
    [11907, 9403, "蓝玉三", "direct"],
    [11908, 9404, "橙光一", "mixed"],
    [11909, 9405, "橙光二", "mixed"],
    [11910, 9406, "橙光三", "mixed"],
    [11911, 9413, "碧幽一", "side-effect"],
    [11912, 9408, "碧幽二", "mixed"],
    [11913, 9414, "碧幽三", "side-effect"],
    [8057, 8002, "星爆", "star-burst", "星爆选中目标必毒、其他目标 60% 魔法毒由 star-burst.ts 与 resolve-round.ts 接管"],
    [9906, 9906, "觉醒之力-法暴", "side-effect", "觉醒属性占位值 {value} 由角色成长/觉醒系统接入"],
  ]),
  ...bindRules(1096, "100-119", "mowang-shan-red-flame", [
    [2023, 8001, "星穹之力", "direct"],
    [9491, 9400, "青冥", "mixed"],
    [9492, 9401, "蓝玉一", "mixed"],
    [9493, 9402, "蓝玉二", "direct"],
    [9494, 9403, "蓝玉三", "direct"],
    [9495, 9404, "橙光一", "mixed"],
    [9496, 9405, "橙光二", "mixed"],
    [9497, 9406, "橙光三", "mixed"],
    [9498, 9407, "碧幽一", "mixed"],
    [9499, 9408, "碧幽二", "mixed"],
    [11900, 9409, "碧幽三", "mixed"],
    [8056, 8002, "星爆", "star-burst", "星爆选中目标必毒、其他目标 60% 魔法毒由 star-burst.ts 与 resolve-round.ts 接管"],
    [11901, 9413, "紫电一", "side-effect"],
    [11902, 9411, "紫电二", "mixed"],
    [11903, 9412, "紫电三", "mixed"],
    [9906, 9906, "觉醒之力-法暴", "side-effect", "觉醒属性占位值 {value} 由角色成长/觉醒系统接入"],
  ]),
  ...bindRules(1093, "120-149", "mowang-shan-eruption", [
    [9437, 9418, "蓝玉一", "side-effect"],
    [9441, 9421, "橙光二", "direct"],
    [9443, 11914, "碧幽一", "side-effect"],
    [9449, 9431, "赤霄一", "direct"],
    [9450, 9430, "赤霄二", "direct"],
    [9451, 11917, "赤霄三", "side-effect"],
  ]),
  ...bindRules(1091, "150+", "mowang-shan-eruption", [
    [9418, 9418, "蓝玉一", "side-effect"],
    [9421, 9421, "橙光二", "direct"],
    [9423, 11914, "碧幽一", "side-effect"],
    [9429, 9431, "赤霄一", "direct"],
    [9430, 9430, "赤霄二", "direct"],
    [9431, 11917, "赤霄三", "side-effect"],
    [9433, 9433, "褐晶", "mixed"],
  ]),
  ...bindRules(1094, "120-149", "mowang-shan-red-flame", [
    [9483, 11920, "碧幽二", "mixed"],
    [9485, 9434, "紫电一", "direct"],
    [9490, 9415, "赤霄三", "side-effect"],
  ]),
  ...bindRules(1092, "150+", "mowang-shan-red-flame", [
    [9434, 9434, "紫电一", "direct"],
    [9415, 9415, "赤霄三", "side-effect"],
    [9416, 9416, "褐晶", "side-effect"],
  ]),
];

const rulesByTalentId = indexStarRules(rules);

/** Filters exactly by the current page, so a node of the same name is not taken from another level page. */
export function starTalentMagicRulesFor(
  talentIds: readonly number[],
  pageId?: number,
): StarTalentMagicRule[] {
  const result: StarTalentMagicRule[] = [];
  for (const talentId of talentIds) {
    for (const rule of rulesByTalentId.get(talentId) ?? []) {
      if (pageId === undefined || pageId === rule.pageId) result.push(rule);
    }
  }
  return result;
}

/** Whether the unit has learned any of the given effects; inherited nodes are judged by their ids on the 0-119 level page. */
export function hasMagicStarTalent(unit: { readonly starTalentIds?: readonly number[]; readonly starTalentPageId?: number }, ...effectIds: number[]): boolean {
  return starTalentMagicRulesFor(unit.starTalentIds ?? [], unit.starTalentPageId)
    .some(rule => effectIds.includes(starTalentEffectId(rule.nativeTalentId)));
}

function sourceDescriptionFor(rule: StarTalentMagicRule): string {
  return nativeStarTalentDefinition(rule.nativeTalentId, rule.pageId)?.description ?? "原生节点定义未找到";
}

/** Returns the exact native events this module does not consume directly, for the main resolver to wire up. */
export function unhandledStarTalentMagicEffectsFor(
  talentIds: readonly number[],
  pageId?: number,
): StarTalentMagicUnresolvedEffect[] {
  return starTalentMagicRulesFor(talentIds, pageId)
    // handling describes the shape of a node (direct/mixed/lifecycle); it is
    // not a claim that every mixed node is still unconsumed. Keep the
    // unresolved list explicitly evidence-bound to the rule's remaining
    // resolver event so completed mixed nodes do not stay falsely flagged.
    .filter(rule => rule.unhandledEvent !== undefined)
    .map(rule => ({
      nativeTalentId: rule.nativeTalentId,
      nativeSkillId: rule.nativeSkillId,
      pageId: rule.pageId,
      tier: rule.tier,
      path: rule.path,
      name: rule.name,
      sourceDescription: sourceDescriptionFor(rule),
      reason: rule.unhandledEvent ?? "该节点含有本模块未接入的战斗事件",
    }));
}

const DONGHAI_TIDAL_RISING = "sect_donghai_longgong_tidal_wave_rising_tide";
const DONGHAI_TIDAL_PIERCE = "sect_donghai_longgong_tidal_wave_piercing_wave";
const DONGHAI_TIDAL_TIDE_DRAGON = "sect_donghai_longgong_tidal_wave_tide_dragon";
const DONGHAI_TIDAL_STORMFRONT = "sect_donghai_longgong_tidal_wave_stormfront";
const DONGHAI_TIDAL_DRAGON_ABYSS = "sect_donghai_longgong_tidal_wave_dragon_abyss";
const DONGHAI_DEEP_SWIFT = "sect_donghai_longgong_deep_current_swift_dragon";
const DONGHAI_DEEP_BARRAGE = "sect_donghai_longgong_deep_current_tidal_barrage";
const DONGHAI_DEEP_PIERCE = "sect_donghai_longgong_deep_current_piercing_wave";
const DONGHAI_DEEP_HOWL = "sect_donghai_longgong_deep_current_dragon_howl";
const DONGHAI_DEEP_ASCENSION = "sect_donghai_longgong_deep_current_tidal_ascension";
const DONGHAI_SOUL_THOUSAND_WAVES = "soul_donghai_longgong_thousand-waves";
const DONGHAI_SOUL_THUNDER_HAMMER = "soul_donghai_longgong_thunder-hammer";
const DONGHAI_SOUL_DRAGON_ROAR = "soul_donghai_longgong_dragon-roar";
const DONGHAI_SOUL_DRAGON_STEALTH = "soul_donghai_longgong_dragon-stealth";
/** Qianlong Naohai resolves as Jifeng Zhouyu and benefits from every Jifeng Zhouyu node. */
const DONGHAI_STAR_TIDAL_WAVE = "star_tidal_wave_9129";
const DONGHAI_DOUBLE_DRAGONS = new Set([DONGHAI_TIDAL_PIERCE, DONGHAI_DEEP_PIERCE]);
const DONGHAI_SOUL_FORMULAS = new Set([
  DONGHAI_SOUL_THOUSAND_WAVES,
  DONGHAI_SOUL_THUNDER_HAMMER,
  DONGHAI_SOUL_DRAGON_ROAR,
  DONGHAI_SOUL_DRAGON_STEALTH,
]);

const LINGXIAO_WIND_CALL = "sect_lingxiao_tiangong_wind_lightning_wind_call";
const LINGXIAO_SKY_ARC = "sect_lingxiao_tiangong_wind_lightning_sky_arc";
const LINGXIAO_FLAME_WRATH = "sect_lingxiao_tiangong_wind_lightning_flame_wrath";
const LINGXIAO_SOUL_SEIZING_CURSE = "soul_lingxiao_tiangong_soul-seizing-curse";
const LINGXIAO_WIND_RAGE_SKILLS = new Set([
  "rage_four_spirits",
  "rage_beacon_barrage",
  "rage_thunder_punish",
]);

const MOWANG_ERUPTION_SAND = "sect_mowang_shan_eruption_flying_sand";
const MOWANG_ERUPTION_LANCE = "sect_mowang_shan_eruption_ember_lance";
const MOWANG_ERUPTION_IMP = "sect_mowang_shan_eruption_mountain_imp";
const MOWANG_ERUPTION_ASHFALL = "sect_mowang_shan_eruption_ashfall";
const MOWANG_RED_SAND = "sect_mowang_shan_red_flame_flying_sand";
const MOWANG_RED_SURGE = "sect_mowang_shan_red_flame_red_surge";
const MOWANG_RED_LANCE = "sect_mowang_shan_red_flame_flame_pierce";
const MOWANG_SOUL_BONE_FLAME = "soul_mowang_shan_bone-burning-flame";
const MOWANG_SOUL_STARFIRE = "soul_mowang_shan_starfire-spreads";
const MOWANG_SOUL_SKY_COLLAPSE = "soul_mowang_shan_sky-collapse-earth-rend";

const TIDAL_WAVE_GROUP_SPELLS = new Set([DONGHAI_TIDAL_RISING, DONGHAI_TIDAL_TIDE_DRAGON]);
const TIDAL_WAVE_SPELLS = new Set([
  DONGHAI_TIDAL_RISING,
  DONGHAI_TIDAL_PIERCE,
  DONGHAI_TIDAL_TIDE_DRAGON,
  DONGHAI_TIDAL_STORMFRONT,
]);
const DEEP_CURRENT_SPELLS = new Set([DONGHAI_DEEP_SWIFT, DONGHAI_DEEP_BARRAGE, DONGHAI_DEEP_PIERCE, DONGHAI_DEEP_HOWL, DONGHAI_DEEP_ASCENSION]);
const MOWANG_ERUPTION_SPELLS = new Set([MOWANG_ERUPTION_SAND, MOWANG_ERUPTION_LANCE, MOWANG_ERUPTION_IMP, MOWANG_ERUPTION_ASHFALL]);
const MOWANG_RED_SPELLS = new Set([MOWANG_RED_SAND, MOWANG_RED_SURGE, MOWANG_RED_LANCE, MOWANG_SOUL_BONE_FLAME, MOWANG_SOUL_STARFIRE, MOWANG_SOUL_SKY_COLLAPSE]);
const MOWANG_ALL_SPELLS = new Set([...MOWANG_ERUPTION_SPELLS, ...MOWANG_RED_SPELLS]);
const DONGHAI_SINGLE_SOUL_SPELLS = new Set([DONGHAI_SOUL_THOUSAND_WAVES, DONGHAI_SOUL_DRAGON_STEALTH]);
const LINGXIAO_WIND_SPELLS = new Set([
  LINGXIAO_WIND_CALL,
  LINGXIAO_SKY_ARC,
  LINGXIAO_FLAME_WRATH,
  LINGXIAO_SOUL_SEIZING_CURSE,
]);

function hasStatus(unit: UnitState, statusId: string): boolean {
  return unit.statuses.some(status => status.statusId === statusId);
}

function hasMagicPoison(unit: UnitState): boolean {
  return unit.statuses.some(status => status.statusId === "poison" && status.poisonKind === "magic");
}

function levelOf(unit: UnitState): number {
  return unit.level ?? 0;
}

function skillLevelOf(input: StarTalentMagicInput): number {
  return input.skillLevel ?? levelOf(input.actor) + 10;
}

function currentTargetMpBps(input: StarTalentMagicInput): number | undefined {
  if (input.targetCurrentMpBps !== undefined) return input.targetCurrentMpBps;
  if (!input.target || input.target.baseStats.maxMp <= 0) return undefined;
  return Math.floor(input.target.mp * 10_000 / input.target.baseStats.maxMp);
}

function currentTargetHpBps(input: StarTalentMagicInput): number | undefined {
  if (input.targetCurrentHpBps !== undefined) return input.targetCurrentHpBps;
  if (!input.target || input.target.baseStats.maxHp <= 0) return undefined;
  return Math.floor(input.target.hp * 10_000 / input.target.baseStats.maxHp);
}

function targetHasMagicPoison(input: StarTalentMagicInput): boolean {
  return input.targetHasMagicPoison ?? (input.target !== undefined && hasMagicPoison(input.target));
}

function targetHasFlameSoul(input: StarTalentMagicInput): boolean {
  return input.targetHasFlameSoul ?? (input.target?.statuses.some(status => status.statusId === "flameSoul") === true);
}

function targetFlameSoulStacks(input: StarTalentMagicInput): number {
  if (!targetHasFlameSoul(input)) return 0;
  if (input.flameSoulStacks !== undefined) return Math.max(0, input.flameSoulStacks);
  return input.target?.statuses.find((status): status is Extract<StatusInstance, { statusId: "thunderSoul" | "flameSoul" }> => (
    status.statusId === "flameSoul"
  ))?.stacks ?? 0;
}

function isGroupSpell(input: StarTalentMagicInput): boolean {
  return input.ability?.targetSelection === "all-enemies"
    || (input.ability?.maximumTargets !== undefined && input.ability.maximumTargets > 1)
    || TIDAL_WAVE_GROUP_SPELLS.has(input.abilityId)
    || input.abilityId === DONGHAI_DEEP_BARRAGE
    || DONGHAI_DOUBLE_DRAGONS.has(input.abilityId)
    || input.abilityId === MOWANG_ERUPTION_SAND
    || input.abilityId === MOWANG_ERUPTION_ASHFALL
    || input.abilityId === MOWANG_RED_SAND
    || input.abilityId === MOWANG_RED_SURGE
    || input.abilityId === MOWANG_SOUL_SKY_COLLAPSE
    || input.abilityId === LINGXIAO_SKY_ARC
    || input.abilityId === LINGXIAO_FLAME_WRATH;
}

function isMagicSpell(input: StarTalentMagicInput): boolean {
  return input.ability?.tags.includes("spell") === true || TIDAL_WAVE_SPELLS.has(input.abilityId)
    || DEEP_CURRENT_SPELLS.has(input.abilityId) || MOWANG_ALL_SPELLS.has(input.abilityId)
    || LINGXIAO_WIND_SPELLS.has(input.abilityId);
}

function addChance(
  chances: StarTalentMagicChance[],
  input: StarTalentMagicInput,
  rule: StarTalentMagicRule,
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
  hooks: StarTalentMagicHook[],
  rule: StarTalentMagicRule,
  kind: StarTalentMagicHookKind,
  event: string,
  values: Omit<StarTalentMagicHook, "nativeTalentId" | "kind" | "event"> = {},
): void {
  hooks.push({ nativeTalentId: rule.nativeTalentId, kind, event, ...values });
}

function emptyStats(): StarTalentMagicStats {
  return {
    magicAttackFlat: 0,
    magicHitRateBonusBps: 0,
    physicalDodgeRateBonusBps: 0,
    skillDodgeRateBonusBps: 0,
    physicalCriticalChanceBonusBps: 0,
    magicCriticalChanceBonusBps: 0,
    sealResistanceBonusBps: 0,
    sealHitPenaltyBps: 0,
  };
}

function emptyAbilityChanges(): StarTalentMagicAbilityChanges {
  return {
    mpCostDelta: 0,
    rageCostDelta: 0,
    energyCostDelta: 0,
    additionalTargetCount: 0,
    additionalTargetChanceBps: 0,
    starForceAdditionalTargetCount: 0,
    targetPriorityChanceBps: 0,
    canTargetHidden: false,
  };
}

function emptyDamageChanges(): StarTalentMagicDamageChanges {
  return {
    attackPowerBonusFlat: 0,
    damageFlat: 0,
    damageBonusBps: 0,
    fixedDamageBonusBps: 0,
    criticalChanceBonusBps: 0,
    defenseIgnoreBonusBps: 0,
    damageIgnoreReductionBps: 0,
    bypassMagicMitigation: false,
    onlyFormationRestraintBonus: false,
    spellComboChanceBps: 0,
    extraTargetChanceBps: 0,
    maxHpDamageBps: 0,
    forceCriticalAgainstImmune: false,
    ignoreAllCriticalImmunity: false,
  };
}

/**
 * Computes the direct values of learned magic star talent nodes and returns lifecycle hooks for the resolver to consume.
 * This function creates no statuses, adds no attacks, does not resolve poison damage immediately, and infers no rules from text.
 */
export function evaluateStarTalentMagic(input: StarTalentMagicInput): StarTalentMagicEvaluation {
  if (input.abilityId === DONGHAI_STAR_TIDAL_WAVE) input = { ...input, abilityId: DONGHAI_TIDAL_RISING };
  const memory = input.actor.starTalentBattle ?? {};
  const round = input.roundNumber ?? 0;
  const talentIds = input.talentIds ?? input.actor.starTalentIds ?? [];
  const pageId = input.pageId ?? input.actor.starTalentPageId;
  const matchedRules = starTalentMagicRulesFor(talentIds, pageId);
  const stats = emptyStats();
  const ability = emptyAbilityChanges();
  const damage = emptyDamageChanges();
  const chances: StarTalentMagicChance[] = [];
  const hooks: StarTalentMagicHook[] = [];
  const skillLevel = skillLevelOf(input);
  const level = levelOf(input.actor);
  const mpBps = currentTargetMpBps(input);
  const hpBps = currentTargetHpBps(input);
  const actorHasDragonAbyss = hasStatus(input.actor, "dragonAbyss");
  const actorHasDragonHeart = input.actorHasDragonHeart === true;
  const actorHasMowangWill = hasStatus(input.actor, "mowangWill");
  const actorHasFiendForm = hasStatus(input.actor, "fiendForm");
  const magicSpell = isMagicSpell(input);
  const groupSpell = isGroupSpell(input);
  const targetPoisoned = targetHasMagicPoison(input);

  for (const rule of matchedRules) {
    switch (starTalentEffectId(rule.nativeTalentId)) {
      // East Sea Dragon Palace: Qianlong
      case 1758:
      case 1757:
      case 1755:
      case 1754:
        if (magicSpell) stats.magicHitRateBonusBps += 3_000;
        if (groupSpell) ability.additionalTargetChanceBps += 1_500;
        break;
      case 9172:
      case 9159:
      case 11611:
      case 9198:
        if (input.isMonsterBattle === true && (input.abilityId === DONGHAI_TIDAL_RISING || input.abilityId === DONGHAI_DEEP_BARRAGE)) {
          damage.damageBonusBps += 1_500;
        }
        break;
      case 9173:
      case 9160:
        if (input.abilityId === DONGHAI_TIDAL_RISING && actorHasDragonAbyss) {
          damage.attackPowerBonusFlat += Math.max(0, Math.min(skillLevel, input.dragonAbyssTalentAttackBonusFlat ?? 0));
          if (input.starTalentTriggered === true) {
            const current = Math.max(0, Math.min(skillLevel, input.dragonAbyssTalentAttackBonusFlat ?? 0));
            const stackAmount = Math.min(skillLevel * 0.1, skillLevel - current);
            if (stackAmount > 0) {
              pushHook(hooks, rule, "persistent-stack", "dragon-abyss-star-talent-attack-stack", {
                amount: stackAmount,
                maxAmount: skillLevel,
              });
            }
          }
        }
        break;
      case 9174:
      case 9161:
        if (input.abilityId === DONGHAI_TIDAL_RISING && input.targetWasDefeated === true) {
          pushHook(hooks, rule, "persistent-stack", "next-star-talent-trigger-chance", { amountBps: 3_000 });
        }
        break;
      case 9175:
      case 9162:
      case 11614:
      case 11601:
        // The native text raises the trigger rate of star power itself; that trigger decides during group spell target selection
        // whether one extra target is hit, not a separate roll per target.
        ability.additionalTargetChanceBps += 1_000;
        break;
      case 9176:
      case 9164:
        if ((actorHasDragonHeart || input.starTalentTriggered === true)
          && (input.abilityId === DONGHAI_TIDAL_RISING || DONGHAI_DOUBLE_DRAGONS.has(input.abilityId))) {
          damage.damageBonusBps += 1_500;
          damage.criticalChanceBonusBps += 1_500;
        }
        if (input.starTalentTriggered === true) {
          pushHook(hooks, rule, "apply-status", "gain-dragon-heart", { statusId: "dragonHeart", remainingRounds: 4 });
        }
        break;
      case 9177:
        if (input.abilityId === DONGHAI_TIDAL_RISING) {
          damage.extraTargetChanceBps += 2_000;
          damage.extraTargetTriggered = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.extra-target`, 2_000);
          if (damage.extraTargetTriggered === true) {
            pushHook(hooks, rule, "extra-target", "tidal-wave-extra-target-no-decay", { targetCount: 1 });
          }
        }
        break;
      case 9163:
      case 9147:
      case 9104:
        if (input.abilityId === DONGHAI_TIDAL_PIERCE) {
          damage.spellComboChanceBps += 1_200;
          // All three level pages share the same roll name; the knockdown follow-up Shuanglong node uses it to exclude this combo.
          damage.spellComboTriggered = addChance(chances, input, rule, "star-talent.9163.spell-combo", 1_200);
          if (damage.spellComboTriggered === true) pushHook(hooks, rule, "spell-combo", "piercing-wave-combo-no-green-one", { chanceBps: 1_200 });
        }
        break;
      case 11602:
        if (DONGHAI_DOUBLE_DRAGONS.has(input.abilityId)) {
          damage.spellComboChanceBps += 1_500;
          damage.spellComboTriggered = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.spell-combo`, 1_500);
          if (damage.spellComboTriggered === true) {
            pushHook(hooks, rule, "spell-combo", "piercing-wave-combo", { chanceBps: 1_500 });
          }
        }
        break;
      case 9178:
      case 9165:
      case 11617:
      case 11604:
        // Every spell that triggers star power adds a stack (2% spirit ignore, 4% damage result, each at most 30%);
        // accumulated stacks apply to every later Jifeng Zhouyu.
        if (input.starTalentTriggered === true) {
          pushHook(hooks, rule, "persistent-stack", "tidal-wave-star-talent-stack", { amountBps: 400, maxAmountBps: 3_000, maxStacks: 15 });
        }
        if (input.abilityId === DONGHAI_TIDAL_RISING || input.abilityId === DONGHAI_DEEP_BARRAGE) {
          damage.defenseIgnoreBonusBps += Math.min(3_000, Math.max(0, input.dragonAbyssStackCountThisRound ?? 0) * 200);
          damage.damageBonusBps += Math.min(3_000, Math.max(0, input.dragonAbyssStackCountThisRound ?? 0) * 400);
        }
        break;
      case 9179:
      case 9167:
        if (input.abilityId === DONGHAI_SOUL_THOUSAND_WAVES
          || input.abilityId === DONGHAI_TIDAL_DRAGON_ABYSS) {
          pushHook(hooks, rule, "extend-status", "dragon-abyss-plus-two-rounds", { statusId: "dragonAbyss", amount: 2 });
        }
        break;
      case 9180:
        if (input.abilityId === DONGHAI_TIDAL_RISING && input.friendlyDonghaiMemberCount === 1) {
          damage.damageIgnoreReductionBps += input.starTalentTriggered === true ? 3_000 : 1_500;
        }
        break;
      case 9170: {
        // 15% reduction ignore, +5% after each star power trigger (this action's trigger included), at most 50%.
        const starPowerTriggers = (input.donghaiStarPowerTriggerCount ?? 0) + (input.starTalentTriggered === true ? 1 : 0);
        if (input.abilityId === DONGHAI_TIDAL_RISING && input.friendlyDonghaiMemberCount === 1) {
          damage.damageIgnoreReductionBps += Math.min(5_000, 1_500 + starPowerTriggers * 500);
        }
        if (input.starTalentTriggered === true) pushHook(hooks, rule, "persistent-stack", "qianlong-star-power-trigger-count");
        break;
      }
      case 9181:
        if (input.abilityId === DONGHAI_SOUL_THUNDER_HAMMER) {
          // Thunder God Hammer reuses the two Qianlong Chengguang III effects already on the battle snapshot;
          // it adds no stacks and only consumes the currently confirmed Chengguang III stack count.
          const orangeThreeStacks = Math.min(15, Math.max(0, input.dragonAbyssStackCountThisRound ?? 0));
          damage.damageBonusBps += Math.min(3_000, orangeThreeStacks * 400);
          damage.defenseIgnoreBonusBps += Math.min(3_000, orangeThreeStacks * 200);
        }
        if ((input.donghaiThunderHammerStarTriggerUsesRemaining ?? 0) > 0) ability.additionalTargetChanceBps += 2_000;
        if (DONGHAI_SOUL_FORMULAS.has(input.abilityId)) {
          pushHook(hooks, rule, "persistent-stack", "activate-thunder-hammer-star-trigger-window", {
            chanceBps: 2_000,
            maxStacks: 3,
          });
        }
        break;
      case 9166:
        if (input.abilityId === DONGHAI_TIDAL_PIERCE
          && input.targetWasDefeated === true
          && input.starTalent9163ComboTriggered !== true) {
          pushHook(hooks, rule, "spell-combo", "piercing-wave-after-kill", { intervalRounds: 3 });
        }
        break;
      case 9168:
        if (input.abilityId === DONGHAI_TIDAL_RISING && targetIsNonPlayer(input.target, input.isMonsterBattle)) {
          damage.damageBonusBps += actorHasDragonAbyss ? 2_000 : 1_000;
        }
        break;
      case 9169:
        if (input.abilityId === DONGHAI_TIDAL_PIERCE) {
          // This is Zidian I's own "star power trigger rate +10%", not a spell combo.
          // The main resolver rolls only once at action start; later damage evaluations pass that event result,
          // and the success of base star power (7701) must not be lent to Zidian I.
          const success = input.starTalent9169Triggered !== undefined
            ? input.starTalent9169Triggered
            : input.starTalentTriggered === true
              ? false
              : addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.star-trigger`, 1_000);
          if (success === true) {
            damage.damageBonusBps += 1_500;
            pushHook(hooks, rule, "spell-combo", "piercing-wave-combo-damage", { chanceBps: 1_000, amountBps: 1_500 });
          }
        }
        break;
      case 9171:
        if (input.abilityId === DONGHAI_TIDAL_RISING && (input.roundNumber ?? 0) >= 10) {
          const bonus = Math.min(3, Math.floor((input.roundNumber! - 10) / 10) + 1);
          ability.starForceAdditionalTargetCount += bonus;
        }
        break;

      case 9150:
      case 9107:
        if (magicSpell && (memory.donghaiSpellSurgeUntilRound ?? 0) >= round) damage.damageBonusBps += 1_500;
        break;
      case 9152:
      case 9109:
        if (magicSpell && (memory.donghaiSoulSurgeUntilRound ?? 0) >= round) damage.damageBonusBps += 1_000;
        break;
      case 9156:
      case 9127:
        if (magicSpell) damage.damageFlat += Math.min(150, (memory.donghaiGatheringRainStacks ?? 0) * 5);
        break;
      case 9157:
      case 9114:
        if (input.abilityId === DONGHAI_TIDAL_RISING) ability.starForceAdditionalTargetCount += 3;
        break;
      case 9158:
      case 9128:
        // Frost is the slow status in WEGO.
        if (groupSpell && input.abilityId.startsWith("sect_") && input.target !== undefined
          && (hasStatus(input.target, "tideVortex") || hasStatus(input.target, "speedDown"))) {
          damage.damageBonusBps += 2_000;
        }
        break;

      // East Sea Dragon Palace: Nuhai
      case 11612:
        if (input.abilityId === DONGHAI_DEEP_BARRAGE) damage.damageFlat += level * 0.8 + 30;
        break;
      case 9199:
        if (input.abilityId === DONGHAI_DEEP_BARRAGE || DONGHAI_DOUBLE_DRAGONS.has(input.abilityId)) {
          damage.damageFlat += level * 0.5;
        }
        break;
      case 11613:
      case 11600:
        if (input.abilityId === DONGHAI_DEEP_SWIFT) {
          damage.damageBonusBps += 1_000;
          if (mpBps !== undefined && mpBps < 5_000) damage.damageBonusBps += 500;
        }
        break;
      case 11615:
        if (input.abilityId === DONGHAI_DEEP_BARRAGE) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.mp-loss`, 3_000);
          const targetLevel = input.target?.level;
          if (success === true && targetLevel !== undefined) {
            pushHook(hooks, rule, "instant-mp-loss", "tidal-barrage-level-times-four-mp", { amount: targetLevel * 4 });
          }
        }
        break;
      case 11616:
      case 11603:
        if ((input.abilityId === DONGHAI_DEEP_BARRAGE || input.abilityId === DONGHAI_DEEP_SWIFT) && mpBps !== undefined && mpBps < 5_000) {
          damage.damageBonusBps += 2_000;
          damage.criticalChanceBonusBps += 2_000;
        }
        break;
      case 11618:
        if (DONGHAI_SINGLE_SOUL_SPELLS.has(input.abilityId)) {
          pushHook(hooks, rule, "instant-mp-loss", "single-soul-skill-damage-thirty-percent-mp", { amountBps: 3_000 });
        }
        break;
      case 11619:
      case 11609:
        if (input.atRoundEnd === true && input.actorDownedAtRoundEnd !== true) {
          pushHook(hooks, rule, "apply-status", "gain-paint-dragon-eye", { statusId: "paintDragonEye", remainingRounds: 1, intervalRounds: 4 });
        }
        if ((input.actorHasPaintDragonEye === true || hasStatus(input.actor, "paintDragonEye"))
          && groupSpell && mpBps !== undefined && mpBps < 5_000) {
          ability.targetPriorityKind = "low-mp";
          ability.targetPriorityChanceBps = 10_000;
          pushHook(hooks, rule, "target-selection", "low-mp-first-and-extra-swift-dragon", { targetPriorityKind: "low-mp", targetCount: 1 });
        }
        break;
      case 11620:
      case 11607:
        if (input.abilityId === DONGHAI_SOUL_DRAGON_ROAR && input.friendlyDonghaiPathMemberCount === 1) {
          const atOrangeThreeCap = input.dragonAbyssStackCountThisRound !== undefined
            && input.dragonAbyssStackCountThisRound >= 10;
          pushHook(
            hooks,
            rule,
            "instant-mp-loss",
            atOrangeThreeCap ? "dragon-howl-mp-loss-plus-forty" : "dragon-howl-mp-loss-plus-twenty",
            { amountBps: atOrangeThreeCap ? 4_000 : 2_000 },
          );
          // Nulongyin is fixed damage, not in the spell damage bonus pool; the fixed damage entry reads it.
          if (atOrangeThreeCap) damage.fixedDamageBonusBps += 3_000;
        }
        break;
      case 11605:
        if (DONGHAI_SINGLE_SOUL_SPELLS.has(input.abilityId)) {
          pushHook(hooks, rule, "instant-mp-loss", "single-soul-skill-max-mp-minus-ten", { amountBps: 1_000 });
        }
        break;
      case 11606:
        if (input.abilityId.startsWith("soul_") && input.targetIsHidden === true) {
          ability.canTargetHidden = true;
          pushHook(hooks, rule, "target-selection", "soul-skill-can-target-hidden", { targetPriorityKind: "non-player" });
        }
        break;
      case 11608:
        if (DONGHAI_DOUBLE_DRAGONS.has(input.abilityId)) {
          pushHook(hooks, rule, "persistent-stack", "piercing-wave-damage-stack", { amountBps: 400, maxAmountBps: 2_000, maxStacks: 5 });
          damage.damageBonusBps += Math.min(2_000, Math.max(0, input.donghaiTidalPierceDamageStacks ?? 0) * 400);
        }
        break;
      case 11610:
        if (input.abilityId === DONGHAI_DEEP_BARRAGE && targetIsNonPlayer(input.target, input.isMonsterBattle)) {
          damage.damageBonusBps += actorHasDragonAbyss ? 2_000 : 1_000;
        }
        break;
      case 9142:
        if (input.abilityId === DONGHAI_DEEP_BARRAGE && targetIsNonPlayer(input.target, input.isMonsterBattle)) {
          damage.damageBonusBps += (input.target?.entryRound ?? 1) > 1 ? 2_000 : 1_000;
        }
        break;
      case 9192:
      case 9135:
        if (DONGHAI_DOUBLE_DRAGONS.has(input.abilityId)) pushHook(hooks, rule, "instant-mp-loss", "damage-result-mp-loss", { amountBps: 2_000 });
        break;
      case 9196:
      case 9124:
        if (input.abilityId === DONGHAI_SOUL_THOUSAND_WAVES) pushHook(hooks, rule, "instant-mp-loss", "damage-result-mp-loss", { amountBps: 2_000 });
        break;
      case 9197:
      case 9125:
        if (groupSpell && magicSpell && input.target !== undefined
          && addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.mp-loss`, 3_000) === true) {
          pushHook(hooks, rule, "instant-mp-loss", "group-spell-level-mp-loss", { amount: levelOf(input.target) * 4, maxAmountBps: 2_000 });
        }
        break;
      case 9126:
        if (input.abilityId === DONGHAI_DEEP_BARRAGE && hasStatus(input.actor, "dragonSeaGuard")) {
          damage.damageBonusBps += 1_000;
          if (input.target !== undefined && hasStatus(input.target, "dragonAwe")) damage.defenseIgnoreBonusBps += 3_000;
        }
        break;

      // Lingxiao Tiangong: Fenglei
      case 1556:
      case 1555:
        stats.physicalDodgeRateBonusBps += 500;
        stats.skillDodgeRateBonusBps += 500;
        break;
      case 11458:
      case 11445:
        if (input.isMonsterBattle === true
          && (input.abilityId === LINGXIAO_WIND_CALL || input.abilityId === LINGXIAO_SKY_ARC)) {
          damage.damageBonusBps += 1_500;
        }
        stats.sealHitPenaltyBps += 1_500;
        break;
      case 11459:
      case 11446:
        if (input.abilityId === LINGXIAO_SKY_ARC) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.flame-soul`, 5_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "tianhuo-add-flame-soul", { statusId: "flameSoul" });
        }
        break;
      case 11460:
      case 11447:
        if (input.abilityId === LINGXIAO_SKY_ARC) {
          damage.damageFlat += 50;
          if (targetHasFlameSoul(input)) damage.damageFlat += level * 0.5;
          if (input.isPrimaryTarget === true) {
            pushHook(hooks, rule, "apply-status", "tianhuo-primary-add-flame-soul", { statusId: "flameSoul" });
          }
        }
        break;
      case 11461:
      case 11448:
        if (input.atBattleStart === true) {
          pushHook(hooks, rule, "persistent-stack", "wind-lightning-set-trigger-chance", { amountBps: 8_000 });
        }
        if (input.atRoundEnd === true && input.actorDownedAtRoundEnd !== true) {
          pushHook(hooks, rule, "apply-status", "round-end-random-flame-soul", { statusId: "flameSoul", targetCount: 1 });
        }
        break;
      case 11462:
      case 11449:
        if ((input.friendlyOutputSectCount ?? 0) >= 3) {
          stats.physicalCriticalChanceBonusBps += 500;
          stats.magicCriticalChanceBonusBps += 500;
          stats.sealResistanceBonusBps += 500;
        }
        break;
      case 11463:
      case 11450:
        if (input.abilityId === LINGXIAO_SKY_ARC
          && input.windLightningTianhuoUsesThisBattle !== undefined
          && input.windLightningTianhuoUsesThisBattle < 3) {
          damage.damageBonusBps += 1_000;
        }
        break;
      case 11464:
      case 11451:
        if (LINGXIAO_WIND_RAGE_SKILLS.has(input.abilityId)) ability.rageCostDelta -= 10;
        break;
      case 11465:
        if (input.atRoundEnd === true && input.actorDownedAtRoundEnd !== true) {
          pushHook(hooks, rule, "apply-status", "round-end-gain-wind-lightning", {
            statusId: "windLightning",
            intervalRounds: 5,
          });
        }
        if (input.abilityId === LINGXIAO_WIND_CALL && input.actorHasWindLightningState === true) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.double-damage`, 8_000);
          if (success === true) damage.damageBonusBps += 10_000;
        }
        break;
      case 11439:
      case 8941:
        // Tianhuo deals extra damage equal to 3% of the target's current HP, at most level x 10.
        if (input.abilityId === LINGXIAO_SKY_ARC && input.target !== undefined) {
          damage.damageFlat += Math.min(Math.floor(input.target.hp * 0.03), level * 10);
        }
        break;
      case 11443:
      case 8944:
        if ((hpBps ?? 0) >= 7_000) damage.damageBonusBps += 1_000;
        break;
      case 11467:
        if (input.abilityId === LINGXIAO_SKY_ARC) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.flame-soul`, 5_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "tianhuo-add-flame-soul", { statusId: "flameSoul" });
        }
        break;
      case 11452:
        if (input.abilityId === LINGXIAO_WIND_CALL
          && targetIsNonPlayer(input.target, input.isMonsterBattle)
          && input.friendlyWindLightningPathMemberCount === 1) {
          damage.bypassMagicMitigation = true;
          damage.onlyFormationRestraintBonus = true;
          // 50% reduction ignore, +15 percentage points per carried spell surge equipment effect, at most 100%.
          const spellSurgeCount = (input.actor.kind === "hero" ? input.actor.equipmentPassiveIds ?? [] : [])
            .filter(id => id === "spell_surge").length;
          damage.damageIgnoreReductionBps += Math.min(10_000, 5_000 + spellSurgeCount * 1_500);
        }
        break;
      case 11453:
        if (input.abilityId === LINGXIAO_SOUL_SEIZING_CURSE
          && input.targetWasDefeated !== true
          && input.eventAlreadyTriggeredThisRound !== true) {
          pushHook(hooks, rule, "spell-combo", "soul-seizing-curse-pursuit-after-nonkill", {
            chanceBps: 2_500,
            intervalRounds: 1,
          });
        }
        break;
      case 11454:
        if (input.abilityId === LINGXIAO_SKY_ARC && targetHasFlameSoul(input)) {
          damage.damageIgnoreReductionBps += 5_000;
        }
        break;
      case 11455:
        if (input.abilityId === LINGXIAO_WIND_CALL && input.targetWasDefeated === true) {
          pushHook(hooks, rule, "extra-target", "wind-call-defeat-splash", {
            amountBps: 10_000,
            targetCount: 2,
          });
        }
        break;
      case 11456:
        if (input.abilityId === LINGXIAO_SKY_ARC) {
          const stacks = Math.min(3, Math.max(0, input.windLightningTianhuoDamageStacks ?? 0));
          damage.damageBonusBps += stacks * 700;
          pushHook(hooks, rule, "persistent-stack", "tianhuo-damage-stack", {
            amountBps: 700,
            maxAmountBps: 2_100,
            maxStacks: 3,
            remainingRounds: 3,
          });
        }
        break;
      case 11457:
        if (input.abilityId === LINGXIAO_SKY_ARC) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.flame-soul`, 5_000);
          if (success === true) pushHook(hooks, rule, "apply-status", "tianhuo-add-flame-soul", { statusId: "flameSoul" });
        }
        break;

      // Mowang mountain: Nuyan
      case 2021:
      case 2020:
      case 2024:
      case 2023:
        if (magicSpell) stats.magicCriticalChanceBonusBps += 200;
        stats.physicalDodgeRateBonusBps += 1_000;
        break;
      case 9465:
      case 9452:
        if (input.isMonsterBattle === true && (input.abilityId === MOWANG_ERUPTION_LANCE || input.abilityId === MOWANG_ERUPTION_SAND)) {
          damage.damageBonusBps += 1_500;
        }
        break;
      case 9466:
      case 9453:
        if (input.atBattleStart === true) pushHook(hooks, rule, "apply-status", "gain-mowang-will", {
          statusId: "mowangWill",
          remainingRounds: MOWANG_WILL_ROUNDS,
          ...MOWANG_WILL_PROJECT_STATUS,
        });
        break;
      case 9467:
      case 9454:
      case 11906:
      case 9493:
        if (input.abilityId === MOWANG_ERUPTION_LANCE || input.abilityId === MOWANG_ERUPTION_SAND || input.abilityId === MOWANG_RED_LANCE || input.abilityId === MOWANG_RED_SAND) {
          damage.damageFluctuationMinBps = 9_000;
          damage.damageFluctuationMaxBps = 12_000;
          damage.criticalDamageFluctuationMinBps = 9_000;
          damage.criticalDamageFluctuationMaxBps = 13_000;
        }
        break;
      case 9468:
      case 9455:
        if (input.abilityId === MOWANG_ERUPTION_LANCE || input.abilityId === MOWANG_ERUPTION_SAND) damage.criticalChanceBonusBps += 1_000;
        break;
      case 9469:
        if (actorHasMowangWill && input.isCritical === true) pushHook(hooks, rule, "extend-status", "mowang-will-after-critical", { statusId: "mowangWill", amount: 1 });
        break;
      case 9456:
        if (input.abilityId === MOWANG_ERUPTION_SAND && (actorHasMowangWill || actorHasFiendForm)) {
          if (addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.damage`, 3_000) === true) damage.damageBonusBps += 2_000;
          if (input.targetWasDefeated === true && input.isPrimaryTarget === true) {
            pushHook(hooks, rule, "extend-status", "flying-sand-kill-extends-mowang-state", { amount: 1 });
          }
        }
        break;
      case 9470:
      case 9457:
        if (input.friendlyMowangPathMemberCount === 1 && actorHasMowangWill && magicSpell) damage.forceCriticalAgainstImmune = true;
        break;
      case 9441:
      case 9421:
        if (input.friendlyMowangPathMemberCount === 1 && actorHasFiendForm && magicSpell) damage.forceCriticalAgainstImmune = true;
        break;
      case 9449:
      case 9429:
        // Every 10 rage raises spell critical rate by 1%, up to 10%.
        if (magicSpell && input.actor.kind === "hero") damage.criticalChanceBonusBps += Math.min(1_000, Math.floor((input.actor.rage ?? 0) / 10) * 100);
        break;
      case 9450:
      case 9430:
        // WEGO setting: the native text only gives a minimum of 5% and a maximum of 30%; in between it rises linearly with own lost HP ratio.
        if (targetIsNonPlayer(input.target, input.isMonsterBattle)) {
          damage.criticalChanceBonusBps += Math.floor(500 + 2_500 * (1 - input.actor.hp / Math.max(1, input.actor.baseStats.maxHp)));
        }
        break;
      case 9433:
        if (input.abilityId === MOWANG_ERUPTION_SAND && hasStatus(input.actor, "sandWill")) {
          damage.criticalChanceBonusBps += 7_000;
          damage.ignoreAllCriticalImmunity = true;
        }
        break;
      case 9471:
      case 9458:
        if (groupSpell && input.isPrimaryTarget === true && hpBps !== undefined && hpBps < 3_000) damage.criticalChanceBonusBps += 1_500;
        break;
      case 9472:
      case 9459:
        if (input.abilityId === MOWANG_SOUL_SKY_COLLAPSE || input.abilityId === MOWANG_SOUL_STARFIRE) {
          pushHook(hooks, rule, "apply-status", "soul-group-skill-gains-mowang-will", {
            statusId: "mowangWill",
            remainingRounds: MOWANG_WILL_ROUNDS,
            ...MOWANG_WILL_PROJECT_STATUS,
          });
        }
        break;
      case 9473:
      case 9460:
        if (input.isCritical === true) damage.damageBonusBps += 4_000;
        break;
      case 9474:
      case 9461:
        if (input.friendlyMowangPathMemberCount === 1 && groupSpell) {
          const count = Math.min(30, Math.max(0, input.mowangGroupNonCriticalStacks ?? 0));
          damage.criticalChanceBonusBps += count * 100;
        }
        break;
      case 9462:
        if ((input.abilityId === MOWANG_ERUPTION_LANCE || input.abilityId === MOWANG_ERUPTION_SAND) && input.targetWasRevivedThisRound === true) {
          damage.damageBonusBps += 2_000;
          pushHook(hooks, rule, "rage-gain", "revived-target-plus-five-rage", { amount: 5 });
        }
        break;
      case 9463:
        if ((input.abilityId === MOWANG_ERUPTION_LANCE || input.abilityId === MOWANG_ERUPTION_SAND) && input.targetHasBeneficialStatus === true) damage.damageBonusBps += 1_000;
        break;
      case 9464:
        if (input.abilityId === MOWANG_ERUPTION_LANCE || input.abilityId === MOWANG_ERUPTION_SAND) {
          damage.damageBonusBps += targetIsNonPlayer(input.target, input.isMonsterBattle) ? 1_500 : 0;
        }
        break;

      // Mowang mountain: Chihuo
      case 11904:
      case 9491:
        if (input.isMonsterBattle === true && (input.abilityId === MOWANG_RED_LANCE || input.abilityId === MOWANG_RED_SAND)) {
          const chanceBps = input.isPrimaryTarget === true ? 10_000 : 3_000;
          pushHook(
            hooks,
            rule,
            "apply-status",
            input.isPrimaryTarget === true
              ? "monster-battle-selected-target-magic-poison"
              : "monster-battle-other-target-magic-poison",
            { statusId: "poison", remainingRounds: 3, chanceBps },
          );
        }
        break;
      case 11905:
      case 9492:
        // The chance when absorbed is set directly to 70% in the absorption check of effects.ts; only dodge is handled here.
        if (input.abilityId === MOWANG_RED_SAND && input.targetDodged === true
          && addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.poison`, 7_000) === true) {
          pushHook(hooks, rule, "apply-status", "dodged-magic-poison", { statusId: "poison", remainingRounds: 3 });
        }
        break;
      case 11908:
      case 9495:
        // At most once per round: after it triggers, later poisons this round do not roll again.
        if (input.actorAppliedMagicPoison === true && input.poisonAppliedRageGainedThisRound !== true
          && addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.poison-rage`, 5_000) === true) {
          pushHook(hooks, rule, "rage-gain", "self-magic-poison-plus-five-rage", { amount: 5 });
        }
        break;
      case 11909:
      case 9496:
        if (input.targetWasDefeated === true) pushHook(hooks, rule, "rage-gain", "kill-plus-five-rage", { amount: 5 });
        break;
      case 11910:
      case 9497:
        if (targetPoisoned && magicSpell && input.poisonedHitRageGainedThisRound === false
          && addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.rage`, 3_000) === true) {
          pushHook(hooks, rule, "rage-gain", "magic-poison-target-plus-five-rage", { amount: 5 });
        }
        break;
      case 11912:
      case 9499:
      case 9483:
        if ((input.abilityId === MOWANG_SOUL_SKY_COLLAPSE || input.abilityId === MOWANG_SOUL_STARFIRE)
          && addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.poison`, rule.nativeTalentId === 9483 ? 4_000 : 3_000) === true) {
          pushHook(hooks, rule, "apply-status", "soul-group-skill-magic-poison", { statusId: "poison", remainingRounds: 4 });
        }
        break;
      case 9485:
      case 9434:
        if (input.abilityId === MOWANG_RED_SAND) damage.damageBonusBps += (input.enemyMagicPoisonUnitCount ?? 0) * 200;
        break;
      case 9498:
        if (input.abilityId === MOWANG_SOUL_BONE_FLAME && targetPoisoned) {
          damage.spellComboChanceBps += 5_000;
          damage.spellComboTriggered = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.spell-combo`, 5_000);
          if (damage.spellComboTriggered === true) pushHook(hooks, rule, "spell-combo", "bone-flame-poison-target-combo", { chanceBps: 5_000 });
        }
        break;
      case 11900:
        if (magicSpell) {
          damage.damageBonusBps += Math.min(2_000, Math.max(0, input.mowangPoisonKillDamageStacks ?? 0) * 500);
        }
        if (targetPoisoned && input.targetWasDefeated === true) {
          pushHook(hooks, rule, "persistent-stack", "poison-kill-damage-stack", { amountBps: 500, maxAmountBps: 2_000, maxStacks: 4 });
        }
        break;
      case 11902:
        if (input.actorAppliedMagicPoison === true) {
          pushHook(hooks, rule, "instant-poison-tick", "new-magic-poison-immediate-tick", { noRoundConsume: true });
        }
        break;
      case 11903:
        if (targetPoisoned && magicSpell
          && addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.instant-poison-tick`, 3_000) === true) {
          pushHook(hooks, rule, "instant-poison-tick", "poison-target-skill-immediate-tick", { noRoundConsume: true });
        }
        break;
      default:
        break;
    }
  }

  return {
    rules: matchedRules,
    stats,
    ability,
    damage,
    chances,
    hooks,
    unhandled: unhandledStarTalentMagicEffectsFor(talentIds, pageId),
  };
}
