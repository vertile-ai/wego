import { BALANCE_REFERENCE_LEVEL, CURVE_REFERENCE_LEVEL, MAX_LEVEL } from "./world/experience-curve";
import { SKILL_CURVE_MAX_LEVEL, skillCurveScale, skillLevelForCharacterLevel } from "./skill-level";
import {
  MAX_CULTIVATION_LEVEL,
  ZERO_CULTIVATION,
  type CultivationLevels,
} from "./world/cultivation";
import type { AbilityEffect, BattleState, DamageKind, SideId } from "./types";
import { assertRollBps, BASIS_POINTS } from "../battle/rolls";

export { assertRollBps, BASIS_POINTS };
export const PVP_ENTRY_ENERGY = 3;
export const DEFAULT_CRITICAL_MULTIPLIER_BPS = 20_000;

export const BASE_DODGE_CHANCE_BPS = 500;
export const DODGE_ODDS_DOUBLING_BPS = 2_000;
export const MIN_DODGE_CHANCE_BPS = 50;
export const MAX_DODGE_CHANCE_BPS = 3_000;

/**
 * Spell dodge: hidden base dodge of 5%; hit and dodge bonuses oppose each other, then convert through odds.
 * Inputs are extra bonuses in basis points (2_000 means +20%); output is the final dodge chance in basis points.
 */
export function calculateDodgeChanceBps(hitBonusBps: number, dodgeBonusBps: number): number {
  const odds = BASE_DODGE_CHANCE_BPS / (BASIS_POINTS - BASE_DODGE_CHANCE_BPS)
    * 2 ** ((dodgeBonusBps - hitBonusBps) / DODGE_ODDS_DOUBLING_BPS);
  // Cap the odds first so even huge bonuses land exactly on the chance cap.
  const cappedOdds = Math.min(odds, MAX_DODGE_CHANCE_BPS / (BASIS_POINTS - MAX_DODGE_CHANCE_BPS));
  return Math.max(MIN_DODGE_CHANCE_BPS, Math.round(BASIS_POINTS * cappedOdds / (1 + cappedOdds)));
}

/**
 * Physical hit chance is one S-shaped curve of hit value over dodge value, shared by normal attacks and physical skills, melee or ranged:
 * 1 / (1 + e^(4.2 x (1.31 - hit / dodge))), so hit at 1.31 times dodge lands half. Level never enters; it only matters through the hit
 * and dodge it gives. Fully equipped physical characters: level 99 (hit 4675) lands about 93%, 79%, 60% and 50% of normal attacks on
 * level 99, 119, 129 ascended and 159 tribulated (dodge 2430, 2880, 3314, 3564). Spells do not use it (WEGO setting).
 */
export const PHYSICAL_HIT_CURVE_SLOPE = 4.2;
export const PHYSICAL_HIT_CURVE_MIDPOINT = 1.31;
export const MAX_PHYSICAL_DODGE_CHANCE_BPS = 9_500;
/**
 * Physical skills (actions with a skill id other than normal attacks, including sect skills, special skills, summon and
 * monster skills) carry a hidden hit value by the actor's level: level x 8, added to hit before the curve above. A fully equipped
 * level-99 physical character lands about 98%, 92%, 81% and 72% of skills on level 99, 119, 129 ascended and 159 tribulated.
 * A skill can set skillHitPerLevel to replace 8 (WEGO setting).
 */
export const SKILL_PHYSICAL_HIT_PER_LEVEL = 8;

export function skillPhysicalHitBonus(level: number, perLevel = SKILL_PHYSICAL_HIT_PER_LEVEL): number {
  return perLevel * Math.max(0, level);
}

/**
 * Sect skill level a player is expected to have at a character level, used to scale monster dodge. Sects open at level 15 and their
 * skills start at 0, so it is 0 before that and catches up with the cap (level + 10) at level 40 (WEGO setting).
 */
export function standardSectSkillLevel(level: number): number {
  return Math.max(0, Math.min(level + 10, 2 * (level - 15)));
}

/**
 * Non-player units without hit and dodge panels: dodge is 20 x level + 10, less before level 30 while players have few sect skill levels;
 * hit is 52 x level + 325.
 * Hit rose by 10 x (level + 10), the same as sect passives give a character, so these units hit characters about as often as before (WEGO setting).
 */
export function npcPhysicalHit(level: number): number {
  return 52 * level + 325;
}

