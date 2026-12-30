import { isStarMoonStatus } from "./skill-level";
import { statusIsPositive } from "./status-classes";
import { indexStarRules, nativeStarTalentDefinition, starTalentEffectId, targetIsNonPlayer } from "./star-talents";
import type { AbilityDefinition, StatusInstance, UnitState } from "./types";

/** Static evidence file of the offline star-talent node text. At runtime, binding is by native ID only; text is never parsed. */

export type StarTalentPhysicalPath =
  | "tiance-breakthrough"
  | "tiance-hidden-edge"
  | "wanshou-rampage"
  | "wanshou-cleave"
  | "tianmo-shadow-strike"
  | "zhenyuan-wuzhuang-sword-intent"
  | "lingxiao-tiangong-thunder-guard"
  | "wuming-wind-guard";

export type StarTalentPhysicalTier = "0-99" | "100-119" | "120-149" | "150+";
export type StarTalentPhysicalHandling = "direct" | "mixed" | "side-effect" | "star-burst";

/**
 * Static binding from native nodes to rules. Chinese names are evidence metadata only;
 * the battle branches in this module never read or match names.
 */
export interface StarTalentPhysicalRule {
  nativeTalentId: number;
  nativeSkillId: number;
  pageId: number;
  tier: StarTalentPhysicalTier;
  path: StarTalentPhysicalPath;
  name: string;
  handling: StarTalentPhysicalHandling;
  /** Availability note against the current WEGO skill table; does not mean some effect is still unwired. */
  availabilityNote?: string;
  unhandledEvent?: string;
}

export interface StarTalentUnresolvedEffect {
  nativeTalentId: number;
  nativeSkillId: number;
  pageId: number;
  tier: StarTalentPhysicalTier;
  path: StarTalentPhysicalPath;
  name: string;
  sourceDescription: string;
  reason: string;
}

export type StarTalentPhysicalRoll = (checkId: string, chanceBps: number) => boolean;

export interface StarTalentPhysicalInput {
  actor: UnitState;
  /** When passed explicitly, takes priority over the actor snapshot; used by pure-function tests and resolver wiring. */
  talentIds?: readonly number[];
  pageId?: number;
  abilityId: string;
  /** The actual skill definition; when omitted, only the skill IDs this file lists explicitly are used. */
  ability?: Pick<AbilityDefinition, "tags" | "maximumTargets" | "targetSide">;
  target?: UnitState;
  allies?: readonly UnitState[];
  /** Current effective speed, passed by the resolver; when omitted, speed after status bonuses is not guessed. */
  actorSpeed?: number;
  /** The monster-battle flag must be passed explicitly by the caller, never guessed from unit tags. */
  isMonsterBattle?: boolean;
  /** Whether an enemy hero was down at round start, for tiance 8560/8573. */
  enemyHeroDownedAtRoundStart?: boolean;
  /** Cumulative leiting zhan uses for tiangong 8987, passed by the caller from cross-round state. */
  tianweiThunderStrikeUseCount?: number;
  /** Leiting zhan damage-up stacks still active for tiangong 8977, passed by the caller from the three-round state. */
  tianweiThunderStrikeDamageStacks?: number;
  /** Cooldown end round for the tiangong nulei spell combo; it still cannot trigger on the end round. */
  tianweiThunderSpellComboCooldownUntilRound?: number;
  /** Times tiangong zidian 3 has used the star-talent kuangnu leizhan; each use adds the 5% damage result given in the text. */
  tianweiRageThunderSlashDamageStacks?: number;
  /** Current battle round, for the five-round cooldown of 8973/8986. */
  roundNumber?: number;
  /** Passed by the resolver only for the entry set check, so the entry chance is not written as a permanent attribute. */
  atBattleStart?: boolean;
  /** Number of damage sects on our side, for tiangong 8971/8984. */
  friendlyOutputSectCount?: number;
  /** Stable weapon divine-power ID from the equipment snapshot; only the four exclusive divine powers defined in the equipment catalog are recognized. */
  equipmentPassiveIds?: readonly string[];
  /** For extra-damage-after-crit nodes, the resolver passes whether this hit crit. */
  isCritical?: boolean;
  /** Whether this frenzy combo knocked out its target, for wanshou 9394/11821. */
  targetWasDefeated?: boolean;
  /** Changkong chixiao 3: whether the unit's own pet is on the field (a downed ghost does not count). */
  ownSummonActive?: boolean;
  /** Whether the target has already acted this round, for wumingu 9761. */
  targetHasActed?: boolean;
  /** Caller event snapshot for changkong 9373/9372; when omitted, target count and down stacks are not guessed. */
  targetCount?: number;
  skyHuntDefeatStacks?: number;
  /** Changkong 9374: the caller passes the flying-strike pet damage-up window from cross-round markers. */
  wanshouSkyHuntPetDamageActive?: boolean;
  /** Nushou 9396: the caller passes the damage window after frenzy ends from cross-round markers. */
  wanshouBeastRageAftermathActive?: boolean;
  /** Every probability requires an explicit roll from the caller; when omitted, no probability check is made. */
  roll?: StarTalentPhysicalRoll;
}

export interface StarTalentPhysicalStats {
  physicalAttackFlat: number;
  physicalHitRateBonusBps: number;
  physicalDodgeRateBonusBps: number;
  skillDodgeRateBonusBps: number;
  physicalCriticalChanceBonusBps: number;
  magicCriticalChanceBonusBps: number;
  sealResistanceBonusBps: number;
  sealHitPenaltyBps: number;
  negativeStatusDurationReductionRounds: number;
  negativeStatusDurationMinimumRounds?: number;
}

export interface StarTalentPhysicalAbilityChanges {
  mpCostDelta: number;
  rageCostDelta: number;
  energyCostDelta: number;
  additionalTargetCount: number;
  minimumHpBpsOverride?: number;
  suppressResting?: boolean;
}

export interface StarTalentPhysicalDamageChanges {
  /** Temporary attack or direct damage, in the resolver's panel value units. */
  attackPowerBonusFlat: number;
  damageFlat: number;
  damageBonusBps: number;
  criticalChanceBonusBps: number;
  hitRateBonusBps: number;
  defenseIgnoreBonusBps: number;
  /** Share of "damage reduction" ignored; not the same as ignoring defense. */
  damageIgnoreReductionBps: number;
  maxHpDamageBps: number;
  /** Extra damage based on the target's current HP; the cap is shared with maxHpDamageCapPerLevel. */
  currentHpDamageBps: number;
  maxHpDamageCapPerLevel?: number;
  extraAttackChanceBps: number;
  extraAttackTriggered?: boolean;
  berserkChanceBonusBps: number;
  berserkEffectBonusBps: number;
  targetPriorityChanceBps: number;
  targetPriorityTriggered?: boolean;
  targetPriorityKind?: "summon";
  /** Splash trigger-rate bonus from a weapon's exclusive divine power. */
  splashChanceBonusBps: number;
  /** Extra trigger rate for weapon knockback; the base target filter and chance are WEGO settings. */
  knockbackChanceBonusBps: number;
  damageChanceTriggered?: boolean;
  damageIgnoreReductionTriggered?: boolean;
  spellComboChanceBps: number;
  spellComboTriggered?: boolean;
  spellComboCooldownRounds?: number;
}

export interface StarTalentPhysicalReplacement {
  abilityId: string;
  energyCost: number;
}

export interface StarTalentPhysicalChance {
  nativeTalentId: number;
  checkId: string;
  chanceBps: number;
  success?: boolean;
}

export interface StarTalentPhysicalEvaluation {
  rules: readonly StarTalentPhysicalRule[];
  stats: StarTalentPhysicalStats;
  ability: StarTalentPhysicalAbilityChanges;
  damage: StarTalentPhysicalDamageChanges;
  replacement?: StarTalentPhysicalReplacement;
  /** Trigger chance added by tiangong lanyu 3 at the entry set check; the text gives 80%. */
  entrySetTriggerChanceBps: number;
  /** "Does not rest" for 9394/11821 is a battle event, consumed by the caller. */
  restSuppressed?: boolean;
  chances: readonly StarTalentPhysicalChance[];
  unhandled: readonly StarTalentUnresolvedEffect[];
}

type RuleTuple = [
  nativeTalentId: number,
  nativeSkillId: number,
  name: string,
  handling: StarTalentPhysicalHandling,
  unhandledEvent?: string,
  availabilityNote?: string,
];

function bindRules(
  pageId: number,
  tier: StarTalentPhysicalTier,
  path: StarTalentPhysicalPath,
  nodes: readonly RuleTuple[],
): StarTalentPhysicalRule[] {
  return nodes.map(([nativeTalentId, nativeSkillId, name, handling, unhandledEvent, availabilityNote]) => ({
    nativeTalentId,
    nativeSkillId,
    pageId,
    tier,
    path,
    name,
    handling,
    ...(availabilityNote === undefined ? {} : { availabilityNote }),
    ...(unhandledEvent === undefined ? {} : { unhandledEvent }),
  }));
}

