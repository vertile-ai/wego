import type { AbilityDefinition, ReviveLevelFactor, StatusInstance } from "./types";
import { BALANCE_REFERENCE_LEVEL, realmSatisfies, type PlayerRealm } from "./world/experience-curve";
import { sectBigSkillSlot } from "./sect-skill-tree";

/** Sect skill level = character level + 10 (129 for a level-119 character). */
export const SKILL_LEVEL_BONUS = 10;

export const LINGJUE_LEVEL = 140;
export const LINGJUE_REQUIREMENTS = { requiredRealm: "ascended", minimumSkillLevel: 145, requiresLingjue: true } as const;

export function hasLearnedSectSkill(
  ability: AbilityDefinition, unit: SkillLevelSource, realm: PlayerRealm, lingjueCompleted: boolean,
): boolean {
  return realmSatisfies(realm, ability.requiredRealm)
    && (!ability.requiresLingjue || (lingjueCompleted && (unit.level ?? 0) >= LINGJUE_LEVEL))
    && meetsAbilitySkillLevel(ability, unit);
}

/** Level at which the skill growth curve reaches its full value: a level-119 character has sect skills at 129, where the curve is at full value. */
export const SKILL_CURVE_MAX_LEVEL = 129;
/** Upper bound for curve lookups: after ascension sect skills reach at most 160; above 129 the same quadratic curve continues. */
const SKILL_CURVE_CLAMP_LEVEL = 160;

/**
 * Shared growth curve for main skills (damage skill entries, fixed damage, sect and Yuhun healing):
 * full value x (1/7 + 6/7 x (skill level / 129)^2). At skill level 0 it is one seventh of full value; at 129 it is full value.
 * The quadratic curve is slow early and fast late; full level keeps the original value. The shape is a WEGO setting. Above 129 it keeps growing by the same formula.
 */
export function skillCurveScale(fullValue: number, skillLevel: number): number {
  const level = Math.min(SKILL_CURVE_CLAMP_LEVEL, Math.max(0, Math.floor(skillLevel)));
  const max2 = SKILL_CURVE_MAX_LEVEL * SKILL_CURVE_MAX_LEVEL;
  return Math.round(fullValue * (max2 + 6 * level * level) / (7 * max2));
}

// Linear estimate for Wuliang group HP only. Injury recovery keeps the shared curve.
export function wuliangGroupHealPower(fullValue: number, skillLevel: number): number {
  const level = Math.min(SKILL_CURVE_CLAMP_LEVEL, Math.max(0, Math.floor(skillLevel)));
  return Math.round(fullValue * level / SKILL_CURVE_MAX_LEVEL);
}

/**
 * Sect and Yuhun revival HP fitted to original-game match videos: X = max(0, skill level - 5), floor(X^2 / 144 + factor x X).
 * Factor 6 reproduces Huihun Ganlu 699/774/928 at skill 109/119/139; factor 5 Wangsheng Zhou and Suoluo Shuang 595/660/794;
 * factor 4 Yangshou Weijin 491/546/602/660 at skill 109/119/129/139 (measured from match videos).
 */
export function reviveHpAtSkillLevel(factor: ReviveLevelFactor, skillLevel: number): number {
  const level = Math.max(0, Math.floor(skillLevel));
  // Secret skill on a spirit: recorded base 158/218/238/258/278 at levels 69/99/109/119/129.
  if (factor === "soul-return") return 2 * (level + SKILL_LEVEL_BONUS);
  const x = Math.max(0, level - 5);
  if (factor === "lingyue" || factor === "lingyue-ascended") {
    // Empirical fit, not a published curve. Revive: 480/596/657 at skill 109/129/139
    // (596 inferred from 696 with +100). The ascended variant shows 791 at 139.
    return Math.floor(Math.max(0, x - 24) ** 2 / 100) + (factor === "lingyue" ? 4 : 5) * x;
  }
  return Math.floor((x * x + 144 * factor * x) / 144);
}

// Separate from the revival. The initial cast healed 208/228/248/268 at skills 109/119/129/139.
export function birthBlessingHeal(skillLevel: number): number {
  return 2 * Math.max(0, Math.floor(skillLevel) - 5);
}

// Match measurements for characters. Neither proc scales with the wearer's HP pool.
export function featherRevivalHp(level: number): number {
  return level * 5;
}

