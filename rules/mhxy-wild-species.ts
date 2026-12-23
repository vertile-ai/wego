import { isDisabledMhxySkill } from "./mhxy-summon-skills";
import type { WildSpecies } from "./world/wild-encounters";
import { getWildSpeciesConfig } from "./config-loader";

/**
 * Fantasy Westward Journey summons: name, carry level, innate skills and aptitude ranges come from public material
 * (the official Fantasy Westward Journey summon data). Appearance is the client 2D model of the official "unadvanced" look.
 * Attack, defense and speed aptitudes use the official bounds directly. Stamina and mana aptitudes are on a different
 * scale from this project, so they are mapped linearly from the full FWJ ranges (stamina 2400-6240, mana 1140-3240)
 * onto this project's native species ranges (900-1340, 700-1300) and fixed (derived).
 * Variant ranges are the normal range bounds x1.06. All FWJ-only skills are implemented.
 *
 * The data has moved to config/units/wild-species.yaml.
 */
export const MHXY_WILD_SPECIES: Record<string, WildSpecies> = (() => {
  const config = getWildSpeciesConfig();
  const species = config.mhxySpecies as Record<string, WildSpecies>;
  return Object.fromEntries(Object.entries(species).map(([id, entry]) => [id, {
    ...entry,
    skillIds: entry.skillIds.filter(skill => !isDisabledMhxySkill(skill)),
    guaranteedSkillIds: entry.guaranteedSkillIds?.filter(skill => !isDisabledMhxySkill(skill)),
  }]));
})();
