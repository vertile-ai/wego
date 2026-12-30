import { systemHeroStatsForRoleAtLevel } from "./build";
import { levelCurve, type LevelCurveStat } from "./level-curve";
import { standardSectSkillLevel } from "./rules";
import { CURVE_REFERENCE_LEVEL } from "./world/experience-curve";
import type { SectRole } from "./sects";
import type { BaseStats } from "./types";
import { getPveTierCurvesConfig } from "./config-loader";
import type { PvePresetId } from "../config/units/common.schema";

const curvesConfig = getPveTierCurvesConfig();

/**
 * Monster tier stat curves: the single source of every monster panel in non-player battles.
 *
 * To design a monster, assign one band to each of the eight stats (hit and dodge may be omitted and default to band 3), and the mode supplies the tier:
 *   stat(band, t) = tier-1 value + (tier-99 value - tier-1 value) x S(t)
 *   S(t) = (1 - e^(-(t-1)/tau)) / (1 - e^(-98/tau))
 * S(1) = 0 and S(99) = 1, flattening at higher tiers; the smaller tau, the faster the early rise. The five bands of one stat share one tau,
 * band 1 is highest and band 5 lowest, and the table lists the tier-1 and tier-99 values of these five bands. Bands above 1 (0, -1, ...) extrapolate evenly using the gap
 * between bands 1 and 2, and bands below 5 (6, 7, ...) using the gap between bands 4 and 5.
 * Tier has no cap: past tier 99 the value continues along the tangent at tier 99, rising by the fixed per-tier increment at tier 99.
 * The slow special speed band is the exception and stays at its tier-99 value past tier 99. HP also has a boss special band, shaped like the five HP bands.
 *
 * Band values are panels at level 119; other levels convert through the shared level curve (level-curve.ts).
 * Progression inside a mode, such as stages or floors, is defined separately by each mode on top of the computed panel.
 */
export const PVE_MIN_TIER = 1;
/** Upper anchor of band values; tier can exceed it, see `curveValue`. */
export const PVE_MAX_TIER = 99;
/** Hero level that band values correspond to. */
export const PVE_REFERENCE_LEVEL = CURVE_REFERENCE_LEVEL;

/** Integer band: bands 1-5 have listed values, others extrapolate evenly (see file header). */
export type PveBand = number;
/** Speed also has a slow special band: slower at higher tiers, for the last-to-act monsters that guard corpses. */
export type PveSpeedBand = PveBand | "slow";
/** HP also has a boss special band: much higher than band 1, for Zhenmo main monsters. */
export type PveHpBand = PveBand | "boss";

export interface PveTierCurve {
  tau: number;
  /** [tier-1 value, tier-99 value] of bands 1 to 5. */
  bands: readonly [readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number]];
}

/** Curve anchors per stat; data and the basis of each value live in config/units/pve-tier-curves.yaml. */
export const PVE_TIER_CURVES: Readonly<typeof curvesConfig.curves> = curvesConfig.curves;

export type PveCurveAttribute = keyof typeof PVE_TIER_CURVES;

/** [tier-1 value, tier-99 value] of the slow special band, shaped like the five speed bands; it does not get slower past tier 99. */
export const PVE_SLOW_SPEED: readonly [number, number] = curvesConfig.slowSpeed;

/** [tier-1 value, tier-99 value] (level 119) of the boss special HP band, shaped like the five HP bands. */
export const PVE_BOSS_HP: readonly [number, number] = curvesConfig.bossHp;

/** Hit and dodge use this band (3) when no band is given. */
export const PVE_DEFAULT_HIT_DODGE_BAND: PveBand = curvesConfig.defaultHitDodgeBand;

/** Bands of a monster's eight stats; hit and dodge may be omitted and then use band 3. */
export interface PveMonsterBands {
  maxHp: PveHpBand;
  magicAttack: PveBand;
  physicalAttack: PveBand;
  physicalDefense: PveBand;
  magicDefense: PveBand;
  speed: PveSpeedBand;
  physicalHit?: PveBand;
  physicalDodge?: PveBand;
}

/** Rounds the tier and keeps it at least 1, with no cap. */
export function clampPveTier(tier: number): number {
  if (!Number.isFinite(tier)) return PVE_MIN_TIER;
  return Math.max(PVE_MIN_TIER, Math.floor(tier));
}

