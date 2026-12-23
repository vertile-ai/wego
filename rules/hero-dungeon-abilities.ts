import type { AbilityDefinition } from "./types";
import { getHeroDungeonConfig } from "./config-loader";

/** Reuses the existing damage, seal, heal and revive effects; values are a WEGO setting (tuned), not native data. */
export const heroDungeonAbilities: Record<string, AbilityDefinition> = (() => {
  const config = getHeroDungeonConfig();
  // The config object is never mutated in place, so using the reference directly keeps dev semantics.
  return Object.fromEntries(
    Object.entries(config.abilities).map(([id, ability]) => [id, ability as unknown as AbilityDefinition]),
  );
})();