export function npcPhysicalDodge(level: number): number {
  return 10 * level + 10 + 10 * Math.min(level, standardSectSkillLevel(level));
}

/**
 * Physical dodge: first convert the ratio of hit value to dodge value into a dodge rate, then add or subtract percentage bonuses as percentage points.
 * hitBonusBps / dodgeBonusBps total percentage sources from equipment, skills, statuses and so on; 2_000 means 20 percentage points.
 */
export function calculatePhysicalDodgeChanceBps(hit: number, dodge: number, hitBonusBps: number, dodgeBonusBps: number): number {
  const fromValues = BASIS_POINTS / (1 + Math.exp(PHYSICAL_HIT_CURVE_SLOPE * (hit / Math.max(1, dodge) - PHYSICAL_HIT_CURVE_MIDPOINT)));
  return Math.round(Math.min(MAX_PHYSICAL_DODGE_CHANCE_BPS, Math.max(MIN_DODGE_CHANCE_BPS, fromValues + dodgeBonusBps - hitBonusBps)));
}

export interface CombatRulesConfig {
  damageFormula: {
    /** Fraction of the skill term kept at level 0; 1 at full level. */
    skillTermMinimumRatioBps: number;
    physicalFloorBps: number;
    /** Group attack coefficient (split coefficient): 1 - target count x step, not below floor; shared by spells, physical and fixed damage. */
    splitStepBps: number;
    splitFloorBps: number;
    /** Range of the continuous damage result variance: +/- resultVarianceBps. */
    resultVarianceBps: number;
  };
  healing: {
    minimumMultiplierBps: number;
  };
  seal: {
    minimumChanceBps: number;
    maximumChanceBps: number;
    defaultChanceBps: number;
  };
  summon: {
    divineBlessingChanceBps: number;
  };
  damageModifiers: {
    advancedJudgmentMultiplierBps: number;
    summonBaneBonusBps: number;
  };
  /**
   * Damage: per level of cultivation difference, 2% multiplicative plus 5 flat; a negative difference reduces damage symmetrically.
   * Seals: 2 percentage points per level of difference between attack-magic and magic-resist cultivation, with no flat term.
   */
  cultivation: {
    maximumLevel: number;
    multiplierBpsPerLevel: number;
    flatPerLevel: number;
  };
}

export const DEFAULT_DIVINE_BLESSING_CHANCE_BPS = 2_500;

/**
 * Tunable entry point for all current battle formulas. Defaults keep the existing V1 behavior; callers can pass a full
 * config for a rule set so version and balance tweaks are not scattered through the resolver.
 */
export const DEFAULT_COMBAT_RULES: CombatRulesConfig = {
  damageFormula: {
    skillTermMinimumRatioBps: 3_000,
    physicalFloorBps: 1_000,
    splitStepBps: 1_000,
    splitFloorBps: 5_000,
    resultVarianceBps: 1_000,
  },
  healing: {
    minimumMultiplierBps: 0,
  },
  seal: {
    minimumChanceBps: 0,
    maximumChanceBps: 9_000,
    defaultChanceBps: 5_000,
  },
  summon: {
    divineBlessingChanceBps: DEFAULT_DIVINE_BLESSING_CHANCE_BPS,
  },
  damageModifiers: {
    advancedJudgmentMultiplierBps: 14_000,
    summonBaneBonusBps: 1_500,
  },
  cultivation: {
    maximumLevel: MAX_CULTIVATION_LEVEL,
    multiplierBpsPerLevel: 200,
    flatPerLevel: 5,
  },
};

export const SEAL_MIN_CHANCE_BPS = DEFAULT_COMBAT_RULES.seal.minimumChanceBps;
export const SEAL_MAX_CHANCE_BPS = DEFAULT_COMBAT_RULES.seal.maximumChanceBps;
export const DEFAULT_SEAL_CHANCE_BPS = DEFAULT_COMBAT_RULES.seal.defaultChanceBps;

type MultiHit = Extract<AbilityEffect, { kind: "multiDamage" }>;
export interface StrikeScale {
  attackBps: number;
  resultBps: number;
}

export function multiHitCount(effect: MultiHit, skillLevel: number): number {
  return effect.hitsBySkillLevel?.reduce((best, row) =>
    skillLevel >= row.skillLevel ? Math.max(best, row.hits) : best, effect.hits) ?? effect.hits;
}

