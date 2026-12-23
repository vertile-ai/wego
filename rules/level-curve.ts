import type { BaseStats } from "./types";
import { CURVE_REFERENCE_LEVEL, MAX_LEVEL, MIN_LEVEL } from "./world/experience-curve";

/**
 * Shared level curve: monster stat = full-level (119) template value from the game mode x curve(level).
 * The curve is fitted to observed stat panels of fully built players at levels 0 to 119. It starts at level 0 and equals 1 at max level:
 * HP and speed grow quadratically, attack and defense are close to linear.
 * Game modes only set max-level values (by star, floor and so on); this module converts them to every level.
 */
export const LEVEL_CURVES = {
  hp: [0.05686, 0.0033583, 0.000038381],
  attack: [0.06949, 0.0074395, 0.0000031926],
  defense: [0.07192, 0.0071906, 0.0000051127],
  speed: [0.09231, 0.0043443, 0.000027591],
} as const satisfies Record<string, readonly [number, number, number]>;

export type LevelCurveStat = keyof typeof LEVEL_CURVES;

function rawCurve(stat: LevelCurveStat, level: number): number {
  const [constant, linear, quadratic] = LEVEL_CURVES[stat];
  return constant + linear * level + quadratic * level * level;
}

/** Curve value: 1 at level 119; above 119 it extends along the same curve. Levels may be fractional and are clamped to the 0..max level range. */
export function levelCurve(stat: LevelCurveStat, level: number): number {
  const clamped = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, level));
  return rawCurve(stat, clamped) / rawCurve(stat, CURVE_REFERENCE_LEVEL);
}

/** Scales a max-level stat panel to the given level. MP follows the HP curve; magic attack and magic defense follow the attack and defense curves; other stats are unchanged. */
export function scaleStatsToLevel(stats: BaseStats, level: number): BaseStats {
  const scale = (value: number, stat: LevelCurveStat, minimum: number) => Math.max(minimum, Math.round(value * levelCurve(stat, level)));
  return {
    ...stats,
    maxHp: scale(stats.maxHp, "hp", 1),
    maxMp: scale(stats.maxMp, "hp", 0),
    physicalAttack: scale(stats.physicalAttack, "attack", 1),
    magicAttack: scale(stats.magicAttack, "attack", 0),
    physicalDefense: scale(stats.physicalDefense, "defense", 0),
    magicDefense: scale(stats.magicDefense, "defense", 0),
    speed: scale(stats.speed, "speed", 1),
  };
}
