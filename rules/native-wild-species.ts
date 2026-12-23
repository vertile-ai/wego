import type { WildSpecies } from "./world/wild-encounters";
import { getWildSpeciesConfig } from "./config-loader";

/** Reuses the native bodies already integrated; skills, carry level and both aptitudes come from reference client data (bestiary table 01320). */
export const NATIVE_WILD_SPECIES: Record<string, WildSpecies> = (() => {
  const config = getWildSpeciesConfig();
  return config.nativeSpecies as Record<string, WildSpecies>;
})();