// Shenwu PC four-strike measurements. Attack scaling precedes defense subtraction.
const WAR_MARCH: StrikeScale[] = [
  { attackBps: 9_000, resultBps: 5_000 },
  { attackBps: 9_000, resultBps: 6_000 },
  { attackBps: 10_000, resultBps: 9_000 },
  { attackBps: 11_000, resultBps: 10_000 },
];

export function strikeScale(effect: MultiHit, index: number, pvpBeastRounds = 0): StrikeScale | undefined {
  if (effect.strikeProfile === "warMarch") return WAR_MARCH[index];
  if (effect.strikeProfile !== "frenzy") return undefined;
  // WEGO estimates. The published PvP penalty starts at three remaining rounds.
  const decay = BASIS_POINTS - index * 1_000;
  const penalty = 0.9 ** Math.max(0, pvpBeastRounds - 2);
  return { attackBps: BASIS_POINTS, resultBps: Math.round(decay * penalty) };
}

export interface DamageCalculationInput {
  abilityId?: string;
  panelPhysicalAttack?: number;
  strike?: StrikeScale;
  kind: "physical" | "magic";
  attack: number;
  defense: number;
  /** Skill term at full level; the effective value scales with the caster's level. */
  basePower: number;
  /** Caster level; defaults to full level. */
  level?: number;
  /** Caster's sect skill level; defaults to character level + 10. */
  skillLevel?: number;
  /** Number of targets actually resolved in this action, for the group attack coefficient. */
  targetCount?: number;
}

export interface DamageCalculation {
  /** Skill term after level scaling. */
  skillTerm: number;
  /** Damage force: attack term + skill term - defense term; spells apply the group attack coefficient here. */
  damageForce: number;
  /** Group attack coefficient. */
  splitBps: number;
  /** Value before entering the "damage effect" chain. */
  preVarianceAmount: number;
  /** Same as preVarianceAmount; the field name is kept for existing callers. */
  amount: number;
}

export function fixedDamageMultiplier(
  battle: Pick<BattleState, "mode" | "ordinaryPvePlayerSide">, source: SideId, target: SideId,
): number {
  return battle.mode === "pve" && battle.ordinaryPvePlayerSide === source && source !== target ? 2 : 1;
}

/** Skill term of fixed-damage skills (before the group coefficient): FWJ-style skills use skill level, older skills use the character level curve. */
export function fixedDamageSkillTerm(
  effect: { basePower?: number; perSkillLevel?: number },
  level: number,
  rules: CombatRulesConfig = DEFAULT_COMBAT_RULES,
  skillLevel?: number,
): number {
  const resolvedSkillLevel = skillLevel ?? skillLevelForCharacterLevel(level);
  if (effect.perSkillLevel !== undefined) {
    // Full value is the per-level coefficient x 129, then grows along the shared quadratic curve.
    return skillCurveScale(Math.floor(effect.perSkillLevel * SKILL_CURVE_MAX_LEVEL), resolvedSkillLevel);
  }
  if (effect.basePower === undefined) {
    throw new Error("固定伤害效果需要 basePower 或 perSkillLevel。");
  }
  return skillTermAt(effect.basePower, level, rules, resolvedSkillLevel);
}

/**
 * Skill term: the full value is the old character-level line at level 119 (base power x (30% + 70% x 119 / 99)),
 * then it grows along the shared quadratic curve of sect skill level.
 */
export function skillTermAt(
  basePower: number,
  level: number,
  rules: CombatRulesConfig = DEFAULT_COMBAT_RULES,
  skillLevel: number = skillLevelForCharacterLevel(Math.min(MAX_LEVEL, Math.max(0, Math.floor(level)))),
): number {
  const minimumRatioBps = rules.damageFormula.skillTermMinimumRatioBps;
  const fullRatioBps = minimumRatioBps
    + Math.floor((BASIS_POINTS - minimumRatioBps) * CURVE_REFERENCE_LEVEL / BALANCE_REFERENCE_LEVEL);
  return skillCurveScale(Math.round(basePower * fullRatioBps / BASIS_POINTS), skillLevel);
}

/**
 * Group attack coefficient (the reference game's split coefficient): 1 for a single target; hitting n targets gives
 * 1 - 0.1n, not below 0.5, i.e. 0.8 for 2, 0.7 for 3, 0.6 for 4, and 0.5 from 5. Shared by spells, physical and fixed damage.
 * It multiplies each target's own "attack - that target's defense" result; it is not total damage divided by target count.
 */