function curveValue(tau: number, [start, end]: readonly [number, number], tier: number): number {
  const t = clampPveTier(tier);
  const span = PVE_MAX_TIER - PVE_MIN_TIER;
  const norm = 1 - Math.exp(-span / tau);
  if (t <= PVE_MAX_TIER) return start + (end - start) * (1 - Math.exp(-(t - PVE_MIN_TIER) / tau)) / norm;
  const slopeAtMax = (end - start) * Math.exp(-span / tau) / (tau * norm);
  return end + slopeAtMax * (t - PVE_MAX_TIER);
}

/** Value of one stat band at tier t (level 119), not rounded. */
export function pveTierValue(attribute: PveCurveAttribute, band: PveSpeedBand | PveHpBand, tier: number): number {
  const curve: PveTierCurve = PVE_TIER_CURVES[attribute];
  if (band === "boss") {
    if (attribute !== "maxHp") throw new Error(`只有 maxHp 有首领档位，${attribute} 没有。`);
    return curveValue(curve.tau, PVE_BOSS_HP, tier);
  }
  if (band === "slow") {
    if (attribute !== "speed") throw new Error(`只有 speed 有慢速档位，${attribute} 没有。`);
    return curveValue(curve.tau, PVE_SLOW_SPEED, Math.min(tier, PVE_MAX_TIER));
  }
  return curveValue(curve.tau, bandEndpoints(curve, band), tier);
}

/** Bands 1-5 use the table; above band 1 extrapolate evenly with the gap of bands 1 and 2, below band 5 with the gap of bands 4 and 5. */
function bandEndpoints(curve: PveTierCurve, band: number): readonly [number, number] {
  if (!Number.isInteger(band)) throw new Error(`PVE 档位必须是整数，收到的是 ${band}。`);
  if (band >= 1 && band <= 5) return curve.bands[band - 1]!;
  const [near, next] = band < 1 ? [curve.bands[0], curve.bands[1]] : [curve.bands[4], curve.bands[3]];
  const steps = band < 1 ? 1 - band : band - 5;
  return [near[0] + (near[0] - next[0]) * steps, near[1] + (near[1] - next[1]) * steps];
}

/**
 * The level curve of hit and dodge follows a "standard physical hero": recommended points (all free points in strength), carrying an average weapon of the level.
 *   reference hit(L) = strength x 2 + 30 + 20 x sect + weapon (about 4 x L + 40) = 16 x L + 110 + 20 x sect, sect = standardSectSkillLevel(L)
 *   reference dodge(L) = agility + 10 + 20 x sect = 21 x L + 230, sect = L + 10 (kept at low levels so that monsters can still hit summons)
 * Monster hit scales with the growth of reference dodge, and monster dodge with the growth of reference hit: a monster of the same band and tier
 * has the same dodge rate against a same-level standard physical hero at every level.
 */
export function pveReferenceHeroPhysicalHit(level: number): number {
  const clamped = clampPveLevel(level);
  return 16 * clamped + 110 + 20 * standardSectSkillLevel(clamped);
}

export function pveReferenceHeroPhysicalDodge(level: number): number {
  return 21 * clampPveLevel(level) + 230;
}

function clampPveLevel(level: number): number {
  return Math.min(PVE_REFERENCE_LEVEL, Math.max(1, Math.floor(level)));
}

/** Ratio of hit or dodge at a level to the level-119 band value. */
export function pveHitDodgeLevelRatio(attribute: "physicalHit" | "physicalDodge", level: number): number {
  return attribute === "physicalHit"
    ? pveReferenceHeroPhysicalDodge(level) / pveReferenceHeroPhysicalDodge(PVE_REFERENCE_LEVEL)
    : pveReferenceHeroPhysicalHit(level) / pveReferenceHeroPhysicalHit(PVE_REFERENCE_LEVEL);
}

/**
 * Band set of a monster. The main attack maps to physical or magic attack by combat role: the physical role uses the physical attack band, others use the magic attack band;
 * the other attack is used only for basic attacks and always uses band 5 (`PVE_OFF_ATTACK_BAND`).
 */
export interface PveRoleBands {
  maxHp: PveHpBand;
  attack: PveBand;
  physicalDefense: PveBand;
  magicDefense: PveBand;
  speed: PveSpeedBand;
  /** Physical hit and dodge bands; band 3 when omitted. */
  physicalHit?: PveBand;
  physicalDodge?: PveBand;
}

