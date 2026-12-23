import type { FiveVFiveScenarioOptions } from "./scenario";
import type { CompositionId } from "./compositions";
import { scaleStatsToLevel } from "./level-curve";
import { buildPanlongEnemyUnits } from "./panlong";
import { createSingleFloorScenario, type TowerScenario } from "./tower";
import type { UnitState } from "./types";
import { CURVE_REFERENCE_LEVEL } from "./world/experience-curve";
import { getWorldBossConfig } from "./config-loader";

/**
 * World boss Luohou: one real HP pool shared by the whole server. Boss and minion stats are
 * converted from the max-level template to the team level (average level of the fielded heroes)
 * along the shared level curve. Each of our units' damage to the boss is scaled up to max-level
 * terms by a multiplier for that unit's own level, so low-level units deal damage on par with
 * max-level ones.
 */

const config = getWorldBossConfig();

export const WORLD_BOSS_DISPLAY_NAME = config.displayName;
/** Boss and minions borrow the six-star lineup of Panlong tower floor 16 (Luohou demon general), using its max-level values as the template. */
const WORLD_BOSS_PANLONG_FLOOR = config.panlongFloor;
const WORLD_BOSS_PANLONG_STAR = config.panlongStar;

/** Team level: average level of the fielded heroes, kept as a fraction, not rounded. */
export function worldBossTeamLevel(heroes: readonly { level: number }[]): number {
  return heroes.reduce((total, hero) => total + hero.level, 0) / heroes.length;
}

/**
 * The damage multiplier is calibrated by measurement: a fully built team fighting a boss of the
 * same level deals raw damage at one level (within about 15%) at every level from 55 up, so it
 * uses 1x; at 54 and below it deals only about 73.5% of the average above 55, so it is raised to
 * 1.36x. Heroes and summons each use their own level, computed per hit.
 */
const LOW_BAND_MAX_LEVEL = config.damageScale.lowBandMaxLevel;
const LOW_BAND_DAMAGE_SCALE_BPS = config.damageScale.lowBandScaleBps;

export function worldBossDamageScaleBps(level: number): number {
  return level <= LOW_BAND_MAX_LEVEL ? LOW_BAND_DAMAGE_SCALE_BPS : config.damageScale.defaultScaleBps;
}

export interface WorldBossScenario extends Omit<TowerScenario, "floor"> {
  /** Boss and minion level: the team level rounded to the nearest integer. */
  level: number;
  bossId: string;
}

/**
 * Boss and minions: skills and mechanics are generated from the rounded level, while stats take
 * the max-level template along the curve at the fractional team level. The boss's HP is the
 * remaining server-wide total and its max HP is that total; ratio-based effects use the boss's
 * normal HP converted along the curve instead.
 */
export function createWorldBossScenario(
  compositionId: CompositionId,
  teamLevel: number,
  totalHp: number,
  remainingHp: number,
  options: FiveVFiveScenarioOptions = {},
): WorldBossScenario {
  const level = Math.round(teamLevel);
  const template = buildPanlongEnemyUnits(WORLD_BOSS_PANLONG_FLOOR, WORLD_BOSS_PANLONG_STAR, CURVE_REFERENCE_LEVEL);
  const units = buildPanlongEnemyUnits(WORLD_BOSS_PANLONG_FLOOR, WORLD_BOSS_PANLONG_STAR, level).map((unit, index) => {
    const baseStats = { ...unit.baseStats, ...scaleStatsToLevel(template[index]!.baseStats, teamLevel),
      physicalHit: unit.baseStats.physicalHit, physicalDodge: unit.baseStats.physicalDodge };
    return { ...unit, baseStats, hp: baseStats.maxHp, mp: baseStats.maxMp } as UnitState;
  });
  const boss = units[0]!;
  units[0] = {
    ...boss,
    label: WORLD_BOSS_DISPLAY_NAME,
    hp: remainingHp,
    baseStats: { ...boss.baseStats, maxHp: totalHp, hpPercentBasis: boss.baseStats.maxHp },
  } as UnitState;
  return { ...createSingleFloorScenario(compositionId, units, options), level, bossId: boss.id };
}