export function groupAttackCoefficientBps(
  targetCount: number,
  rules: CombatRulesConfig = DEFAULT_COMBAT_RULES,
): number {
  if (targetCount <= 1) {
    return BASIS_POINTS;
  }
  const { splitStepBps, splitFloorBps } = rules.damageFormula;
  return Math.max(splitFloorBps, BASIS_POINTS - targetCount * splitStepBps);
}

/**
 * Damage result variance: picks an integer percentage uniformly in [minimumBps, maximumBps] as a multiplier; the result rounds up, at least 1.
 */
export function applyResultVariance(
  amount: number,
  rollBps: number,
  minimumBps: number,
  maximumBps: number,
): { amount: number; varianceBps: number } {
  assertRollBps(rollBps);
  const minimumPercent = Math.ceil(minimumBps / 100);
  const percentCount = Math.floor(maximumBps / 100) - minimumPercent + 1;
  const percent = minimumPercent + Math.floor(rollBps * percentCount / BASIS_POINTS);
  return {
    // Fully prevented damage stays at 0.
    amount: amount <= 0 ? 0 : Math.max(1, Math.ceil(amount * percent / 100)),
    varianceBps: percent * 100,
  };
}

export interface HealingCalculationInput {
  basePower: number;
  healingPowerBps: number;
  healingReceivedBps: number;
}

export interface SealChanceInput {
  /** Base skill hit chance: the hit chance when the caster's sect skill level equals the target's level. */
  baseChanceBps: number;
  /** Caster's sect skill level. */
  skillLevel: number;
  /** Target level, which is the target's seal resistance level. */
  targetLevel: number;
  /** Percentage bonuses from seal hit, cultivation difference and statuses, added directly to the level-curve result. */
  sealHitBps: number;
  /** Percentage seal resistance bonus, subtracted directly from the level-curve result. */
  sealResistanceBps: number;
}

// Historical Shenwu PC pet measurements use pet level and panel attack.
// Only ordinary spells and their variants share a curve. Keep distinct special effects downstream.
function spellTerms(input: DamageCalculationInput, level: number, skill: number, count: number, splitBps: number) {
  const attackShare = (input.panelPhysicalAttack ?? 0) / 8;
  const petSplit = count === 2 ? 8_500 : splitBps;
  switch (input.abilityId) {
    case "summon_blaze":
    case "summon_water_attack":
    case "summon_earth_attack":
    case "summon_thunder_strike":
    case "summon_puppet_chase":
    case "summon_shadow_raid":
    case "summon_thunder_shadows":
    case "summon_thunder_flash":
    case "summon_blazing_heart":
    case "summon_binding_curse":
      return { skillTerm: 2.2 * level + attackShare + 20, splitBps };
    case "summon_flying_blossom": {
      // The gain per level rises by 0.2 every ten levels.
      const blocks = Math.floor(level / 10);
      return { skillTerm: 55 + 2.2 * level + blocks * (blocks - 1) + 0.2 * blocks * (level % 10) + attackShare, splitBps };
    }
    // River Upheaval uses the stronger area curve as an estimate before its weakness penalty.
    case "summon_river_upheaval":
    case "summon_thunder_swift":
      return { skillTerm: 2 * level + attackShare + 30, splitBps: petSplit };
    case "summon_thunder_nine_heavens":
    case "summon_red_lotus_fire":
    case "summon_landslide":
    case "summon_surging_waves":
    case "summon_wind_sweeps_clouds":
    case "summon_rain_ward":
    case "summon_fallen_heaven":
    case "summon_double_thunder":
      return { skillTerm: 1.5 * level + attackShare + 30, splitBps: petSplit };
    // XYQ PC measurements fill the missing sect curves. Weapon contribution is already in spell attack.
    case "sect_donghai_longgong_tidal_wave_rising_tide":
    case "sect_donghai_longgong_deep_current_tidal_barrage":
      return { skillTerm: skill ** 2 / 145 + 1.4 * skill + 35, splitBps };
    case "sect_donghai_longgong_tidal_wave_stormfront":
    case "sect_donghai_longgong_deep_current_swift_dragon":
      return { skillTerm: skill ** 2 / 120 + 1.5 * skill + 55, splitBps };
    case "sect_mowang_shan_eruption_ember_lance":
    case "sect_mowang_shan_red_flame_flame_pierce":
      return { skillTerm: skill ** 2 / 100 + 2.3 * skill + 50, splitBps };
    case "sect_mowang_shan_eruption_flying_sand":
    case "sect_mowang_shan_red_flame_flying_sand":
    case "sect_mowang_shan_eruption_ashfall":
      return { skillTerm: skill ** 2 / 120 + 1.5 * skill + 30, splitBps: Math.max(6_000, splitBps) };
  }
}

