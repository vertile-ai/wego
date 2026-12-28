import { getWildSpeciesConfig } from "./config-loader";
import type { SummonSkillId } from "./summon-skill-catalog";
import type { SummonAptitudeRanges } from "./summon-rules";

const celestialConfig = getWildSpeciesConfig().celestialGeneral;

/** Celestial general skill pools and aptitude ranges (wild-species.yaml `celestialGeneral`, WEGO setting). */
export const CELESTIAL_GENERAL_LEVEL = celestialConfig.level;
export const CELESTIAL_GENERAL_GUARANTEED_SKILLS = celestialConfig.guaranteedSkillIds as readonly SummonSkillId[];
export const CELESTIAL_GENERAL_OPTIONAL_SKILLS = celestialConfig.optionalSkillIds as readonly SummonSkillId[];
export const CELESTIAL_GENERAL_NATIVE_SKILLS = [
  ...CELESTIAL_GENERAL_GUARANTEED_SKILLS, ...CELESTIAL_GENERAL_OPTIONAL_SKILLS,
];
/** A variant celestial general gains advanced lifesteal on top of its five innate skills. */
export const CELESTIAL_GENERAL_VARIANT_SKILLS = celestialConfig.variantSkillIds as readonly SummonSkillId[];
export const CELESTIAL_GENERAL_APTITUDE_RANGES: { normal: SummonAptitudeRanges; variant: SummonAptitudeRanges } = celestialConfig.aptitudeRanges;

/** Counts only the pet's own skills; equipment skills do not trigger the eight-skill appearance. */
export function celestialGeneralModel(isVariant: boolean, skillIds: readonly string[]): string {
  const skills = new Set(skillIds);
  if (skills.size >= 8) return "CelestialGeneralEightSkill";
  if (isVariant && CELESTIAL_GENERAL_NATIVE_SKILLS.every((id) => skills.has(id))) {
    return "CelestialGeneralVariant";
  }
  return "CelestialGeneral";
}
