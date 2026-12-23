/**
 * Player life skills: shared by all characters on the account and trained out of battle.
 *
 * Body strengthening and meditation fold into the character panel; fitness and health cultivation add stamina and
 * vitality caps per level; riding raises mount flying speed.
 * Talisman making is now done by each sect hero's sect skills (`../combat/temporary-enchantment.ts`).
 * Cultivation (`./cultivation.ts`) is a separate battle progression line.
 *
 * All life skills (alchemy and cooking included) share the upgrade curve in `./life-skills.ts`:
 * experience is paid from what the player has accumulated at the current level, plus silver per level crossed.
 * No new currency and no skill books.
 */

import { MAX_LEVEL, MIN_LEVEL } from "./experience-curve";
import { lifeSkillExperienceForNextLevel, lifeSkillSilverForNextLevel } from "./life-skills";

export type SupportSkillId =
  | "body_strengthening"
  | "meditation"
  | "stamina_training"
  | "vitality_training"
  | "riding";

export const SUPPORT_SKILL_IDS: readonly SupportSkillId[] = [
  "body_strengthening",
  "meditation",
  "stamina_training",
  "vitality_training",
  "riding",
];

/** Highest body strengthening level currently open; conditions beyond level 160 are not open yet. */
export const MAX_SUPPORT_SKILL_LEVEL = 120;
/** Meditation cap = hero level + 10 (level 109 for a level-99 hero). */
export const MEDITATION_LEVEL_LEAD = 10;
/** Cap of body strengthening, fitness and health cultivation = player level + 20, further limited by each skill's hard cap. */
export const LIFE_SKILL_LEVEL_LEAD = 20;
/** Hard cap of fitness, health cultivation and riding; each level of the first two adds 50 to the stamina or vitality cap. */
export const MAX_ENERGY_SKILL_LEVEL = 140;
/** When playerLevel is omitted, treat the hero as max level. */
export function supportSkillMaximumLevel(skillId: SupportSkillId, playerLevel: number = MAX_LEVEL): number {
  const level = Math.max(0, Math.floor(playerLevel));
  if (skillId === "meditation") return level + MEDITATION_LEVEL_LEAD;
  const hardCap = skillId === "body_strengthening" ? MAX_SUPPORT_SKILL_LEVEL : MAX_ENERGY_SKILL_LEVEL;
  return Math.min(level + LIFE_SKILL_LEVEL_LEAD, hardCap);
}

export type SupportSkillLevels = Record<SupportSkillId, number>;
export type SupportSkillExperience = Record<SupportSkillId, number>;

export const ZERO_SUPPORT_SKILLS: SupportSkillLevels = Object.freeze({
  body_strengthening: 0,
  meditation: 0,
  stamina_training: 0,
  vitality_training: 0,
  riding: 0,
});

export interface SupportSkillDefinition {
  id: SupportSkillId;
  referenceName: string;
  description: string;
  /** Percentage bonus per level (bps), applied to the panel after equipment. */
  percentBpsPerLevel?: Partial<Record<"maxHp", number>>;
  /** Fixed max mana per level. */
  maxMpPerLevel?: number;
}

export const supportSkillList: readonly SupportSkillDefinition[] = [
  {
    id: "body_strengthening",
    referenceName: "强身术",
    description: "提高气血上限。",
    percentBpsPerLevel: { maxHp: 100 },
  },
  {
    id: "meditation",
    referenceName: "冥想",
    description: "提高魔法上限。",
    maxMpPerLevel: 22,
  },
  {
    id: "stamina_training",
    referenceName: "健身术",
    description: "每级提高体力上限50点；体力用于打造装备。",
  },
  {
    id: "vitality_training",
    referenceName: "养生之道",
    description: "每级提高活力上限50点；活力用于打符、炼药和烹饪。",
  },
  {
    id: "riding",
    referenceName: "骑术",
    description: "每级提高飞行速度0.25%。",
  },
];

/** Flying on a mount is 50% faster than walking. */
export const FLIGHT_SPEED_BPS = 15_000;
/** Each riding level raises flying speed by another 0.25%. */
export const RIDING_FLIGHT_SPEED_BPS_PER_LEVEL = 25;

/** Flying speed relative to walking speed in basis points: 50% faster base, multiplied by the riding bonus. */
export function flightSpeedBps(levels: Partial<SupportSkillLevels> | undefined): number {
  const riding = Number.isFinite(levels?.riding) ? Math.max(0, Math.floor(levels!.riding!)) : 0;
  return Math.round(FLIGHT_SPEED_BPS * (10_000 + riding * RIDING_FLIGHT_SPEED_BPS_PER_LEVEL) / 10_000);
}

const skillById = new Map(supportSkillList.map((skill) => [skill.id, skill]));

export function getSupportSkill(skillId: string): SupportSkillDefinition | undefined {
  return skillById.get(skillId as SupportSkillId);
}

export function isSupportSkillId(value: unknown): value is SupportSkillId {
  return typeof value === "string" && skillById.has(value as SupportSkillId);
}