// "Temporarily raises attack" adds level * 1.5 attack before defense, once, with no separate skill power.
// Public material: Desperate Strike is (attack - defense + level * 1.5) * result. Earlier Shenwu tests of the same
// skill fit an additive term of 107 to 137 for pet levels 86 to 115. Thunder Shock tests (980 normal, 1160 skill)
// also fit level * 1.5. Applying the same term to other skills with this wording is an estimate.
// Other physical skills with basePower 0 deal normal attack damage times their result. Earlier Shenwu tests cover
// Thunder Slash, Heavenly Sword Qi, Double Combo and the 70% skills; the remaining summon skills are estimates.
const TEMPORARY_ATTACK_ABILITIES = new Set([
  "summon_frightening_sword",
  "summon_charging_assault",
  "summon_sacred_tree_descent",
  "summon_desperate_strike",
  "summon_dragon_spear",
  "summon_holy_sword",
  "summon_roaring_wind_break",
  "summon_moonlight_judgment",
  "summon_wind_devour",
  "summon_war_truce",
  "summon_stone_shatter",
  "summon_primal_break",
  "summon_cloud_climb",
  "summon_nupo_jiuxiao",
  "summon_serpent_shadow_assault",
  "sect_lingxiao_tiangong_thunder_guard_earth_shock",
]);

/** Resolve one hit before cultivation, critical rolls and result variance. */
export function calculateDamage(
  input: DamageCalculationInput,
  rules: CombatRulesConfig = DEFAULT_COMBAT_RULES,
): DamageCalculation {
  const formula = rules.damageFormula;
  const targetCount = Math.max(1, Math.floor(input.targetCount ?? 1));
  const level = input.level ?? BALANCE_REFERENCE_LEVEL;
  const skillLevel = input.skillLevel ?? skillLevelForCharacterLevel(Math.min(MAX_LEVEL, level));
  const split = input.kind === "magic" && targetCount === 2 && input.abilityId?.startsWith("sect_donghai_longgong_")
    ? 8_500
    // summon_sword_qi_burst, observed: a normal attack deals 1574 to the target, three targets take 1026 and 1050, about 65%;
    // one target equals a normal attack and two targets take 80%.
    : input.abilityId === "summon_sword_qi_burst" && targetCount >= 3
      ? 6_500
      : groupAttackCoefficientBps(targetCount, rules);
  const spell = input.kind === "magic" ? spellTerms(input, level, skillLevel, targetCount, split) : undefined;
  const skillTerm = spell?.skillTerm
    ?? (input.kind === "physical" && TEMPORARY_ATTACK_ABILITIES.has(input.abilityId ?? "")
      ? Math.floor(level * 1.5)
      : skillTermAt(input.basePower, level, rules, skillLevel));
  const splitBps = spell?.splitBps ?? split;
  const attack = Math.floor(input.attack * (input.strike?.attackBps ?? BASIS_POINTS) / BASIS_POINTS);
  const difference = attack + skillTerm - Math.floor(input.defense);
  // Borrow only the 10% physical floor, retaining Shenwu's slope above the threshold.
  const force = input.kind === "physical"
    ? Math.max(attack * formula.physicalFloorBps / BASIS_POINTS, difference)
    : difference;
  const rawForce = Math.floor(force * (input.strike?.resultBps ?? BASIS_POINTS) / BASIS_POINTS * splitBps / BASIS_POINTS);
  const damageForce = Math.max(1, rawForce);

  return {
    skillTerm,
    damageForce,
    splitBps,
    preVarianceAmount: damageForce,
    amount: damageForce,
  };
}

/**
 * Converts healing power into a ratio modifier. 1_000 means a 10% caster or target healing bonus;
 * zero keeps the skill's base healing unchanged.
 */