export function necklaceRevivalHp(level: number): number {
  return level * 4 + 100;
}

// Provisional proportional fit. After Deception, repeated lethal hits at skill 139 restored 592.
// Other skill levels have not been isolated in the recordings.
export function deceptionRevivalHp(skillLevel: number): number {
  return Math.floor(skillLevel * 426 / 100);
}

export function skillLevelForCharacterLevel(characterLevel: number): number {
  return characterLevel + SKILL_LEVEL_BONUS;
}

export interface SkillLevelSource {
  level?: number;
  skillLevel?: number;
  /** Player character: levels of the account's seven main skills, read by the slot the move belongs to. */
  sectSkillLevels?: readonly number[];
}

/**
 * A unit's sect skill level. With a move given, a player character reads the level of the main skill that move belongs to.
 * Without a move, or for a non-sect move, it reads the highest of the seven main skills (skillLevel). System units do not
 * have this field and use level + 10.
 */
export function unitSkillLevel(unit: SkillLevelSource, abilityId?: string): number {
  const slot = abilityId === undefined || unit.sectSkillLevels === undefined ? undefined : sectBigSkillSlot(abilityId);
  if (slot !== undefined) return unit.sectSkillLevels![slot] ?? 0;
  return unit.skillLevel ?? skillLevelForCharacterLevel(unit.level ?? 0);
}

/** Duration of a status at the caster's sect skill level; effects without a table keep remainingRounds. */
export function statusRoundsAtSkillLevel(
  effect: { remainingRounds: number; roundsBySkillLevel?: ReadonlyArray<{ skillLevel: number; rounds: number }> },
  skillLevel: number,
): number {
  const reached = effect.roundsBySkillLevel?.filter((row) => skillLevel >= row.skillLevel).at(-1);
  return reached?.rounds ?? effect.remainingRounds;
}

export function meetsAbilitySkillLevel(ability: AbilityDefinition, unit: SkillLevelSource): boolean {
  return ability.minimumSkillLevel === undefined
    || unitSkillLevel(unit.level === undefined && unit.skillLevel === undefined && unit.sectSkillLevels === undefined
      ? { level: BALANCE_REFERENCE_LEVEL } : unit, ability.id) >= ability.minimumSkillLevel;
}

/** [Xingyue] status: Xingyue Poyun and Jianyi Xingqiong share the same source id. */
export const STAR_MOON_SKILL_ID = "sect_zhenyuan_wuzhuang_sword_intent_moonlit_break";
export function isStarMoonStatus(status: StatusInstance): boolean {
  return status.statusId === "attackUp" && status.sourceSkillId === STAR_MOON_SKILL_ID;
}

/** The Xingyue Poyun status is consumed after Chuanyun Zhan or Taiji Jianfa resolves. */
export function hasStarMoonHpBypass(ability: AbilityDefinition, statuses: readonly StatusInstance[]): boolean {
  return ["sect_zhenyuan_wuzhuang_sword_intent_sword_point", "sect_zhenyuan_wuzhuang_sword_intent_rooted_edge"].includes(ability.id)
    && statuses.some(isStarMoonStatus);
}

/** Reference MP cost for multiplier skills: computed for a character at the numeric baseline level 99 (skill level 109), for callers without a level. */
export function referenceMpCost(multiplier: number): number {
  return Math.round(multiplier * skillLevelForCharacterLevel(BALANCE_REFERENCE_LEVEL));
}

/** Yuhun and summons compute the multiplier from unit level; regular sect skills use character level + 10; with no level, the reference MP is used. */
export function abilityMpCost(ability: AbilityDefinition, characterLevel: number | undefined, skillLevel?: number): number {
  if (ability.mpCostMultiplier === undefined || characterLevel === undefined) {
    return ability.mpCost;
  }
  if (ability.soulFormula || ability.id.startsWith("set_")) return Math.round(ability.mpCostMultiplier * characterLevel);
  if (characterLevel <= 0) return ability.mpCost;
  if (ability.summonOnly) return Math.round(ability.mpCostMultiplier * characterLevel);
  return Math.round(ability.mpCostMultiplier * (skillLevel ?? skillLevelForCharacterLevel(characterLevel)));
}