/** Band of the attack type other than the main attack. */
export const PVE_OFF_ATTACK_BAND: PveBand = curvesConfig.offAttackBand;

/**
 * Role band sets shared by all modes. When a mode gives no bands, hero-like monster bosses use boss, others use their combat role, and summon seats use beast;
 * a single monster may override only some of them.
 */
export const PVE_PRESETS: Readonly<Record<PvePresetId, PveRoleBands>> = curvesConfig.presets;

export type { PvePresetId };

/** Gets the panel from a role band set: the main attack maps to the one matching the combat role. */
export function pveRoleStats(bands: PveRoleBands, tier: number, level: number, role: SectRole): BaseStats {
  const physicalMain = role === "physical";
  return pveMonsterStats({
    maxHp: bands.maxHp,
    magicAttack: physicalMain ? PVE_OFF_ATTACK_BAND : bands.attack,
    physicalAttack: physicalMain ? bands.attack : PVE_OFF_ATTACK_BAND,
    physicalDefense: bands.physicalDefense,
    magicDefense: bands.magicDefense,
    speed: bands.speed,
    ...(bands.physicalHit === undefined ? {} : { physicalHit: bands.physicalHit }),
    ...(bands.physicalDodge === undefined ? {} : { physicalDodge: bands.physicalDodge }),
  }, tier, level, role);
}

/** Maps a mode's own progress (step `step` of `steps`) evenly onto tiers minTier-maxTier, 1-99 by default. */
export function pveTierForStep(step: number, steps: number, minTier = PVE_MIN_TIER, maxTier = PVE_MAX_TIER): number {
  if (steps <= 1) return minTier;
  const clamped = Math.min(steps, Math.max(1, Math.floor(step)));
  return clampPveTier(Math.round(minTier + (clamped - 1) * (maxTier - minTier) / (steps - 1)));
}

/** Hit and dodge use their dedicated level curve. */
function pveHitDodgeStats(
  bands: { physicalHit?: PveBand; physicalDodge?: PveBand },
  tier: number,
  level: number,
): { physicalHit: number; physicalDodge: number } {
  return {
    physicalHit: Math.round(pveTierValue("physicalHit", bands.physicalHit ?? PVE_DEFAULT_HIT_DODGE_BAND, tier)
      * pveHitDodgeLevelRatio("physicalHit", level)),
    physicalDodge: Math.round(pveTierValue("physicalDodge", bands.physicalDodge ?? PVE_DEFAULT_HIT_DODGE_BAND, tier)
      * pveHitDodgeLevelRatio("physicalDodge", level)),
  };
}

/** Shared level curve (level-curve.ts) each curve stat follows when converted to other levels: magic attack and magic defense follow attack and defense. */
const LEVEL_CURVE_STAT: Record<Exclude<PveCurveAttribute, "physicalHit" | "physicalDodge">, LevelCurveStat> = {
  maxHp: "hp", physicalAttack: "attack", magicAttack: "attack", physicalDefense: "defense", magicDefense: "defense", speed: "speed",
};

/**
 * Panel of a monster at tier t and the given level. Band values target the panel of a fully built level-119 player,
 * and other levels convert through the shared level curve (fitted to observed panels of fully built players at each level).
 * MP is not banded; it uses the MP of a same-level, same-role system character, enough to cast skills; hit and dodge use the dedicated level curve above.
 */
export function pveMonsterStats(bands: PveMonsterBands, tier: number, level: number, role: SectRole): BaseStats {
  // Bands far below band 5 extrapolate past zero; a stat never goes negative.
  const value = (attribute: Exclude<PveCurveAttribute, "physicalHit" | "physicalDodge">) => Math.max(0,
    pveTierValue(attribute, bands[attribute], tier) * levelCurve(LEVEL_CURVE_STAT[attribute], level));
  const hitDodge = pveHitDodgeStats(bands, tier, level);
  return {
    maxHp: value("maxHp"),
    maxMp: systemHeroStatsForRoleAtLevel(level, role).maxMp,
    physicalAttack: value("physicalAttack"),
    physicalDefense: value("physicalDefense"),
    magicAttack: value("magicAttack"),
    magicDefense: value("magicDefense"),
    speed: value("speed"),
    physicalHit: hitDodge.physicalHit,
    physicalDodge: hitDodge.physicalDodge,
  };
}