export function calculateHealing(
  input: HealingCalculationInput,
  rules: CombatRulesConfig = DEFAULT_COMBAT_RULES,
): number {
  assertNonNegativeInteger("basePower", input.basePower);
  assertInteger("healingPowerBps", input.healingPowerBps);
  assertInteger("healingReceivedBps", input.healingReceivedBps);

  const multiplierBps = Math.max(
    rules.healing.minimumMultiplierBps,
    BASIS_POINTS + input.healingPowerBps + input.healingReceivedBps,
  );
  return Math.max(0, Math.floor(input.basePower * multiplierBps / BASIS_POINTS));
}

/**
 * Seal level curve: multiplier on the base hit chance from the difference d between skill level and target level.
 * For d >= 0, +2% per level (a 50% double-seal base becomes 60% at d=10);
 * for d < 0, an extra 0.15% x d^2 is subtracted, so one or two levels barely matter and 20 levels drops it to 0.
 * Both pieces have the same slope at d=0, so the curve is smooth.
 */
export function sealLevelFactorBps(levelDelta: number): number {
  const d = Math.trunc(levelDelta);
  return d >= 0
    ? BASIS_POINTS + 200 * d
    : Math.max(0, BASIS_POINTS + 200 * d - 15 * d * d);
}

export function calculateSealChance(
  input: SealChanceInput,
  rules: CombatRulesConfig = DEFAULT_COMBAT_RULES,
): number {
  assertInteger("baseChanceBps", input.baseChanceBps);
  assertInteger("sealHitBps", input.sealHitBps);
  assertInteger("sealResistanceBps", input.sealResistanceBps);

  const factorBps = sealLevelFactorBps(input.skillLevel - input.targetLevel);
  const levelChanceBps = Math.floor(input.baseChanceBps * factorBps / BASIS_POINTS);
  return clamp(
    levelChanceBps + input.sealHitBps - input.sealResistanceBps,
    rules.seal.minimumChanceBps,
    rules.seal.maximumChanceBps,
  );
}

export interface CultivationDamageAdjustment {
  /** Attacker cultivation level - defender's matching cultivation level, clamped to +/- maximumLevel. */
  delta: number;
  /** Multiplier term; 10_000 means no cultivation difference. */
  multiplierBps: number;
  /** Flat term, may be negative. */
  flatBonus: number;
}

/**
 * Cultivation difference: physical compares "attack cultivation - defense cultivation", spells compare "attack-magic cultivation - magic-resist cultivation".
 * Missing attacker cultivation data counts as 0, so units without cultivation keep their original damage.
 */
export function cultivationAdjustmentFor(
  kind: "physical" | "magic",
  attacker: CultivationLevels | undefined,
  defender: CultivationLevels | undefined,
  rules: CombatRulesConfig = DEFAULT_COMBAT_RULES,
): CultivationDamageAdjustment {
  const { maximumLevel, multiplierBpsPerLevel, flatPerLevel } = rules.cultivation;
  const source = attacker ?? ZERO_CULTIVATION;
  const target = defender ?? ZERO_CULTIVATION;
  const raw = kind === "physical"
    ? source.attack - target.defense
    : source.attack - target.magicDefense;
  const delta = clamp(Math.round(raw), -maximumLevel, maximumLevel);
  return {
    delta,
    multiplierBps: BASIS_POINTS + delta * multiplierBpsPerLevel,
    flatBonus: delta * flatPerLevel,
  };
}

/** Scales the hit before result bonuses. The signed flat term is added later, before crits, so a crit multiplies it too. */
export function scaleCultivationDamage(amount: number, adjustment: CultivationDamageAdjustment): number {
  return amount > 0 ? Math.max(1, Math.floor(amount * adjustment.multiplierBps / BASIS_POINTS)) : 0;
}

export function addCultivationFlat(amount: number, adjustment?: CultivationDamageAdjustment): number {
  return amount > 0 && adjustment?.flatBonus ? Math.max(1, amount + adjustment.flatBonus) : amount;
}

export function applyCultivationDamage(amount: number, adjustment: CultivationDamageAdjustment): number {
  return addCultivationFlat(scaleCultivationDamage(amount, adjustment), adjustment);
}

function assertInteger(name: string, value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error(`${name} 必须是整数。`);
  }
}

function assertNonNegativeInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} 必须是非负整数。`);
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
