import { sectAbilityDefinitions } from "./sects";
import type { AbilityDefinition } from "./types";

/** Each set skill reuses the existing gameplay of the sect effect with the same name. Costs come from native set records (reference client data); effect formulas are unconfirmed against the native game. */
const mappings = [
  [4100, "sect_tiance_breakthrough_war_march", 0, 8],
  [4103, "sect_wuliang_benediction_clear_mind", 2.2, 7],
  [4104, "sect_wuliang_benediction_shared_breath", 2.8, 8],
  [4106, "sect_donghai_longgong_tidal_wave_rising_tide", 2, 7],
  [4107, "sect_donghai_longgong_tidal_wave_stormfront", 2, 7],
  [4109, "sect_mowang_shan_red_flame_flying_sand", 2, 8],
  [4110, "sect_mowang_shan_eruption_ember_lance", 2, 8],
] as const;

export const nativeActiveSetSkills = mappings.map(([nativeId, sourceAbilityId, mpMultiplier, energyCost]) => {
  const source = sectAbilityDefinitions[sourceAbilityId];
  const { sectId, pathId, minimumSkillLevel, ...common } = source;
  const ability: AbilityDefinition = {
    ...common, id: `set_native_${nativeId}`, mpCost: Math.round(99 * mpMultiplier),
    mpCostMultiplier: mpMultiplier, energyCost,
    // Numeric basis: 套装效果数值与目标数公式待原生校准。
    description: source.description,
    effect: structuredClone(source.effect),
  };
  return { nativeId, sourceAbilityId, ability };
});

export const nativeActiveSetAbilities: Readonly<Record<string, AbilityDefinition>> = Object.fromEntries(
  nativeActiveSetSkills.map(({ ability }) => [ability.id, ability]),
);