const rules: StarTalentPhysicalRule[] = [
  ...bindRules(1005, "100-119", "tiance-breakthrough", [
    [1157, 7101, "星穹之力", "direct"],
    // The text's "does not lower spirit or defense" is satisfied by the existing rule that hengsao tianxia currently creates no such debuff.
    [8554, 8500, "青冥", "direct"],
    [8555, 11020, "蓝玉一", "direct"],
    [8556, 11024, "蓝玉二", "direct"],
    [8557, 8503, "蓝玉三", "direct"],
    [8558, 8506, "橙光一", "direct"],
    [8559, 8505, "橙光二", "direct"],
    [8560, 8504, "橙光三", "direct"],
    [8561, 8557, "碧幽一", "direct"],
    // The text only adds 3% defense ignore to hengsao tianxia; the rest of the jinge tiema/benxi lifecycle is handled by existing statuses.
    [8562, 8558, "碧幽二", "direct"],
    [8563, 8508, "碧幽三", "direct"],
    [7153, 7151, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [8564, 8510, "紫电一", "direct"],
    [8565, 8511, "紫电二", "direct"],
    [8566, 8562, "紫电三", "direct"],
  ]),
  ...bindRules(1007, "0-99", "tiance-breakthrough", [
    [1158, 7101, "星穹之力", "direct"],
    // The text's "does not lower spirit or defense" is satisfied by the existing rule that hengsao tianxia currently creates no such debuff.
    [8567, 8500, "青冥", "direct"],
    [8568, 11020, "蓝玉一", "direct"],
    [8569, 11024, "蓝玉二", "direct"],
    [8570, 8503, "蓝玉三", "direct"],
    [8571, 8506, "橙光一", "direct"],
    [8572, 8505, "橙光二", "direct"],
    [8573, 8504, "橙光三", "direct"],
    [8574, 11021, "碧幽一", "direct"],
    // The text only adds 3% defense ignore to hengsao tianxia; the rest of the jinge tiema/benxi lifecycle is handled by existing statuses.
    [8575, 8558, "碧幽二", "direct"],
    [8576, 8508, "碧幽三", "direct"],
    [7154, 7151, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
  ]),
  ...bindRules(1006, "100-119", "tiance-hidden-edge", [
    [1154, 7101, "星穹之力", "direct"],
    [8593, 8517, "青冥", "direct"],
    [8594, 11020, "蓝玉一", "direct"],
    [8595, 8518, "蓝玉二", "direct"],
    [8596, 8519, "蓝玉三", "direct"],
    [8597, 8520, "橙光一", "direct"],
    [8598, 8533, "橙光二", "direct"],
    [8599, 8522, "橙光三", "direct"],
    [11000, 11022, "碧幽一", "direct"],
    [11001, 11001, "碧幽二", "direct"],
    [11002, 8523, "碧幽三", "direct"],
    [7104, 7102, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [11003, 11003, "紫电一", "direct"],
    [11004, 8525, "紫电二", "direct"],
    [11005, 11005, "紫电三", "direct"],
  ]),
  ...bindRules(1008, "0-99", "tiance-hidden-edge", [
    [1155, 7101, "星穹之力", "direct"],
    [11006, 8517, "青冥", "direct"],
    [11007, 11020, "蓝玉一", "direct"],
    [11008, 8518, "蓝玉二", "direct"],
    [11009, 8519, "蓝玉三", "direct"],
    [11010, 8520, "橙光一", "direct"],
    [11011, 8533, "橙光二", "direct"],
    [11012, 8522, "橙光三", "direct"],
    [11013, 11022, "碧幽一", "direct"],
    [11014, 11001, "碧幽二", "direct"],
    [11015, 8523, "碧幽三", "direct"],
    [7105, 7102, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
  ]),
  ...bindRules(1047, "100-119", "lingxiao-tiangong-thunder-guard", [
    [1558, 7501, "星穹之力", "direct"],
    [8967, 8900, "青冥", "direct"],
    [8968, 8968, "蓝玉一", "direct"],
    [8969, 8969, "蓝玉二", "direct"],
    [8970, 11470, "蓝玉三", "direct"],
    [8971, 8904, "橙光一", "direct"],
    [8972, 11471, "橙光二", "direct"],
    [8973, 8905, "橙光三", "direct"],
    [8974, 8974, "碧幽一", "direct"],
    [8975, 11473, "碧幽二", "direct"],
    [8976, 11474, "碧幽三", "direct"],
    [7554, 7551, "星爆", "star-burst", "星爆状态与星爆值由 star-burst.ts 与 resolve-round.ts 接管"],
    [8977, 8977, "紫电一", "direct"],
    [8978, 11476, "紫电二", "direct"],
    [8979, 8979, "紫电三", "direct"],
  ]),
  ...bindRules(1050, "0-99", "lingxiao-tiangong-thunder-guard", [
    [1559, 7501, "星穹之力", "direct"],
    [8980, 8900, "青冥", "direct"],
    [8981, 8981, "蓝玉一", "direct"],
    [8982, 8982, "蓝玉二", "direct"],
    [8983, 11470, "蓝玉三", "direct"],
    [8984, 8904, "橙光一", "direct"],
    [8985, 11471, "橙光二", "direct"],
    [8986, 8905, "橙光三", "direct"],
    [8987, 8987, "碧幽一", "direct"],
    [8988, 11473, "碧幽二", "direct"],
    [8989, 11474, "碧幽三", "direct"],
    [7555, 7551, "星爆", "star-burst", "星爆状态与星爆值由 star-burst.ts 与 resolve-round.ts 接管"],
  ]),
  ...bindRules(1075, "100-119", "zhenyuan-wuzhuang-sword-intent", [
    [1760, 7800, "星穹之力", "direct"],
    [9250, 9200, "青冥", "direct"],
    [9251, 9201, "蓝玉一", "direct"],
    [9252, 9202, "蓝玉二", "direct"],
    [9253, 9231, "蓝玉三", "direct"],
    [9254, 9232, "橙光一", "direct"],
    [9255, 11720, "橙光二", "direct"],
    [9256, 9256, "修心", "direct", "项目从梦幻西游五庄观奇经八脉移入，替换原生橙光三；由 xiuxinManaCost 在特技扣愤怒时结算"],
    [9257, 11713, "碧幽一", "direct"],
    [9258, 11714, "碧幽二", "direct"],
    [9259, 11715, "碧幽三", "direct"],
    [7854, 7852, "星爆", "star-burst", "星爆状态与星爆值由 star-burst.ts 与 resolve-round.ts 接管"],
    [9260, 9212, "紫电一", "direct"],
    [9261, 9211, "紫电二", "direct"],
    [9262, 9210, "紫电三", "direct"],
  ]),
  ...bindRules(1077, "0-99", "zhenyuan-wuzhuang-sword-intent", [
    [1761, 7800, "星穹之力", "direct"],
    [9263, 9200, "青冥", "direct"],
    [9264, 9201, "蓝玉一", "direct"],
    [9265, 9202, "蓝玉二", "direct"],
    [9266, 9231, "蓝玉三", "direct"],
    [9267, 9232, "橙光一", "direct"],
    [9268, 11721, "橙光二", "direct"],
    [9269, 9269, "修心", "direct", "项目从梦幻西游五庄观奇经八脉移入，替换原生橙光三；由 xiuxinManaCost 在特技扣愤怒时结算"],
    [9270, 11713, "碧幽一", "direct"],
    [9271, 11714, "碧幽二", "direct"],
    [9272, 9272, "碧幽三", "direct"],
    [7855, 7852, "星爆", "star-burst", "星爆状态与星爆值由 star-burst.ts 与 resolve-round.ts 接管"],
  ]),
  ...bindRules(1085, "100-119", "wanshou-cleave", [
    [1957, 7901, "星穹之力", "direct"],
    [9362, 9300, "青冥", "direct"],
    [9363, 9359, "蓝玉一", "direct"],
    [9364, 9360, "蓝玉二", "direct"],
    [9365, 9303, "蓝玉三", "direct"],
    [9366, 9335, "橙光一", "direct"],
    [9367, 9306, "橙光二", "direct"],
    [9368, 9334, "橙光三", "direct"],
    [9369, 9310, "碧幽一", "direct"],
    [9370, 9366, "碧幽二", "direct"],
    [9371, 11825, "碧幽三", "direct"],
    [7904, 7902, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9372, 9368, "紫电一", "direct"],
    [9373, 9369, "紫电二", "direct"],
    [9374, 11833, "紫电三", "direct"],
  ]),
  ...bindRules(1087, "0-99", "wanshou-cleave", [
    [1958, 7901, "星穹之力", "direct"],
    [9375, 9300, "青冥", "direct"],
    [9376, 9372, "蓝玉一", "direct"],
    [9377, 9373, "蓝玉二", "direct"],
    [9378, 9303, "蓝玉三", "direct"],
    [9379, 9335, "橙光一", "direct"],
    [9380, 9306, "橙光二", "direct"],
    [9381, 9334, "橙光三", "direct"],
    [9382, 9310, "碧幽一", "direct"],
    [9383, 9379, "碧幽二", "direct"],
    [9384, 11825, "碧幽三", "direct"],
    [7905, 7902, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
  ]),
  ...bindRules(1086, "100-119", "wanshou-rampage", [
    [1954, 7901, "星穹之力", "direct"],
    [9385, 9317, "青冥", "direct"],
    [9386, 9318, "蓝玉一", "direct"],
    [9387, 9319, "蓝玉二", "direct"],
    [9388, 9320, "蓝玉三", "direct"],
    [9389, 9338, "橙光一", "direct"],
    [9390, 9339, "橙光二", "direct"],
    [9391, 9340, "橙光三", "direct"],
    [9392, 9390, "碧幽一", "direct"],
    [9393, 9324, "碧幽二", "direct"],
    [9394, 9321, "碧幽三", "direct"],
    [7953, 7951, "星爆", "star-burst", "星爆状态与星爆值由 star-burst.ts 与 resolve-round.ts 接管"],
    [9395, 11831, "紫电一", "direct"],
    [9396, 9326, "紫电二", "direct"],
    [9397, 9395, "紫电三", "direct"],
  ]),
  ...bindRules(1088, "0-99", "wanshou-rampage", [
    [1955, 7901, "星穹之力", "direct"],
    [11814, 9317, "青冥", "direct"],
    [11815, 9318, "蓝玉一", "direct"],
    [11816, 9319, "蓝玉二", "direct"],
    [11817, 9320, "蓝玉三", "direct"],
    [11818, 9338, "橙光一", "direct"],
    [11819, 9339, "橙光二", "direct"],
    [11820, 9340, "橙光三", "direct"],
    [11821, 11819, "碧幽一", "direct"],
    [11822, 11820, "碧幽二", "direct"],
    [11823, 11832, "碧幽三", "direct"],
    [7954, 7951, "星爆", "star-burst", "星爆状态与星爆值由 star-burst.ts 与 resolve-round.ts 接管"],
  ]),
  ...bindRules(1036, "100-119", "tianmo-shadow-strike", [
    [1435, 7433, "星穹之力", "direct"],
    [8890, 8817, "青冥", "direct"],
    [8891, 8891, "蓝玉一", "direct"],
    [8892, 8892, "蓝玉二", "direct"],
    [8893, 8893, "蓝玉三", "direct"],
    [8894, 8821, "橙光一", "direct"],
    [8895, 8895, "橙光二", "direct"],
    [8896, 8823, "橙光三", "direct"],
    [8897, 8824, "碧幽一", "direct"],
    [8898, 8898, "碧幽二", "direct"],
    [8899, 8883, "碧幽三", "direct"],
    [7454, 7452, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [11300, 11322, "紫电一", "direct"],
    [11301, 11301, "紫电二", "direct"],
    [11302, 8829, "紫电三", "direct"],
  ]),
  ...bindRules(1038, "0-99", "tianmo-shadow-strike", [
    [1436, 7433, "星穹之力", "direct"],
    [11303, 8817, "青冥", "direct"],
    [11304, 11304, "蓝玉一", "direct"],
    [11305, 11305, "蓝玉二", "direct"],
    [11306, 11306, "蓝玉三", "direct"],
    [11307, 8821, "橙光一", "direct"],
    [11308, 11308, "橙光二", "direct"],
    [11309, 8823, "橙光三", "direct"],
    [11310, 8824, "碧幽一", "direct"],
    [11311, 8825, "碧幽二", "direct"],
    [11312, 8883, "碧幽三", "direct"],
    [7455, 7452, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
  ]),
  ...bindRules(1125, "100-119", "wuming-wind-guard", [
    [2321, 8301, "星穹之力", "direct"],
    [9750, 9700, "青冥", "direct"],
    [9751, 9717, "蓝玉一", "direct"],
    // The dance formation uses WEGO's wumingu-specific skill definition; base duration and damage ratio are WEGO settings.
    [9752, 12216, "蓝玉二", "direct"],
    [9753, 9718, "蓝玉三", "direct"],
    [9754, 9719, "橙光一", "direct"],
    [9755, 9720, "橙光二", "direct"],
    [9756, 9706, "橙光三", "direct"],
    [9757, 12217, "碧幽一", "direct"],
    [9758, 12218, "碧幽二", "direct"],
    [9759, 12219, "碧幽三", "direct"],
    [8354, 8352, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
    [9760, 9710, "紫电一", "direct"],
    [9761, 9711, "紫电二", "direct"],
    [9762, 12220, "紫电三", "direct"],
  ]),
  ...bindRules(1127, "0-99", "wuming-wind-guard", [
    [2322, 8301, "星穹之力", "direct"],
    [9763, 9700, "青冥", "direct"],
    [9764, 9717, "蓝玉一", "direct"],
    // The dance formation uses WEGO's wumingu-specific skill definition; base duration and damage ratio are WEGO settings.
    [9765, 12216, "蓝玉二", "direct"],
    [9766, 9718, "蓝玉三", "direct"],
    [9767, 9719, "橙光一", "direct"],
    [9768, 9772, "橙光二", "direct"],
    [9769, 9706, "橙光三", "direct"],
    [9770, 12217, "碧幽一", "direct"],
    [9771, 12218, "碧幽二", "direct"],
    [9772, 12219, "碧幽三", "direct"],
    [8355, 8352, "星爆", "star-burst", "星爆由 star-burst.ts 与 resolve-round.ts 接管"],
  ]),
  // The nodes below appear only on the 120 and 150 pages; nodes sharing a skill with lower pages are inherited automatically by indexStarRules.
  ...bindRules(1003, "120-149", "tiance-breakthrough", [
    [8539, 8501, "蓝玉一", "direct"],
    [8540, 8502, "蓝玉二", "direct"],
    [8541, 8537, "蓝玉三", "direct"],
    [8545, 8507, "碧幽一", "direct"],
    [8546, 8509, "碧幽二", "direct"],
    [8547, 8543, "碧幽三", "direct"],
    [8550, 11016, "紫电三", "direct"],
    [8551, 8513, "赤霄一", "direct"],
    [8552, 8514, "赤霄二", "direct"],
    [8553, 8532, "赤霄三", "direct"],
  ]),
  ...bindRules(1001, "150+", "tiance-breakthrough", [
    [8501, 8501, "蓝玉一", "direct"],
    [8502, 8502, "蓝玉二", "direct"],
    [8507, 8507, "碧幽一", "direct"],
    [8509, 8509, "碧幽二", "direct"],
    [8512, 11016, "紫电三", "direct"],
    [8513, 8513, "赤霄一", "direct"],
    [8514, 8514, "赤霄二", "direct"],
    [8532, 8532, "赤霄三", "direct"],
    [8530, 8530, "褐晶", "direct"],
  ]),
  ...bindRules(1004, "120-149", "tiance-hidden-edge", [
    [8578, 8573, "蓝玉一", "direct"],
    [8585, 8575, "碧幽二", "direct"],
    [8590, 8526, "赤霄一", "direct"],
    [8591, 8527, "赤霄二", "direct"],
    [8592, 11023, "赤霄三", "direct"],
  ]),
  ...bindRules(1002, "150+", "tiance-hidden-edge", [
    [8534, 8501, "蓝玉一", "direct"],
    [8536, 8575, "碧幽二", "direct"],
    [8526, 8526, "赤霄一", "direct"],
    [8527, 8527, "赤霄二", "direct"],
    [8528, 11023, "赤霄三", "direct"],
    [8531, 8531, "褐晶", "direct"],
  ]),
  ...bindRules(1044, "120-149", "lingxiao-tiangong-thunder-guard", [
    [8952, 8952, "蓝玉一", "direct"],
    [8963, 11477, "紫电三", "direct"],
    [8964, 11483, "赤霄一", "direct"],
    [8965, 8965, "赤霄二", "direct"],
    [8966, 8966, "赤霄三", "direct"],
  ]),
  ...bindRules(1041, "150+", "lingxiao-tiangong-thunder-guard", [
    [8901, 11468, "蓝玉一", "direct"],
    [8912, 11477, "紫电三", "direct"],
    [8913, 8944, "赤霄一", "direct"],
    [8914, 8914, "赤霄二", "direct"],
    [8915, 8915, "赤霄三", "direct"],
    [8916, 11478, "褐晶", "direct"],
  ]),
  ...bindRules(1083, "120-149", "wanshou-cleave", [
    [9356, 9304, "紫电一", "direct"],
    [9357, 9353, "紫电二", "direct"],
    [9360, 9331, "赤霄二", "direct"],
    [9361, 9313, "赤霄三", "direct"],
  ]),
  ...bindRules(1081, "150+", "wanshou-cleave", [
    [9304, 9304, "紫电一", "direct"],
    [9305, 11826, "紫电二", "direct"],
    [9315, 9315, "紫电三", "direct"],
    [9331, 9331, "赤霄二", "direct"],
    [9313, 9313, "赤霄三", "direct"],
    [9316, 9316, "褐晶", "direct"],
  ]),
  ...bindRules(1084, "120-149", "wanshou-rampage", [
    [11805, 9307, "碧幽一", "direct"],
    [11809, 9341, "紫电二", "direct"],
    [11810, 9328, "紫电三", "direct"],
    [11811, 9337, "赤霄一", "direct"],
    [11812, 9330, "赤霄二", "direct"],
    [11813, 9329, "赤霄三", "direct"],
  ]),
  ...bindRules(1082, "150+", "wanshou-rampage", [
    [9307, 9307, "碧幽一", "direct"],
    [9342, 9341, "紫电二", "direct"],
    [9328, 9328, "紫电三", "direct"],
    [9337, 9337, "赤霄一", "direct"],
    [9330, 9330, "赤霄二", "direct"],
    [9329, 9329, "赤霄三", "direct"],
    [9336, 11827, "褐晶", "direct"],
  ]),
  ...bindRules(1034, "120-149", "tianmo-shadow-strike", [
    [8882, 8882, "碧幽二", "direct"],
    [8885, 8885, "紫电二", "direct"],
    [8887, 8887, "赤霄一", "direct"],
    [8888, 8831, "赤霄二", "direct"],
    [8889, 8889, "赤霄三", "direct"],
  ]),
  ...bindRules(1032, "150+", "tianmo-shadow-strike", [
    [8820, 11321, "蓝玉三", "direct"],
    [8825, 11324, "碧幽二", "direct"],
    [8826, 8826, "碧幽三", "direct"],
    [8828, 11323, "紫电二", "direct"],
    [8830, 8830, "赤霄一", "direct"],
    [8831, 8831, "赤霄二", "direct"],
    [8832, 8832, "赤霄三", "direct"],
    [8833, 8833, "褐晶", "direct"],
  ]),
  ...bindRules(1073, "120-149", "zhenyuan-wuzhuang-sword-intent", [
    [9239, 9205, "橙光二", "direct"],
    [9247, 11716, "赤霄一", "direct"],
    [9248, 9213, "赤霄二", "direct"],
    [9249, 11717, "赤霄三", "direct"],
  ]),
  ...bindRules(1071, "150+", "zhenyuan-wuzhuang-sword-intent", [
    [9205, 9205, "橙光二", "direct"],
    [9213, 11716, "赤霄一", "direct"],
    [9214, 9213, "赤霄二", "direct"],
    [9215, 11717, "赤霄三", "direct"],
    [9216, 9216, "褐晶", "direct"],
  ]),
  ...bindRules(1123, "120-149", "wuming-wind-guard", [
    [9747, 9713, "赤霄一", "direct"],
    [9748, 9723, "赤霄二", "direct"],
    [9749, 9724, "赤霄三", "direct"],
  ]),
  ...bindRules(1121, "150+", "wuming-wind-guard", [
    [9713, 9713, "赤霄一", "direct"],
    [9723, 9723, "赤霄二", "direct"],
    [9724, 9724, "赤霄三", "direct"],
    [9725, 9725, "褐晶", "direct"],
  ]),
];

const rulesByTalentId = indexStarRules(rules);

/** Filters by the exact current page, so same-named nodes are not taken from another level page. */
export function starTalentPhysicalRulesFor(
  talentIds: readonly number[],
  pageId?: number,
): StarTalentPhysicalRule[] {
  const result: StarTalentPhysicalRule[] = [];
  for (const talentId of talentIds) {
    for (const rule of rulesByTalentId.get(talentId) ?? []) {
      if (pageId === undefined || pageId === rule.pageId) result.push(rule);
    }
  }
  return result;
}

function sourceDescriptionFor(rule: StarTalentPhysicalRule): string {
  return nativeStarTalentDefinition(rule.nativeTalentId, rule.pageId)?.description ?? "原生节点定义未找到";
}

/** Returns the exact native events this module does not consume directly, for the main resolver to wire up. */
export function unhandledStarTalentPhysicalEffectsFor(
  talentIds: readonly number[],
  pageId?: number,
): StarTalentUnresolvedEffect[] {
  return starTalentPhysicalRulesFor(talentIds, pageId)
    .filter(rule => rule.handling !== "direct")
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

const TIANCE_WAR_MARCH = "sect_tiance_breakthrough_war_march";
const TIANCE_RELENTLESS_STRIKE = "sect_tiance_breakthrough_relentless_strike";
const TIANCE_FIRST_STRIKE = "sect_tiance_breakthrough_first_strike";
const TIANCE_GUARD_RUSH = "sect_tiance_breakthrough_guard_rush";
const TIANCE_HIDDEN_EDGE_WAR_MARCH = "sect_tiance_hidden_edge_war_march";
const TIANCE_HIDDEN_EDGE_FIRST_STRIKE = "sect_tiance_hidden_edge_first_strike";
const TIANCE_HIDDEN_EDGE_STEADY_STEP = "sect_tiance_hidden_edge_steady_step";
const TIANCE_SOUL_SINGLE_PHYSICAL = new Set([
  "soul_tiance_golden-iron-warhorse",
  "soul_tiance_breakthrough",
  "soul_tiance_thousand-mile-charge",
]);
const TIANCE_SOUL_FORMULAS = new Set([
  ...TIANCE_SOUL_SINGLE_PHYSICAL,
  "soul_tiance_blade-shadow",
]);
export const TIANCE_BURST_SKILLS: ReadonlySet<string> = new Set([TIANCE_WAR_MARCH, TIANCE_RELENTLESS_STRIKE, "sect_tiance_breakthrough_1116"]);
const TIANCE_STANCE_SKILLS = new Set([
  "sect_tiance_breakthrough_linebreaker", "sect_tiance_breakthrough_tactical_plan",
  "sect_tiance_hidden_edge_pursuit", "sect_tiance_hidden_edge_stored_force",
]);

/** Tuxi, yunchou weiwo: the attack status granted by the same skill is authoritative. */
export function isTianceStanceSkill(skillId: string | undefined): boolean {
  return TIANCE_STANCE_SKILLS.has(skillId ?? "");
}
export function isTianceStanceStatus(status: StatusInstance): boolean {
  return status.statusId === "attackUp" && isTianceStanceSkill(status.sourceSkillId);
}
const TIANCE_FIRST_OR_GUARD = new Set([TIANCE_FIRST_STRIKE, TIANCE_GUARD_RUSH]);
const TIANCE_HIDDEN_FIRST_OR_GUARD = new Set([TIANCE_HIDDEN_EDGE_FIRST_STRIKE, TIANCE_HIDDEN_EDGE_STEADY_STEP]);

const TIANGONG_THUNDER_CUT = "sect_lingxiao_tiangong_thunder_guard_thunder_cut";
const TIANGONG_THUNDER_SHOCK = "sect_lingxiao_tiangong_thunder_guard_thunder_shock";
const TIANGONG_HEAVEN_DROP = "sect_lingxiao_tiangong_thunder_guard_heaven_drop";
const TIANGONG_RAGE_THUNDER_SLASH = "star_tianwei_rage_thunder_slash";
/** WEGO setting: "leiting zhan damage increase" under [tianwei]; the text gives no amount. */
const TIANWEI_THUNDER_CUT_DAMAGE_BONUS_BPS = 1_000;
/** The text gives no temporary attack for the replacement skill; the WEGO setting is hero level x 1.5. */
export const TIANGONG_RAGE_THUNDER_SLASH_ATTACK_BONUS_PER_LEVEL = 1.5;
const TIANGONG_RAGE_SKILLS = new Set(["rage_unmatched_combo", "rage_mana_break", "rage_mountain_rend"]);

function isTiangongRageThunderAction(abilityId: string): boolean {
  return abilityId === TIANGONG_THUNDER_SHOCK || abilityId === TIANGONG_RAGE_THUNDER_SLASH;
}

const WUZHUANG_SWORD_POINT = "sect_zhenyuan_wuzhuang_sword_intent_sword_point";
const WUZHUANG_SWORD_RAIN = "sect_zhenyuan_wuzhuang_sword_intent_sword_rain";
const WUZHUANG_SMOKE_REVERSAL = "sect_zhenyuan_wuzhuang_sword_intent_smoke_reversal";
const WUZHUANG_JADE_BURNS = "soul_zhenyuan_wuzhuang_jade-burns-together";
/** Star-talent skill xiaoyao jianyi: attacks with tiangang jianqi, so tiangang jianqi nodes also apply. */
export const WUZHUANG_CAREFREE_SWORD = "star_sword_intent_9216";
export const WUZHUANG_SWORD_ATTACKS: ReadonlySet<string> = new Set([WUZHUANG_SWORD_POINT, WUZHUANG_SWORD_RAIN, WUZHUANG_CAREFREE_SWORD]);
/** The four exclusive divine powers the equipment catalog allows on weapons; never guessed dynamically from names or text. */
const WUZHUANG_WEAPON_EXCLUSIVE_TALENTS = new Set([
  "lethal_strike",
  "field_knockback",
  "berserk_strike",
  "splash_damage",
]);

const WANSHOU_CLEAVE_SKY_HUNT = "sect_wanshou_ling_cleave_sky_hunt";
const WANSHOU_CLEAVE_PREDATOR_ROAR = "sect_wanshou_ling_cleave_predator_roar";
const WANSHOU_RAMPAGE_SKY_HUNT = "sect_wanshou_ling_rampage_sky_hunt";
const WANSHOU_RAMPAGE_BEAST_DOMINION = "sect_wanshou_ling_rampage_beast_dominion";
const WANSHOU_RAMPAGE_BEAST_RAGE = "sect_wanshou_ling_rampage_beast_rage";
const WANSHOU_RAMPAGE_BEAST_SURGE = "sect_wanshou_ling_rampage_beast_surge";
const WANSHOU_RAMPAGE_RUSHDOWN = "sect_wanshou_ling_rampage_rushdown";
const WANSHOU_RAMPAGE_STAMPEDE = "sect_wanshou_ling_rampage_stampede";
const WANSHOU_RAMPAGE_BLOOD_SCENT = "sect_wanshou_ling_rampage_blood_scent";

const TIANMO_NIGHT_BLADE = "sect_tianmo_li_shadow_strike_night_blade";
const TIANMO_SHADOW_BACKSTAB = "sect_tianmo_li_shadow_strike_shadow_backstab";
const TIANMO_SHADOW_FAN = "sect_tianmo_li_shadow_strike_shadow_fan";
const TIANMO_SILENT_KILL = "sect_tianmo_li_shadow_strike_silent_kill";
const TIANMO_PHYSICAL_ATTACKS = new Set([
  TIANMO_NIGHT_BLADE,
  TIANMO_SHADOW_BACKSTAB,
  TIANMO_SHADOW_FAN,
  TIANMO_SILENT_KILL,
]);
const TIANMO_DAMAGE_RESULT_SKILLS = new Set([TIANMO_NIGHT_BLADE, TIANMO_SILENT_KILL]);

const WUMING_WIND_CUT = "sect_wuming_gu_wind_guard_wind_cut";
const WUMING_WIND_HARVEST = "sect_wuming_gu_wind_guard_harvest";
/** Yunlong sanxian is granted by a fenghu star-talent node; see starMoves in native-moves.ts. */
export const WUMING_CLOUD_TRIPLE = "star_wind_guard_9724";
const WUMING_WIND_ATTACKS = new Set([WUMING_WIND_CUT, WUMING_WIND_HARVEST]);

function hasStatus(unit: UnitState, statusId: StatusInstance["statusId"]): boolean {
  return unit.statuses.some(status => status.statusId === statusId);
}

function hasWeaponExclusiveTalent(input: StarTalentPhysicalInput, talentId: string): boolean {
  return input.equipmentPassiveIds?.includes(talentId) === true;
}

function hasAnyWeaponExclusiveTalent(input: StarTalentPhysicalInput): boolean {
  return input.equipmentPassiveIds?.some(talentId => WUZHUANG_WEAPON_EXCLUSIVE_TALENTS.has(talentId)) === true;
}

function isPhysical(input: StarTalentPhysicalInput): boolean {
  return input.ability?.tags.includes("physical") === true
    || input.abilityId === "basicAttack"
    || TIANCE_BURST_SKILLS.has(input.abilityId)
    || TIANCE_FIRST_OR_GUARD.has(input.abilityId)
    || TIANCE_HIDDEN_FIRST_OR_GUARD.has(input.abilityId)
    || input.abilityId === TIANCE_HIDDEN_EDGE_WAR_MARCH
    || TIANCE_SOUL_SINGLE_PHYSICAL.has(input.abilityId)
    || input.abilityId === TIANGONG_THUNDER_CUT
    || input.abilityId === TIANGONG_THUNDER_SHOCK
    || input.abilityId === TIANGONG_HEAVEN_DROP
    || input.abilityId === TIANGONG_RAGE_THUNDER_SLASH
    || input.abilityId === WUZHUANG_SWORD_POINT
    || input.abilityId === WUZHUANG_SWORD_RAIN
    || input.abilityId === WUZHUANG_CAREFREE_SWORD
    || input.abilityId === WUZHUANG_SMOKE_REVERSAL
    || input.abilityId === WUZHUANG_JADE_BURNS
    || input.abilityId === WANSHOU_CLEAVE_SKY_HUNT
    || input.abilityId === WANSHOU_CLEAVE_PREDATOR_ROAR
    || input.abilityId === WANSHOU_RAMPAGE_SKY_HUNT
    || input.abilityId === WANSHOU_RAMPAGE_BEAST_DOMINION
    || input.abilityId === WANSHOU_RAMPAGE_BEAST_RAGE
    || input.abilityId === WANSHOU_RAMPAGE_BEAST_SURGE
    || input.abilityId === WANSHOU_RAMPAGE_RUSHDOWN
    || input.abilityId === WANSHOU_RAMPAGE_STAMPEDE
    || input.abilityId === WANSHOU_RAMPAGE_BLOOD_SCENT
    || TIANMO_PHYSICAL_ATTACKS.has(input.abilityId)
    || input.abilityId === WUMING_WIND_CUT
    || input.abilityId === WUMING_WIND_HARVEST
    || TIANGONG_RAGE_SKILLS.has(input.abilityId);
}

function isSinglePhysical(input: StarTalentPhysicalInput): boolean {
  return isPhysical(input) && (
    input.ability?.maximumTargets === 1
    || input.ability === undefined && (
      input.abilityId === "basicAttack"
      || TIANCE_FIRST_OR_GUARD.has(input.abilityId)
      || TIANCE_HIDDEN_FIRST_OR_GUARD.has(input.abilityId)
      || input.abilityId === TIANCE_HIDDEN_EDGE_WAR_MARCH
      || TIANCE_SOUL_SINGLE_PHYSICAL.has(input.abilityId)
      || isTiangongRageThunderAction(input.abilityId)
      || input.abilityId === TIANGONG_HEAVEN_DROP
      || input.abilityId === WUZHUANG_SWORD_POINT
      || input.abilityId === WUZHUANG_SMOKE_REVERSAL
      || input.abilityId === WUZHUANG_JADE_BURNS
      || input.abilityId === WANSHOU_CLEAVE_PREDATOR_ROAR
      || input.abilityId === WANSHOU_RAMPAGE_BEAST_RAGE
      || input.abilityId === WANSHOU_RAMPAGE_BEAST_SURGE
      || input.abilityId === WANSHOU_RAMPAGE_RUSHDOWN
      || input.abilityId === WANSHOU_RAMPAGE_BLOOD_SCENT
      || TIANMO_NIGHT_BLADE === input.abilityId
      || TIANMO_SHADOW_BACKSTAB === input.abilityId
      || TIANMO_SILENT_KILL === input.abilityId
      || input.abilityId === WUMING_WIND_HARVEST
    )
  );
}

function targetIsHero(target: UnitState | undefined): boolean {
  return target?.kind === "hero";
}

function targetIsSummon(target: UnitState | undefined): boolean {
  return target?.kind === "summon";
}

function poisonStatuses(target: UnitState | undefined): Extract<StatusInstance, { statusId: "poison" }>[] {
  return target?.statuses.filter((status): status is Extract<StatusInstance, { statusId: "poison" }> => (
    status.statusId === "poison"
  )) ?? [];
}

function plantPoisonCount(target: UnitState | undefined): number {
  return poisonStatuses(target).filter(status => status.poisonKind === "plant").length;
}

function currentHpBps(unit: UnitState): number {
  if (unit.baseStats.maxHp <= 0) return 0;
  return Math.floor(unit.hp * 10_000 / unit.baseStats.maxHp);
}

function levelOf(unit: UnitState): number {
  return unit.level ?? 0;
}

/** Jianyi star force: gaining shengsheng buxi gives at least 5 layers, at most 7. */
export const LIFE_BREATH_STAR_FORCE_STACKS = 5;
export const LIFE_BREATH_STAR_FORCE_MAX_STACKS = 7;

/** The unit's effective shengsheng buxi layers; a hero with jianyi star force holds one merged entry. */
export function lifeBreathLayers(unit: Pick<UnitState, "statuses">): number {
  return unit.statuses.reduce((layers, status) => (
    status.statusId === "lifeBreath" ? Math.max(layers, status.stacks) : layers
  ), 0);
}

function addChance(
  chances: StarTalentPhysicalChance[],
  input: StarTalentPhysicalInput,
  rule: StarTalentPhysicalRule,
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

function emptyStats(): StarTalentPhysicalStats {
  return {
    physicalAttackFlat: 0,
    physicalHitRateBonusBps: 0,
    physicalDodgeRateBonusBps: 0,
    skillDodgeRateBonusBps: 0,
    physicalCriticalChanceBonusBps: 0,
    magicCriticalChanceBonusBps: 0,
    sealResistanceBonusBps: 0,
    sealHitPenaltyBps: 0,
    negativeStatusDurationReductionRounds: 0,
  };
}

function emptyAbilityChanges(): StarTalentPhysicalAbilityChanges {
  return { mpCostDelta: 0, rageCostDelta: 0, energyCostDelta: 0, additionalTargetCount: 0 };
}

function emptyDamageChanges(): StarTalentPhysicalDamageChanges {
  return {
    attackPowerBonusFlat: 0,
    damageFlat: 0,
    damageBonusBps: 0,
    criticalChanceBonusBps: 0,
    hitRateBonusBps: 0,
    defenseIgnoreBonusBps: 0,
    damageIgnoreReductionBps: 0,
    maxHpDamageBps: 0,
    currentHpDamageBps: 0,
    extraAttackChanceBps: 0,
    berserkChanceBonusBps: 0,
    berserkEffectBonusBps: 0,
    targetPriorityChanceBps: 0,
    splashChanceBonusBps: 0,
    knockbackChanceBonusBps: 0,
    spellComboChanceBps: 0,
  };
}

/**
 * Computes only the values and action results of the selected physical nodes.
 * Target selection, summon frenzy and star burst are still consumed explicitly by the caller; the dedicated
 * stack fields of 8977/8987 are saved by the resolve-round post-processor and passed back to this function by the caller.
 */
/** Anxi biyou 2: when our side has only 1 tianmo disciple, yingshan's energy requirement is -1. */
export function shadowFlashEnergyCost(baseCost: number, actor: UnitState, units: readonly UnitState[]): number {
  const solo = units.filter(unit => unit.kind === "hero" && unit.side === actor.side && unit.sectId === "tianmo_li").length === 1;
  return solo && starTalentPhysicalRulesFor(actor.starTalentIds ?? [], actor.starTalentPageId)
    .some(rule => starTalentEffectId(rule.nativeTalentId) === 8825) ? Math.max(0, baseCost - 1) : baseCost;
}

export function evaluateStarTalentPhysical(input: StarTalentPhysicalInput): StarTalentPhysicalEvaluation {
  const talentIds = input.talentIds ?? input.actor.starTalentIds ?? [];
  const pageId = input.pageId ?? input.actor.starTalentPageId;
  const matchedRules = starTalentPhysicalRulesFor(talentIds, pageId);
  const stats = emptyStats();
  const ability = emptyAbilityChanges();
  const damage = emptyDamageChanges();
  const chances: StarTalentPhysicalChance[] = [];
  let replacement: StarTalentPhysicalReplacement | undefined;
  let entrySetTriggerChanceBps = 0;
  let restSuppressed: boolean | undefined;
  const level = levelOf(input.actor);
  const actorSpeed = input.actorSpeed ?? 0;
  const physical = isPhysical(input);
  const singlePhysical = isSinglePhysical(input);
  const actorHasBeastRage = hasStatus(input.actor, "beastRage");
  const actorHasLifeBreath = hasStatus(input.actor, "lifeBreath");
  const actorLifeBreathLayers = lifeBreathLayers(input.actor);
  const actorHasTianceStance = input.actor.statuses.some(isTianceStanceStatus);
  const starBattle = input.actor.starTalentBattle;
  const round = input.roundNumber;
  const actorHasGoldenIronOrRushing = hasStatus(input.actor, "goldenIron") || hasStatus(input.actor, "rushing");
  const wanshouSkyHuntPetDamageActive = input.wanshouSkyHuntPetDamageActive
    ?? (input.roundNumber !== undefined
      && (input.actor.starTalentBattle?.wanshouSkyHuntPetDamageUntilRound ?? 0) >= input.roundNumber);
  const wanshouBeastRageAftermathActive = input.wanshouBeastRageAftermathActive
    ?? (input.roundNumber !== undefined
      && (input.actor.starTalentBattle?.wanshouBeastRageAftermathUntilRound ?? 0) >= input.roundNumber);

  for (const rule of matchedRules) {
    switch (starTalentEffectId(rule.nativeTalentId)) {
      // Tiance: pojun
      case 1154:
      case 1155:
      case 1157:
      case 1158:
        if (singlePhysical) damage.attackPowerBonusFlat += level * 0.5;
        if (input.abilityId === "basicAttack") damage.hitRateBonusBps += 1_500;
        break;
      case 8554:
      case 8567:
        if (input.isMonsterBattle === true && input.abilityId === TIANCE_WAR_MARCH) damage.criticalChanceBonusBps += 1_000;
        break;
      case 8555:
      case 8568:
        if (TIANCE_FIRST_OR_GUARD.has(input.abilityId)) damage.damageBonusBps += 1_000;
        break;
      case 8556:
      case 8569:
        if (input.abilityId === TIANCE_WAR_MARCH) damage.damageFlat += level * 0.5;
        break;
      case 8558:
      case 8571:
        if (TIANCE_SOUL_SINGLE_PHYSICAL.has(input.abilityId)) damage.damageBonusBps += 1_500;
        break;
      case 8560:
      case 8573:
        if (input.abilityId === TIANCE_WAR_MARCH && input.enemyHeroDownedAtRoundStart === true) {
          damage.criticalChanceBonusBps += 500;
        }
        break;
      case 8561:
        if (TIANCE_SOUL_FORMULAS.has(input.abilityId)) damage.damageBonusBps += 700;
        break;
      case 8574:
        if (TIANCE_SOUL_FORMULAS.has(input.abilityId) && currentHpBps(input.actor) < 3_000) {
          damage.damageBonusBps += 1_000;
        }
        break;
      case 8562:
      case 8575:
        if (input.abilityId === TIANCE_WAR_MARCH && actorHasGoldenIronOrRushing) {
          damage.defenseIgnoreBonusBps += 300;
        }
        break;
      case 8563:
      case 8576:
        if (input.abilityId === "soul_tiance_breakthrough") damage.defenseIgnoreBonusBps += 1_000;
        break;
      case 8564:
        if (TIANCE_BURST_SKILLS.has(input.abilityId)) {
          damage.maxHpDamageBps += 300;
          damage.maxHpDamageCapPerLevel = level * 10;
        }
        break;
      case 8565: {
        if (!TIANCE_BURST_SKILLS.has(input.abilityId)) break;
        const chanceBps = targetIsHero(input.target) ? 7_000 : 3_500;
        damage.damageChanceTriggered = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.damage`, chanceBps);
        if (damage.damageChanceTriggered === true) damage.damageBonusBps += 1_500;
        break;
      }
      case 8539:
      case 8501:
        if (TIANCE_FIRST_OR_GUARD.has(input.abilityId)) damage.damageBonusBps += 1_500;
        break;
      case 8540:
      case 8502:
        if (input.abilityId === TIANCE_WAR_MARCH) damage.damageFlat += level * 0.7;
        break;
      case 8545:
      case 8507:
        if (TIANCE_SOUL_FORMULAS.has(input.abilityId)) damage.damageBonusBps += 1_000;
        break;
      case 8546:
      case 8509:
        if (input.abilityId === TIANCE_WAR_MARCH && actorHasGoldenIronOrRushing) damage.defenseIgnoreBonusBps += 500;
        break;
      case 8547:
        if (hasStatus(input.actor, "battlePlanning")) {
          damage.damageBonusBps += Math.min(1_500, (starBattle?.tianceBattlePlanHits ?? 0) * 300);
        }
        break;
      case 8553:
      case 8532:
        if (physical && actorHasTianceStance) damage.damageBonusBps += 500;
        break;
      case 8530:
        if (TIANCE_BURST_SKILLS.has(input.abilityId)) damage.damageBonusBps += 1_500;
        break;
      case 8566:
        if (input.actor.kind === "hero" && physical) stats.physicalAttackFlat += level * 0.4;
        break;

      // Tiance: cangfeng
      case 8594:
      case 11007:
        if (TIANCE_HIDDEN_FIRST_OR_GUARD.has(input.abilityId)) damage.damageBonusBps += 1_000;
        break;
      case 8598:
      case 11011:
        stats.physicalCriticalChanceBonusBps += new Set(input.actor.statuses.filter(statusIsPositive).map(status => status.statusId)).size * 100;
        break;
      case 8578:
      case 8534:
        if (TIANCE_HIDDEN_FIRST_OR_GUARD.has(input.abilityId)) damage.damageBonusBps += 1_500;
        break;
      case 8585:
      case 8536:
        if (input.abilityId === TIANCE_HIDDEN_EDGE_WAR_MARCH && actorHasGoldenIronOrRushing) {
          damage.defenseIgnoreBonusBps += 500;
        }
        break;
      case 11001:
      case 11014:
        if (input.abilityId === TIANCE_HIDDEN_EDGE_WAR_MARCH && actorHasGoldenIronOrRushing) {
          damage.defenseIgnoreBonusBps += 300;
        }
        break;
      case 11004:
        if (input.actor.kind === "hero" && physical && currentHpBps(input.actor) >= 8_500) {
          damage.damageBonusBps += 2_000;
        }
        break;
      case 11005:
        if (input.actor.kind === "hero" && physical) stats.physicalAttackFlat += level * 0.4;
        break;

      // Lingxiao tiangong: tianwei
      case 1558:
      case 1559:
        stats.physicalDodgeRateBonusBps += 500;
        stats.skillDodgeRateBonusBps += 500;
        break;
      case 8967:
      case 8980:
        if (input.isMonsterBattle === true && (input.abilityId === TIANGONG_THUNDER_CUT || input.abilityId === TIANGONG_THUNDER_SHOCK)) {
          damage.criticalChanceBonusBps += 1_000;
        }
        stats.sealHitPenaltyBps += 1_500;
        break;
      case 8968:
      case 8981:
        if (input.abilityId === TIANGONG_THUNDER_CUT) damage.damageFlat += level * 0.5;
        break;
      case 8952:
      case 8901:
        if (input.abilityId === TIANGONG_THUNDER_CUT) damage.damageFlat += level * 0.7;
        break;
      case 8963:
      case 8912:
        if (input.actor.kind === "hero" && physical) stats.physicalAttackFlat += level * 0.4;
        break;
      case 8964:
      case 8913:
        if (input.target !== undefined && currentHpBps(input.target) >= 7_000) damage.damageBonusBps += 1_000;
        break;
      case 8965:
      case 8914:
        if (input.abilityId !== "" && targetIsNonPlayer(input.target, input.isMonsterBattle)
          && addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.ignore-reduction`, 3_000) === true) {
          damage.damageIgnoreReductionBps += 10_000;
        }
        break;
      case 8966:
        if (input.abilityId === TIANGONG_THUNDER_CUT && starBattle?.tiangongThunderCutCharged === true) {
          damage.damageBonusBps += 2_000;
        }
        break;
      case 8916:
        if (round !== undefined && (starBattle?.tiangongTianweiUntilRound ?? 0) >= round) {
          damage.damageBonusBps += 2_000;
          if (input.abilityId === TIANGONG_THUNDER_CUT) {
            damage.damageBonusBps += TIANWEI_THUNDER_CUT_DAMAGE_BONUS_BPS;
            damage.criticalChanceBonusBps += 700;
          }
        }
        break;
      case 8970:
      case 8983:
        if (input.atBattleStart === true) entrySetTriggerChanceBps += 8_000;
        break;
      case 8971:
      case 8984:
        if ((input.friendlyOutputSectCount ?? 0) >= 3) {
          stats.physicalCriticalChanceBonusBps += 500;
          stats.magicCriticalChanceBonusBps += 500;
          stats.sealResistanceBonusBps += 500;
        }
        break;
      case 8972:
      case 8985:
        if (TIANGONG_RAGE_SKILLS.has(input.abilityId)) ability.rageCostDelta -= 10;
        break;
      case 8973:
      case 8986:
        if (isTiangongRageThunderAction(input.abilityId)) {
          const doubledByReplacement = input.abilityId === TIANGONG_RAGE_THUNDER_SLASH;
          const chanceBps = doubledByReplacement ? 2_400 : 1_200;
          const cooldownActive = input.tianweiThunderSpellComboCooldownUntilRound !== undefined
            && input.roundNumber !== undefined
            && input.tianweiThunderSpellComboCooldownUntilRound >= input.roundNumber;
          damage.spellComboChanceBps += chanceBps;
          damage.spellComboCooldownRounds = 5;
          if (!cooldownActive) {
            damage.spellComboTriggered = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.spell-combo`, chanceBps);
          }
        }
        break;
      case 8974:
        if (input.abilityId === TIANGONG_THUNDER_CUT && targetIsNonPlayer(input.target, input.isMonsterBattle)) damage.damageBonusBps += 1_500;
        break;
      case 8975:
      case 8988:
        if (input.isCritical === true) {
          // Zidian 3's replacement skill "receives the nulei star-talent effects, doubled", so biyou 2's
          // extra crit damage also doubles from 50% to 100%.
          damage.damageBonusBps += input.abilityId === TIANGONG_RAGE_THUNDER_SLASH
            ? 10_000
            : 5_000;
        }
        break;
      case 8976:
      case 8989:
        if (isTiangongRageThunderAction(input.abilityId)) {
          const doubledByReplacement = input.abilityId === TIANGONG_RAGE_THUNDER_SLASH;
          damage.currentHpDamageBps += doubledByReplacement ? 1_000 : 500;
          damage.maxHpDamageCapPerLevel = level * (doubledByReplacement ? 20 : 10);
        }
        break;
      case 8977:
        if (input.abilityId === TIANGONG_THUNDER_CUT) {
          // Reads only the stacks active in this damage phase; use count is consumed separately by 8987's extra-target rule.
          const stacks = Math.min(3, Math.max(0, input.tianweiThunderStrikeDamageStacks ?? 0));
          damage.damageBonusBps += stacks * 700;
        }
        break;
      case 8987:
        if (input.abilityId === TIANGONG_THUNDER_CUT && (input.tianweiThunderStrikeUseCount ?? 0) >= 3) {
          damage.damageBonusBps += 1_500;
          ability.additionalTargetCount += 2;
        }
        break;
      case 8979:
        if (input.abilityId === TIANGONG_HEAVEN_DROP) {
          replacement = { abilityId: TIANGONG_RAGE_THUNDER_SLASH, energyCost: 7 };
        }
        if (input.abilityId === TIANGONG_RAGE_THUNDER_SLASH) {
          damage.attackPowerBonusFlat += level * TIANGONG_RAGE_THUNDER_SLASH_ATTACK_BONUS_PER_LEVEL;
          damage.damageBonusBps += Math.max(0, input.tianweiRageThunderSlashDamageStacks ?? 0) * 500;
        }
        break;

      // Zhenyuan wuzhuang: jianyi
      case 1760:
      case 1761:
        stats.negativeStatusDurationReductionRounds = Math.max(stats.negativeStatusDurationReductionRounds, 1);
        stats.negativeStatusDurationMinimumRounds = 2;
        // Each shengsheng buxi layer: tiangang jianqi and chuanyun zhan +5% damage. Layer changes are settled after the action.
        if (WUZHUANG_SWORD_ATTACKS.has(input.abilityId)) damage.damageBonusBps += actorLifeBreathLayers * 500;
        break;
      case 9250:
      case 9263:
        if (input.isMonsterBattle === true && input.abilityId === WUZHUANG_SWORD_POINT) {
          damage.criticalChanceBonusBps += 1_000;
          ability.minimumHpBpsOverride = 3_000;
        }
        stats.sealHitPenaltyBps += 1_500;
        break;
      case 9251:
      case 9264:
        if (WUZHUANG_SWORD_ATTACKS.has(input.abilityId) && targetIsNonPlayer(input.target, input.isMonsterBattle)) damage.damageFlat += level * 0.7;
        break;
      case 9254:
      case 9267:
        if (WUZHUANG_SWORD_ATTACKS.has(input.abilityId)) damage.damageFlat += input.actor.rage * 1.2;
        break;
      case 9255:
        if (input.abilityId === WUZHUANG_SWORD_POINT && actorHasLifeBreath) damage.attackPowerBonusFlat += level;
        break;
      case 9268:
        if (input.abilityId === WUZHUANG_SWORD_POINT) {
          damage.extraAttackChanceBps += 1_500;
          const chanceBps = 1_500
            + (actorHasLifeBreath && matchedRules.some((matchedRule) => starTalentEffectId(matchedRule.nativeTalentId) === 9272) ? 500 : 0);
          damage.extraAttackTriggered = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.extra-attack`, chanceBps);
        }
        break;
      case 9257:
      case 9270:
        if (actorHasLifeBreath && (input.abilityId === WUZHUANG_SWORD_POINT || input.abilityId === WUZHUANG_JADE_BURNS)) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.ignore-reduction`, 5_000);
          damage.damageIgnoreReductionTriggered = success;
          if (success === true) damage.damageIgnoreReductionBps += actorLifeBreathLayers * 1_000 + 1_500;
        }
        break;
      case 9260:
        if (input.abilityId === WUZHUANG_SWORD_POINT) {
          damage.extraAttackChanceBps += 2_000;
          damage.extraAttackTriggered = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.extra-attack`, 2_000);
        }
        break;
      case 9261:
        if (WUZHUANG_SWORD_ATTACKS.has(input.abilityId)) {
          damage.damageBonusBps += actorLifeBreathLayers * (targetIsSummon(input.target) ? 500 : 300);
        }
        break;
      case 9262:
        // The trigger chance applies to every action; the damage result bonus applies only to tiangong jianqi and chuanyun zhan.
        if (input.abilityId !== "" && hasAnyWeaponExclusiveTalent(input)) {
          if (WUZHUANG_SWORD_ATTACKS.has(input.abilityId)) damage.damageBonusBps += 500;
          // Crit and frenzy already have consumers in WEGO; knockback has no leave-field event.
          if (hasWeaponExclusiveTalent(input, "lethal_strike")) {
            stats.physicalCriticalChanceBonusBps += 500;
          }
          if (hasWeaponExclusiveTalent(input, "berserk_strike")) {
            damage.berserkChanceBonusBps += 500;
          }
          if (hasWeaponExclusiveTalent(input, "splash_damage")) {
            damage.splashChanceBonusBps += 500;
          }
          if (hasWeaponExclusiveTalent(input, "field_knockback")) {
            // The text gives only an extra 5% for weapon knockback; the target filter and base 10% chance reuse WEGO's beast-art intimidate constraint.
            damage.knockbackChanceBonusBps += 500;
          }
        }
        break;
      case 9272:
        if (input.abilityId === WUZHUANG_SWORD_POINT && actorHasLifeBreath) {
          damage.attackPowerBonusFlat += level;
          // Biyou 3 only raises chengguang 2's trigger rate; without chengguang 2 it cannot create an extra attack from nothing.
          if (matchedRules.some((matchedRule) => starTalentEffectId(matchedRule.nativeTalentId) === 9268)) {
            damage.extraAttackChanceBps += 500;
          }
        }
        break;
      case 9247:
      case 9213:
        if (input.abilityId === WUZHUANG_SWORD_POINT && input.actor.statuses.some(isStarMoonStatus)) {
          damage.damageBonusBps += 1_000;
        }
        break;
      case 9248:
      case 9214:
        if (input.abilityId === WUZHUANG_SWORD_POINT && actorHasLifeBreath) damage.attackPowerBonusFlat += level * 1.5;
        break;
      case 9216: {
        if (input.abilityId !== WUZHUANG_CAREFREE_SWORD || !actorHasLifeBreath) break;
        // The damage path caps the summed reduction ignore at 100%.
        damage.damageBonusBps += 4_000 + actorLifeBreathLayers * 2_000;
        if (addChance(chances, input, rule, "star-talent.9216.own-ignore-reduction", 5_000) === true) {
          damage.damageIgnoreReductionBps += 3_000;
        }
        if (addChance(chances, input, rule, "star-talent.9216.layer-ignore-reduction",
          Math.min(10_000, actorLifeBreathLayers * 2_000)) === true) {
          damage.damageIgnoreReductionBps += actorLifeBreathLayers * 1_500;
        }
        break;
      }
      case 9258:
      case 9271:
        break;

      // Wanshou ling: changkong
      case 9362:
      case 9375:
        if (input.isMonsterBattle === true && input.abilityId === WANSHOU_CLEAVE_SKY_HUNT) {
          damage.criticalChanceBonusBps += 1_500;
        }
        break;
      case 9363:
      case 9376:
        if (physical && hasStatus(input.actor, "beastForm")) damage.attackPowerBonusFlat += level * 0.2;
        break;
      case 9366:
      case 9379:
        if (input.abilityId === WANSHOU_CLEAVE_SKY_HUNT) damage.attackPowerBonusFlat += level;
        break;
      case 9367:
      case 9380: {
        if (input.abilityId !== WANSHOU_CLEAVE_SKY_HUNT) break;
        damage.targetPriorityKind = "summon";
        damage.targetPriorityChanceBps += 5_000;
        damage.targetPriorityTriggered = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.pet-priority`, 5_000);
        if (damage.targetPriorityTriggered === true && targetIsSummon(input.target)) damage.damageBonusBps += 1_500;
        break;
      }
      case 9368:
      case 9381:
        if (input.abilityId === WANSHOU_CLEAVE_SKY_HUNT) {
          damage.damageBonusBps += targetIsHero(input.target) ? 500 : 1_500;
        }
        break;
      case 9372:
        if (input.abilityId === WANSHOU_CLEAVE_SKY_HUNT) {
          damage.damageBonusBps += Math.min(3, Math.max(0, input.skyHuntDefeatStacks ?? 0)) * 1_000;
        }
        break;
      case 9373:
        if (input.abilityId === WANSHOU_CLEAVE_SKY_HUNT) {
          damage.damageBonusBps += Math.max(0, input.targetCount ?? 0) * 700;
        }
        break;
      case 9374:
        if (input.abilityId === WANSHOU_CLEAVE_SKY_HUNT
          && targetIsSummon(input.target)
          && wanshouSkyHuntPetDamageActive) {
          damage.damageBonusBps += 1_500;
        }
        break;

      case 9361:
      case 9313:
        if (input.abilityId === WANSHOU_CLEAVE_SKY_HUNT && input.ownSummonActive === true) {
          damage.damageBonusBps += round !== undefined && (starBattle?.wanshouSummonedUntilRound ?? 0) >= round ? 2_000 : 1_000;
        }
        break;

      // Wanshou ling: nushou. The nushou path has its own flying-strike ID and must not reuse the changkong skill ID.
      case 9385:
      case 11814:
        if (input.isMonsterBattle === true && input.abilityId === WANSHOU_RAMPAGE_SKY_HUNT) {
          damage.berserkChanceBonusBps += 1_000;
        }
        break;
      case 9389:
      case 11818:
        if (input.abilityId === WANSHOU_RAMPAGE_SKY_HUNT) damage.attackPowerBonusFlat += level;
        break;
      case 9390:
      case 11819: {
        if (input.abilityId !== WANSHOU_RAMPAGE_SKY_HUNT) break;
        damage.targetPriorityKind = "summon";
        damage.targetPriorityChanceBps += 5_000;
        damage.targetPriorityTriggered = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.pet-priority`, 5_000);
        if (damage.targetPriorityTriggered === true && targetIsSummon(input.target)) damage.damageBonusBps += 1_500;
        break;
      }
      case 9391:
      case 11820:
        if (input.abilityId === WANSHOU_RAMPAGE_SKY_HUNT) {
          damage.damageBonusBps += targetIsHero(input.target) ? 500 : 1_500;
        }
        break;
      case 9394:
        if (input.abilityId === WANSHOU_RAMPAGE_RUSHDOWN && actorHasBeastRage && input.targetWasDefeated === false) {
          const success = addChance(chances, input, rule, `star-talent.${rule.nativeTalentId}.suppress-resting`, 5_000);
          if (success !== undefined) restSuppressed = success;
        }
        break;
      case 11821:
        if (input.abilityId === WANSHOU_RAMPAGE_RUSHDOWN && actorHasBeastRage && input.targetWasDefeated === false) {
          restSuppressed = true;
        }
        break;
      case 9395:
        if (input.abilityId === WANSHOU_RAMPAGE_SKY_HUNT && actorHasBeastRage) damage.berserkChanceBonusBps += 500;
        break;
      case 11822:
        if (input.abilityId === WANSHOU_RAMPAGE_SKY_HUNT && actorHasBeastRage) damage.damageBonusBps += 500;
        break;
      case 11813:
      case 9329:
        if (round !== undefined && starBattle?.wanshouRageUnsealedRound === round) damage.damageBonusBps += 2_000;
        break;
      case 9336:
        if (input.abilityId === WANSHOU_RAMPAGE_SKY_HUNT && actorHasBeastRage) {
          damage.damageBonusBps += 1_500;
          damage.berserkChanceBonusBps += 200;
          damage.berserkEffectBonusBps += 200;
        }
        break;
      case 9396:
        if (physical && wanshouBeastRageAftermathActive) {
          damage.damageBonusBps += 1_000;
        }
        break;

      // Tianmo li: anxi. These branches trigger only on actual anxi skill IDs; same-named text must not be generalized to other skills.
      case 8890:
      case 11303:
        if (input.isMonsterBattle === true && TIANMO_DAMAGE_RESULT_SKILLS.has(input.abilityId)) {
          damage.damageBonusBps += 1_000;
        }
        stats.sealHitPenaltyBps += 1_500;
        break;
      case 8894:
      case 11307:
        if (input.abilityId === TIANMO_SILENT_KILL && targetIsSummon(input.target)) {
          damage.damageBonusBps += 2_000;
        }
        break;
      case 8895:
        if (physical) {
          // The text's expression returns a damage value: min(current effective speed x 15%, level x 2).
          damage.damageFlat += Math.min(actorSpeed * 0.15, level * 2);
        }
        break;
      case 11308:
        if (TIANMO_DAMAGE_RESULT_SKILLS.has(input.abilityId)) {
          // Also uses the caller-passed current effective speed; it must not fall back to base speed and override speed statuses.
          damage.attackPowerBonusFlat += Math.min(actorSpeed * 0.03, level * 0.3);
        }
        break;
      case 11300:
        if (input.abilityId === TIANMO_SILENT_KILL && hasStatus(input.actor, "poisonErosion")) damage.damageBonusBps += 3_000;
        break;
      case 8897:
      case 11310:
        if (physical) {
          damage.defenseIgnoreBonusBps += input.actor.statuses.reduce((total, status) => (
            status.statusId === "shadowAssault" ? Math.max(total, status.defenseIgnoreBps) : total
          ), 0);
        }
        break;
      case 11301:
        if (physical && hasStatus(input.actor, "stealthed")) damage.damageBonusBps += 2_000;
        break;
      case 11302: {
        if (TIANMO_DAMAGE_RESULT_SKILLS.has(input.abilityId)) {
          damage.damageBonusBps += plantPoisonCount(input.target) * 500;
        }
        break;
      }

      case 8885:
      case 8828:
        if (physical && input.abilityId.startsWith("sect_tianmo_li_") && hasStatus(input.actor, "stealthed")) {
          damage.damageBonusBps += 2_000;
        }
        break;
      case 8830:
        if (physical && round !== undefined && (starBattle?.tianmoPoisonKillUntilRound ?? 0) >= round) {
          damage.damageBonusBps += 1_500;
        }
        break;
      case 8832:
        if (input.target !== undefined && starBattle?.tianmoMarkedTargetIds?.includes(input.target.id) === true) {
          damage.damageBonusBps += 500;
        }
        break;

      // Wumingu: fenghu
      case 9747:
      case 9713:
        if (input.target?.statuses.some(statusIsPositive) === true) damage.damageBonusBps += 1_500;
        break;
      case 9748:
      case 9723:
        if (round !== undefined && (starBattle?.wumingHarvestKillUntilRound ?? 0) >= round) damage.damageBonusBps += 2_000;
        break;
      case 9749:
      case 9724:
        if (input.abilityId === WUMING_CLOUD_TRIPLE) damage.attackPowerBonusFlat += level;
        break;
      case 9750:
      case 9763:
        if (input.isMonsterBattle === true && WUMING_WIND_ATTACKS.has(input.abilityId)) {
          damage.criticalChanceBonusBps += 1_500;
        }
        break;
      case 9753:
      case 9766:
        if (WUMING_WIND_ATTACKS.has(input.abilityId)) damage.damageFlat += level * 0.7;
        break;
      case 9761:
        if (WUMING_WIND_ATTACKS.has(input.abilityId) && (targetIsSummon(input.target) || input.targetHasActed === false)) {
          damage.damageBonusBps += 1_500;
        }
        break;
      case 9762:
        if (input.actor.kind === "hero" && physical) stats.physicalAttackFlat += level * 0.4;
        break;
      default:
        break;
    }
  }

  // When the caller provides no explicit probability source, keep the probability metadata but do not assume it triggered.
  if (restSuppressed !== undefined) ability.suppressResting = restSuppressed;

  return {
    rules: matchedRules,
    stats,
    ability,
    damage,
    ...(replacement === undefined ? {} : { replacement }),
    entrySetTriggerChanceBps,
    ...(restSuppressed === undefined ? {} : { restSuppressed }),
    chances,
    unhandled: unhandledStarTalentPhysicalEffectsFor(talentIds, pageId),
  };
}
