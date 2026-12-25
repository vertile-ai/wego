import { systemHeroStatsForRoleAtLevel } from "./build";
import { levelCurve, type LevelCurveStat } from "./level-curve";
import { CURVE_REFERENCE_LEVEL } from "./world/experience-curve";
import type { SectRole } from "./sects";
import type { BaseStats } from "./types";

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

export const PVE_TIER_CURVES = {
  maxHp: { tau: 110, bands: [[12_000, 35_000], [9_750, 28_500], [7_500, 22_000], [5_250, 15_500], [3_000, 9_000]] },
  magicAttack: { tau: 190, bands: [[1_200, 1_600], [1_075, 1_420], [950, 1_240], [825, 1_060], [700, 880]] },
  /** Physical attack is higher than magic attack overall: a standard fully built level-119 team has about 800 more physical defense than magic defense on average, so physical monsters need the same margin to deal similar damage. */
  physicalAttack: { tau: 200, bands: [[2_480, 2_930], [2_285, 2_685], [2_090, 2_440], [1_895, 2_195], [1_700, 1_950]] },
  physicalDefense: { tau: 115, bands: [[1_360, 2_080], [1_180, 1_880], [1_000, 1_680], [820, 1_480], [640, 1_280]] },
  magicDefense: { tau: 150, bands: [[880, 1_400], [820, 1_250], [760, 1_100], [700, 950], [640, 800]] },
  speed: { tau: 200, bands: [[600, 1_000], [560, 925], [520, 850], [480, 775], [440, 700]] },
  /**
   * Physical hit: band 3 at tier 48 roughly equals the hit of a same-level system character, 42 x level + 225; the higher the band (toward 1), the harder to dodge.
   * The original values are multiplied by about 1.46 overall, which roughly halves the dodge rate of heroes and summons against monster basic attacks (WEGO setting).
   */
  physicalHit: { tau: 150, bands: [[5_400, 6_275], [5_100, 5_925], [4_825, 5_550], [4_525, 5_175], [4_225, 4_825]] },
  /**
   * Physical dodge: calibrated on the dodge rate against basic attacks of a fully built level-119 physical hero (hit about 3930); band 1 is hardest to hit.
   * Tier 1 to tier 99: band 1 12% to 16%, band 2 10% to 14%, band 3 8% to 12%, band 4 6% to 10%, band 5 4% to 8%.
   */
  physicalDodge: { tau: 150, bands: [[1_775, 2_100], [1_600, 1_925], [1_425, 1_775], [1_225, 1_600], [975, 1_425]] },
} as const satisfies Record<string, PveTierCurve>;

export type PveCurveAttribute = keyof typeof PVE_TIER_CURVES;

/** [tier-1 value, tier-99 value] of the slow special band, shaped like the five speed bands; it does not get slower past tier 99. */
export const PVE_SLOW_SPEED: readonly [number, number] = [240, 110];

/** [tier-1 value, tier-99 value] (level 119) of the boss special HP band, shaped like the five HP bands (WEGO setting: main monster about 30,000 at tier 1 and 50,000-60,000 at tier 99). */
export const PVE_BOSS_HP: readonly [number, number] = [30_000, 55_000];

/** Hit and dodge use the middle band 3 when no band is given. */
export const PVE_DEFAULT_HIT_DODGE_BAND: PveBand = 3;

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
 * The level curve of hit and dodge follows a "standard physical hero": recommended points (all free points in strength), sect skill level = hero level + 10, carrying an average weapon of the level.
 *   reference hit(L) = strength x 2 + 30 + 10 x sect + weapon (about 4 x L + 40) = 26 x L + 210
 *   reference dodge(L) = agility + 10 + 10 x sect = 11 x L + 130
 * Monster hit scales with the growth of reference dodge, and monster dodge with the growth of reference hit: a monster of the same band and tier
 * has the same dodge rate against a same-level standard physical hero at every level.
 */
export function pveReferenceHeroPhysicalHit(level: number): number {
  return 26 * clampPveLevel(level) + 210;
}

export function pveReferenceHeroPhysicalDodge(level: number): number {
  return 11 * clampPveLevel(level) + 130;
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
export const PVE_OFF_ATTACK_BAND: PveBand = 5;

/**
 * Role band sets shared by all modes. When a mode gives no bands, hero-like monster bosses use boss, others use their combat role, and summon seats use beast;
 * a single monster may override only some of them.
 */
export const PVE_PRESETS = {
  /** Boss: second-highest HP, highest attack, medium defense, fastest speed. */
  boss: { maxHp: 2, attack: 1, physicalDefense: 3, magicDefense: 3, speed: 1, physicalHit: 2, physicalDodge: 2 },
  /** Physical monster: second-highest physical attack, slightly lower defense; high hit, low dodge. */
  physical: { maxHp: 3, attack: 2, physicalDefense: 3, magicDefense: 4, speed: 3, physicalHit: 2, physicalDodge: 4 },
  /** Spell monster: highest magic attack and magic defense, average physical defense. */
  spell: { maxHp: 3, attack: 1, physicalDefense: 4, magicDefense: 1, speed: 3, physicalHit: 4, physicalDodge: 3 },
  /** Seal monster: acts first, medium attack, hard to hit. */
  control: { maxHp: 4, attack: 3, physicalDefense: 3, magicDefense: 2, speed: 1, physicalHit: 3, physicalDodge: 2 },
  /** Support monster: lowish attack, upper-middle defenses, slowish speed. */
  support: { maxHp: 3, attack: 4, physicalDefense: 2, magicDefense: 2, speed: 4, physicalHit: 4, physicalDodge: 3 },
  /** Tank monster: highest HP and physical defense, low attack and magic defense, faster than physical damage dealers. */
  tank: { maxHp: 1, attack: 5, physicalDefense: 1, magicDefense: 5, speed: 2, physicalHit: 4, physicalDodge: 5 },
  /** High-spell-damage slow monster: guards corpses, highest magic attack and magic defense, speed on the slow special band. */
  slowSpell: { maxHp: 3, attack: 1, physicalDefense: 4, magicDefense: 1, speed: "slow", physicalHit: 4, physicalDodge: 3 },
  /** Summon seats and beast followers: about one band lower than hero-like monsters of the same tier on every stat. */
  beast: { maxHp: 4, attack: 3, physicalDefense: 4, magicDefense: 4, speed: 4, physicalHit: 3, physicalDodge: 3 },
} as const satisfies Record<string, PveRoleBands>;

export type PvePresetId = keyof typeof PVE_PRESETS;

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
