import type { AbilityDefinition } from "./types";
import { getHeroDungeonConfig } from "./config-loader";

/** Reuses the existing damage, seal, heal and revive effects; values are a WEGO setting (tuned), not native data. */
export const heroDungeonAbilities: Record<string, AbilityDefinition> = { ...getHeroDungeonConfig().abilities };
