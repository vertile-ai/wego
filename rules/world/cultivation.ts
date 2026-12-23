/**
 * Levels, experience curve and caps of the three hero and pet cultivations.
 *
 * Attack/magic, defense and magic resistance; attack/magic applies to both physical and magic damage. The battle
 * side only reads levels; how level differences enter the damage chain is decided by the `cultivation` config in
 * `rules/rules.ts`. This file only handles "experience -> level" and "whose cap is what".
 *
 * Cultivation experience comes only from cultivation pills: 150 points each, the same pill for hero and pet
 * cultivation, with no daily limit.
 * Cultivation pills are traded for silver in the trade center at a starting price of 1000; levels are derived from
 * cumulative experience.
 */

import { MIN_LEVEL } from "./experience-curve";
import { PlayerError } from "../../player-error";

export type CultivationTrack = "attack" | "defense" | "magicDefense";

export const CULTIVATION_TRACKS: readonly CultivationTrack[] = [
  "attack",
  "defense",
  "magicDefense",
];

/** Global cultivation level cap. */
export const MAX_CULTIVATION_LEVEL = 30;

/** Level 0 at player level 20; every 5 player levels after that raise the cap of all six cultivations by 1, up to 30. */
export function cultivationMaximumLevelForPlayerLevel(playerLevel: number): number {
  return Math.min(MAX_CULTIVATION_LEVEL, Math.max(0, Math.floor((playerLevel - 20) / 5)));
}

/** Cultivation pill: bag item, each adds 150 cultivation experience. */
export const CULTIVATION_PILL_ITEM_ID = "cultivation_pill";
export const CULTIVATION_PILL_EXPERIENCE = 150;
/** Starting price in the trade center. */
export const CULTIVATION_PILL_PRICE = 1000;

export type CultivationLevels = Record<CultivationTrack, number>;
export type CultivationExperience = Record<CultivationTrack, number>;

export const ZERO_CULTIVATION: CultivationLevels = Object.freeze({
  attack: 0,
  defense: 0,
  magicDefense: 0,
});

export function isCultivationTrack(value: unknown): value is CultivationTrack {
  return typeof value === "string"
    && CULTIVATION_TRACKS.includes(value as CultivationTrack);
}

/** Clamps the three levels to non-negative integers within the cap. */
export function normalizeCultivationLevels(
  input: Partial<CultivationLevels> | undefined,
  maximumLevel: number = MAX_CULTIVATION_LEVEL,
): CultivationLevels {
  const cap = Math.min(MAX_CULTIVATION_LEVEL, Math.max(MIN_LEVEL, Math.floor(maximumLevel)));
  const at = (track: CultivationTrack): number => {
    const value = input?.[track];
    if (!Number.isFinite(value)) {
      return MIN_LEVEL;
    }
    return Math.min(cap, Math.max(MIN_LEVEL, Math.floor(value as number)));
  };
  return {
    attack: at("attack"),
    defense: at("defense"),
    magicDefense: at("magicDefense"),
  };
}

export function emptyCultivationExperience(): CultivationExperience {
  return { attack: 0, defense: 0, magicDefense: 0 };
}

/** Experience for a character cultivation to go from level to level+1; 0 when maxed. */
export function cultivationExperienceForNextLevel(level: number): number {
  return stepAt(level);
}

/** Pet cultivation shares the experience table with hero cultivation. */
export function summonCultivationExperienceForNextLevel(level: number): number {
  return stepAt(level);
}

export interface CultivationProgress {
  level: number;
  experience: number;
  experienceIntoLevel: number;
  /** Total still needed for the next level; 0 at the cap. */
  experienceForNextLevel: number;
}

export function cultivationProgressFromExperience(
  experience: number,
  stepAt: (level: number) => number,
  maximumLevel: number = MAX_CULTIVATION_LEVEL,
): CultivationProgress {
  const cap = Math.min(MAX_CULTIVATION_LEVEL, Math.max(MIN_LEVEL, Math.floor(maximumLevel)));
  const total = Number.isFinite(experience) && experience > 0 ? Math.floor(experience) : 0;
  let remaining = total;
  let level = MIN_LEVEL;
  while (level < cap) {
    const step = stepAt(level);
    if (step <= 0 || remaining < step) {
      break;
    }
    remaining -= step;
    level += 1;
  }
  return {
    level,
    experience: total,
    experienceIntoLevel: level >= cap ? 0 : remaining,
    experienceForNextLevel: level >= cap ? 0 : stepAt(level),
  };
}

/** Total experience to max one line, used to calibrate rewards. */
export function totalCultivationExperience(
  stepAt: (level: number) => number,
  maximumLevel: number = MAX_CULTIVATION_LEVEL,
): number {
  const cap = Math.min(MAX_CULTIVATION_LEVEL, Math.max(MIN_LEVEL, Math.floor(maximumLevel)));
  let total = 0;
  for (let level = MIN_LEVEL; level < cap; level += 1) {
    total += stepAt(level);
  }
  return total;
}

/**
 * Per-level cultivation experience follows the Fantasy Westward Journey cultivation table: level n needs
 * 150 + 60(n-1) + 10(n-1)(n-2) points,
 * i.e. 150, 210, 290, 390, ...; level 20 needs 4710, and levels 1 through 20 total 37200. Shared by hero and pet cultivation.
 */
function stepAt(level: number): number {
  const current = Number.isFinite(level) && level > 0 ? Math.floor(level) : 0;
  if (current >= MAX_CULTIVATION_LEVEL) {
    return 0;
  }
  return 150 + 60 * current + 10 * current * (current - 1);
}

/**
 * Adds experience to one cultivation line from `pills` cultivation pills: validates only, does not deduct pills.
 * The last pill may overshoot the cap and the excess is lost, but a pill that would add nothing cannot be used.
 */
export function cultivationExperienceAfterPills(
  experience: number,
  pills: number,
  levelCap: number,
  experienceForNextLevel: (level: number) => number,
): number {
  if (!Number.isInteger(pills) || pills <= 0) throw new Error("修炼丹数量必须是正整数。");
  const capTotal = totalCultivationExperience(experienceForNextLevel, levelCap);
  const room = capTotal - experience;
  if (room <= 0) throw new PlayerError(`该修炼已达当前玩家等级上限 ${levelCap} 级。`);
  const useful = Math.ceil(room / CULTIVATION_PILL_EXPERIENCE);
  if (pills > useful) throw new PlayerError(`超过当前修炼上限（${levelCap} 级）：这一项最多还能用 ${useful} 颗修炼丹。`);
  return Math.min(capTotal, experience + pills * CULTIVATION_PILL_EXPERIENCE);
}
