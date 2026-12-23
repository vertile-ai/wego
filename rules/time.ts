import { BASIS_POINTS, npcPhysicalDodge, npcPhysicalHit } from "./rules";
import type { BattleTime, BaseStats, EarthlyBranch } from "./types";

export const NIGHT_ATTRIBUTE_MULTIPLIER_BPS = 9_000;
export const DEFAULT_BATTLE_TIME: BattleTime = { branch: "wu", isNight: false };

const branches: EarthlyBranch[] = [
  "zi", "chou", "yin", "mao", "chen", "si", "wu", "wei", "shen", "you", "xu", "hai",
];

export function battleTimeFromTimestamp(timestampMs: number): BattleTime {
  // Take the timestamp modulo thirty minutes directly. Clients can compute the same value, because it ignores the server time zone.
  const elapsedMs = ((timestampMs % 1_800_000) + 1_800_000) % 1_800_000;
  const branchIndex = Math.floor(elapsedMs / 150_000);
  return {
    branch: branches[branchIndex],
    isNight: branchIndex < 3 || branchIndex >= 9,
  };
}

/** Physical hit (value): at night it is scaled to 90% like other attributes; non-player units without a stat panel use a level-based value. */
export function physicalHitAt(stats: BaseStats, level: number, time: BattleTime): number {
  const hit = stats.physicalHit ?? npcPhysicalHit(level);
  return time.isNight ? scaleForNight(hit) : hit;
}

export function physicalDodgeAt(stats: BaseStats, level: number, time: BattleTime): number {
  const dodge = stats.physicalDodge ?? npcPhysicalDodge(level);
  return time.isNight ? scaleForNight(dodge) : dodge;
}

export function defenseAt(stats: BaseStats, kind: "physical" | "magic", time: BattleTime): number {
  const defense = kind === "physical" ? stats.physicalDefense : stats.magicDefense;
  return kind === "physical" && time.isNight ? scaleForNight(defense) : defense;
}

export function physicalDamageMultiplierAt(time: BattleTime): number {
  return time.isNight ? NIGHT_ATTRIBUTE_MULTIPLIER_BPS : BASIS_POINTS;
}

function scaleForNight(value: number): number {
  return Math.floor(value * NIGHT_ATTRIBUTE_MULTIPLIER_BPS / BASIS_POINTS);
}
