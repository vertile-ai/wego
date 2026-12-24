/**
 * Stamina, vitality and the life skills "alchemy" and "cooking".
 *
 * Stamina is for forging; vitality is for talisman making, alchemy and cooking (talisman cost in
 * `../combat/temporary-enchantment.ts`). The base cap follows player level;
 * fitness and health cultivation each add 50 per level, and both refill to the current cap every 24 hours;
 * finishing the envoy daily also grants one stackable refill each day.
 * All life skills share this file's upgrade curve and cost only player experience and silver.
 */

import { drawUniformInt, type Uint32Source } from "../probability";
import { PlayerError } from "../../player-error";

/** Shared by all life skills: player experience to go from level to level+1 = 40 x (level+1)^2. */
export function lifeSkillExperienceForNextLevel(level: number): number {
  return 40 * (level + 1) * (level + 1);
}

/** Shared by all life skills: silver to go from level to level+1 = 0.8 x (level+1)^2, rounded down. */
export function lifeSkillSilverForNextLevel(level: number): number {
  return Math.floor(4 * (level + 1) * (level + 1) / 5);
}

/** Base cap shared by stamina and vitality: 500 + level x 88, about five times the reference game without fitness or health training; 10,972 at level 119. */
export function energyCapForLevel(level: number): number {
  const current = Number.isFinite(level) && level > 0 ? Math.floor(level) : 0;
  return 500 + current * 88;
}

/** Cap added per level of fitness or health cultivation: about 10 per level in the reference game, times five. */
export const ENERGY_CAP_PER_SKILL_LEVEL = 50;

/** Cap after the fitness or health cultivation bonus: base cap + skill level x 50. */
export function energyCapWithSkill(level: number, skillLevel: number): number {
  return energyCapForLevel(level) + Math.max(0, Math.floor(skillLevel)) * ENERGY_CAP_PER_SKILL_LEVEL;
}

/** Stamina and vitality refill to the current cap once every 24 hours. */
export const ENERGY_FULL_RECOVERY_MS = 24 * 60 * 60 * 1000;

export interface EnergyPools {
  stamina: number;
  vitality: number;
}

const ENERGY_LABELS: Readonly<Record<keyof EnergyPools, string>> = { stamina: "体力", vitality: "活力" };

/** Caps of both pools: the level's base cap plus fitness (stamina) or health (vitality) cultivation. */
export function energyCaps(level: number, skillLevels: EnergyPools): EnergyPools {
  return { stamina: energyCapWithSkill(level, skillLevels.stamina), vitality: energyCapWithSkill(level, skillLevels.vitality) };
}

/**
 * One pool recovering over time, the whole cap every `ENERGY_FULL_RECOVERY_MS`: returns the new value and the new
 * settle time. A fraction of a point stays in the settle time; a full pool moves the settle time to `at`, so recovery is
 * never banked.
 */
export function settledPool(value: number, settledAtMs: number, cap: number, at: number): [number, number] {
  if (value >= cap || cap <= 0) return [value, at];
  const gained = Math.floor(Math.max(0, at - settledAtMs) * cap / ENERGY_FULL_RECOVERY_MS);
  if (value + gained >= cap) return [cap, at];
  return [value + gained, settledAtMs + Math.ceil(gained * ENERGY_FULL_RECOVERY_MS / cap)];
}

/** Spends from one pool and returns what is left; refused when the pool holds less than `amount`. */
export function spendEnergy(pool: keyof EnergyPools, value: number, amount: number): number {
  if (value < amount) throw new PlayerError(`${ENERGY_LABELS[pool]}不足：需要 ${amount}，当前 ${value}。`);
  return value - amount;
}

/** One refill: both pools up to their caps (a pool above its cap keeps its value); refused when both are full already. */
export function refillEnergy(pools: EnergyPools, caps: EnergyPools): EnergyPools {
  if (pools.stamina >= caps.stamina && pools.vitality >= caps.vitality) throw new PlayerError("体力和活力都已满，无需回满。");
  return { stamina: Math.max(pools.stamina, caps.stamina), vitality: Math.max(pools.vitality, caps.vitality) };
}

/** Stamina cost to forge one piece of hero equipment: equal to the equipment level; everyone can forge without learning. */
export function forgeStaminaCost(equipmentLevel: number): number {
  return Math.max(0, Math.floor(equipmentLevel));
}
/** Summon equipment has no level; forging costs a fixed amount of stamina. */
export const SUMMON_FORGE_STAMINA_COST = 40;
/** Vitality cost of one alchemy attempt. */
export const ALCHEMY_VITALITY_COST = 60;