export function emptySupportSkillExperience(): SupportSkillExperience {
  return { ...ZERO_SUPPORT_SKILLS };
}

/** Clamps each level within its currently open cap. */
export function normalizeSupportSkillLevels(
  input: Partial<SupportSkillLevels> | undefined,
  playerLevel: number = MAX_LEVEL,
): SupportSkillLevels {
  return Object.fromEntries(SUPPORT_SKILL_IDS.map((skillId) => {
    const value = input?.[skillId];
    const level = Number.isFinite(value)
      ? Math.min(supportSkillMaximumLevel(skillId, playerLevel), Math.max(MIN_LEVEL, Math.floor(value as number)))
      : MIN_LEVEL;
    return [skillId, level];
  })) as SupportSkillLevels;
}

/** Player experience to go from level to level+1; 0 when maxed. */
export function supportSkillExperienceForNextLevel(
  level: number,
  skillId: SupportSkillId,
  playerLevel: number = MAX_LEVEL,
): number {
  const current = Number.isFinite(level) && level > 0 ? Math.floor(level) : 0;
  if (current >= supportSkillMaximumLevel(skillId, playerLevel)) {
    return 0;
  }
  return lifeSkillExperienceForNextLevel(current);
}

export interface SupportSkillProgress {
  level: number;
  experience: number;
  experienceIntoLevel: number;
  /** Total still needed for the next level; 0 at the cap. */
  experienceForNextLevel: number;
}

export function supportSkillProgressFromExperience(
  experience: number,
  skillId: SupportSkillId,
  playerLevel: number = MAX_LEVEL,
): SupportSkillProgress {
  const total = Number.isFinite(experience) && experience > 0 ? Math.floor(experience) : 0;
  let remaining = total;
  let level = MIN_LEVEL;
  const maximumLevel = supportSkillMaximumLevel(skillId, playerLevel);
  while (level < maximumLevel) {
    const step = supportSkillExperienceForNextLevel(level, skillId, playerLevel);
    if (step <= 0 || remaining < step) {
      break;
    }
    remaining -= step;
    level += 1;
  }
  const capped = level >= maximumLevel;
  return {
    level,
    experience: total,
    experienceIntoLevel: capped ? 0 : remaining,
    experienceForNextLevel: capped ? 0 : supportSkillExperienceForNextLevel(level, skillId, playerLevel),
  };
}

/** Total experience to max one skill from the starting level, used to calibrate rewards and block excess investment. */
export function totalSupportSkillExperience(skillId: SupportSkillId, playerLevel: number = MAX_LEVEL): number {
  let total = 0;
  for (let level = MIN_LEVEL; level < supportSkillMaximumLevel(skillId, playerLevel); level += 1) {
    total += supportSkillExperienceForNextLevel(level, skillId, playerLevel);
  }
  return total;
}

/** Fixed max mana from meditation; the caller's level is already capped by hero level. */
export function supportSkillMaxMp(levels: Partial<SupportSkillLevels> | undefined): number {
  const level = Number.isFinite(levels?.meditation) ? Math.max(0, Math.floor(levels!.meditation!)) : 0;
  return level * (getSupportSkill("meditation")!.maxMpPerLevel ?? 0);
}

/** Body strengthening adds 1% per level, 120% in total at the current level 120. */
export function supportSkillMultipliersBps(
  levels: Partial<SupportSkillLevels> | undefined,
): Partial<Record<"maxHp", number>> {
  const normalized = normalizeSupportSkillLevels(levels);
  const bps: Partial<Record<"maxHp", number>> = {};
  for (const skill of supportSkillList) {
    const level = normalized[skill.id];
    if (level <= 0) continue;
    for (const [stat, amount] of Object.entries(skill.percentBpsPerLevel ?? {}) as Array<["maxHp", number]>) {
      bps[stat] = (bps[stat] ?? 0) + amount * level;
    }
  }
  return bps;
}

/** Silver to go from level to level+1; 0 when maxed. Charged per level crossed; experience without a level-up costs nothing. */
export function supportSkillSilverForNextLevel(
  level: number,
  skillId: SupportSkillId,
  playerLevel: number = MAX_LEVEL,
): number {
  const current = Number.isFinite(level) && level > 0 ? Math.floor(level) : 0;
  if (current >= supportSkillMaximumLevel(skillId, playerLevel)) {
    return 0;
  }
  return lifeSkillSilverForNextLevel(current);
}

/** Total silver from fromLevel to toLevel; 0 when not leveling up. */
export function supportSkillSilverBetween(
  fromLevel: number,
  toLevel: number,
  skillId: SupportSkillId,
  playerLevel: number = MAX_LEVEL,
): number {
  let total = 0;
  for (let level = Math.max(MIN_LEVEL, fromLevel); level < toLevel; level += 1) {
    total += supportSkillSilverForNextLevel(level, skillId, playerLevel);
  }
  return total;
}
