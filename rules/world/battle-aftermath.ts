/**
 * What a world battle leaves behind: the cost of a defeat and where the player respawns, and the reward of a won
 * encounter. The game decides which battles count as a defeat, owns the respawn points, grants the amounts and
 * announces them.
 */

import { battleExperienceReward, wildBattleExperienceReward, type BattleExperienceReward } from "./experience-curve";

export interface DefeatPenaltyRules {
  /** At or below this level a defeat costs nothing. */
  penaltyFreeMaxLevel: number;
  /** Share of the carried silver lost, rounded down. */
  silverShare: number;
  /** Share of the current experience lost, rounded down; a defeat never costs a level. */
  experienceShare: number;
}

/** What a defeat costs; null at or below the penalty-free level. */
export function defeatPenalty(
  record: { level: number; silver: number; experience: number }, rules: DefeatPenaltyRules,
): { silverLost: number; experienceLost: number } | null {
  if (record.level <= rules.penaltyFreeMaxLevel) return null;
  return {
    silverLost: Math.floor(record.silver * rules.silverShare),
    experienceLost: Math.floor(record.experience * rules.experienceShare),
  };
}

/** Respawn point after a defeat: the last tier whose `fromLevel` the level reaches. The first tier also covers every lower level. */
export function respawnPoint<P>(level: number, tiers: readonly { fromLevel: number; point: P }[]): P {
  let chosen = tiers[0]!;
  for (const tier of tiers.slice(1)) if (level >= tier.fromLevel) chosen = tier;
  return chosen.point;
}

/** The reward fields of an encounter the game set up. */
export interface EncounterRewardMeta {
  /** Scene level of a wild encounter; the experience then follows the gap between player and scene. */
  sceneLevel?: number;
  experienceMultiplier?: number;
  /** Escorting wild monsters; each adds a plain wild encounter's experience. */
  escortCount?: number;
  /** Fixed silver. */
  silver?: number;
  /** Silver paid as this share of the player experience, in basis points. */
  silverExperienceShareBps?: number;
}

/**
 * Reward of a won encounter: the base experience plus the escorts', all times `multiplier`, which also scales the
 * fixed silver. `silver` and `experienceSilver` are undefined when the encounter pays none of them.
 */
export function encounterVictoryReward(
  meta: EncounterRewardMeta | undefined, playerLevel: number, multiplier: number,
): { reward: BattleExperienceReward; silver?: number; experienceSilver?: number } {
  const baseReward = meta?.sceneLevel !== undefined
    ? wildBattleExperienceReward(meta.sceneLevel, playerLevel, meta.experienceMultiplier)
    : battleExperienceReward(playerLevel, meta?.experienceMultiplier);
  const escortReward = meta?.sceneLevel !== undefined && meta.escortCount
    ? wildBattleExperienceReward(meta.sceneLevel, playerLevel)
    : { playerExperience: 0, summonExperience: 0 };
  const escorts = meta?.escortCount ?? 0;
  const reward = {
    playerExperience: (baseReward.playerExperience + escortReward.playerExperience * escorts) * multiplier,
    summonExperience: (baseReward.summonExperience + escortReward.summonExperience * escorts) * multiplier,
  };
  return {
    reward,
    ...(meta?.silver ? { silver: meta.silver * multiplier } : {}),
    ...(meta?.silverExperienceShareBps ? { experienceSilver: Math.floor(reward.playerExperience * meta.silverExperienceShareBps / 10_000) } : {}),
  };
}
