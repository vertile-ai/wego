import type { SummonSkillId } from "./summon-skill-catalog";
import type { SummonAptitudeRanges } from "./summon-rules";

export const CELESTIAL_GENERAL_LEVEL = 75;
export const CELESTIAL_GENERAL_GUARANTEED_SKILLS = [
  "advanced-strength", "advanced-critical", "advanced-bravery",
] as const satisfies readonly SummonSkillId[];
export const CELESTIAL_GENERAL_OPTIONAL_SKILLS = [
  "advanced-sneak-attack", "advanced-agility",
] as const satisfies readonly SummonSkillId[];
export const CELESTIAL_GENERAL_NATIVE_SKILLS = [
  ...CELESTIAL_GENERAL_GUARANTEED_SKILLS, ...CELESTIAL_GENERAL_OPTIONAL_SKILLS,
];
/** A variant celestial general gains advanced lifesteal on top of its five innate skills. */
export const CELESTIAL_GENERAL_VARIANT_SKILLS = ["advanced-lifesteal"] as const satisfies readonly SummonSkillId[];
/**
 * WEGO setting, generated with the uniform ratios of the native bestiary: normal upper = normal lower x 1.27, variant lower = x 1.06,
 * variant upper = x 1.30 (all rounded down). Attack aptitude is highest, with the variant attack aptitude cap set to 1600.
 */
export const CELESTIAL_GENERAL_APTITUDE_RANGES = {
  normal: {
    attack: [1_231, 1_563], health: [1_128, 1_432], speed: [1_077, 1_367],
    defense: [1_060, 1_346], magic: [855, 1_085],
  },
  variant: {
    attack: [1_304, 1_600], health: [1_195, 1_466], speed: [1_141, 1_400],
    defense: [1_123, 1_378], magic: [906, 1_111],
  },
} as const satisfies { normal: SummonAptitudeRanges; variant: SummonAptitudeRanges };

/** Counts only the pet's own skills; equipment skills do not trigger the eight-skill appearance. */
export function celestialGeneralModel(isVariant: boolean, skillIds: readonly string[]): string {
  const skills = new Set(skillIds);
  if (skills.size >= 8) return "CelestialGeneralEightSkill";
  if (isVariant && CELESTIAL_GENERAL_NATIVE_SKILLS.every((id) => skills.has(id))) {
    return "CelestialGeneralVariant";
  }
  return "CelestialGeneral";
}