export const MAX_ALCHEMY_LEVEL = 120;
/** Player level at which alchemy unlocks (training alchemy and crafting once). */
export const ALCHEMY_UNLOCK_LEVEL = 40;
/** Player experience to raise alchemy from level to level+1; 0 when maxed. */
export function alchemyExperienceForNextLevel(level: number): number {
  const current = Number.isFinite(level) && level > 0 ? Math.floor(level) : 0;
  if (current >= MAX_ALCHEMY_LEVEL) return 0;
  return lifeSkillExperienceForNextLevel(current);
}

/** Silver to raise alchemy from level to level+1; 0 when maxed. Shared with cooking. */
export function alchemySilverForNextLevel(level: number): number {
  const current = Number.isFinite(level) && level > 0 ? Math.floor(level) : 0;
  if (current >= MAX_ALCHEMY_LEVEL) return 0;
  return lifeSkillSilverForNextLevel(current);
}

export interface AlchemyProgress {
  level: number;
  experience: number;
  experienceIntoLevel: number;
  /** Total requirement for the next level; 0 when maxed. */
  experienceForNextLevel: number;
}

export function alchemyProgressFromExperience(experience: number): AlchemyProgress {
  const total = Number.isFinite(experience) && experience > 0 ? Math.floor(experience) : 0;
  let remaining = total;
  let level = 0;
  while (level < MAX_ALCHEMY_LEVEL && remaining >= alchemyExperienceForNextLevel(level)) {
    remaining -= alchemyExperienceForNextLevel(level);
    level += 1;
  }
  return {
    level,
    experience: total,
    experienceIntoLevel: level >= MAX_ALCHEMY_LEVEL ? 0 : remaining,
    experienceForNextLevel: alchemyExperienceForNextLevel(level),
  };
}

/** Total experience to max alchemy. */
export function totalAlchemyExperience(): number {
  let total = 0;
  for (let level = 0; level < MAX_ALCHEMY_LEVEL; level += 1) total += alchemyExperienceForNextLevel(level);
  return total;
}

/** Tier-three medicines alchemy can produce: all tier-three medicines with quality from the reference game. */
export const ALCHEMY_PRODUCTS: readonly string[] = [
  "jade_recovery_medicine",
  "jisheng_pill",
  "juyuan_pill",
  "jade_toad_pill",
  "soul_return_dew",
  "nine_turn_revival_pill",
  "lingxin_pill",
  "quemo_pill",
  "qiankun_pill",
];

/** Alchemy quality range: 20-50 at level 0, 90-150 at level 120, linear in between, endpoints rounded. */
export function alchemyQualityRange(level: number): { min: number; max: number } {
  return {
    min: Math.round(20 + 70 * level / MAX_ALCHEMY_LEVEL),
    max: Math.round(50 + 100 * level / MAX_ALCHEMY_LEVEL),
  };
}

/** One alchemy attempt: a random tier-three medicine, quality drawn uniformly within alchemyQualityRange. */
export function rollAlchemyProduct(level: number, source: Uint32Source): { itemId: string; quality: number } {
  if (!Number.isInteger(level) || level < 1) throw new PlayerError("炼药等级至少 1 级才能炼药。");
  const itemId = ALCHEMY_PRODUCTS[drawUniformInt(source, ALCHEMY_PRODUCTS.length)]!;
  const { min, max } = alchemyQualityRange(level);
  return { itemId, quality: min + drawUniformInt(source, max - min + 1) };
}

/** Vitality cost per cooking attempt (shares one vitality pool with alchemy). */
export const COOKING_VITALITY_COST = 60;
/** Cooking uses the same upgrade curve and max level as alchemy. */
export const MAX_COOKING_LEVEL = MAX_ALCHEMY_LEVEL;
export type CookingProgress = AlchemyProgress;
export const cookingProgressFromExperience = alchemyProgressFromExperience;
export const totalCookingExperience = totalAlchemyExperience;

/** Only three wines can be cooked for now; a wine's quality is its star rating. */
export const COOKING_PRODUCTS: readonly string[] = ["cloud_wine", "snake_gall_wine", "drunken_dream_wine"];
export const COOKING_MIN_STAR = 7;
export const COOKING_MAX_STAR = 13;

/** Any cooking level can produce 13 stars: 0.1% at level 0, 50% at max level, geometric interpolation in between. */
export function cookingMaxStarChance(level: number): number {
  return 0.001 * 500 ** (Math.min(Math.max(level, 0), MAX_COOKING_LEVEL) / MAX_COOKING_LEVEL);
}

/** Stars climb one at a time: starting at 7 stars, each step up has the same success chance, and six steps reach 13 stars, so the single-step chance is the sixth root of P13. */
export function rollCookingStar(level: number, source: Uint32Source): number {
  const climbChance = cookingMaxStarChance(level) ** (1 / (COOKING_MAX_STAR - COOKING_MIN_STAR));
  const resolution = 1_000_000;
  let star = COOKING_MIN_STAR;
  while (star < COOKING_MAX_STAR && drawUniformInt(source, resolution) < climbChance * resolution) star += 1;
  return star;
}
