import { sectAbilityDefinitions } from "./sects";
import nativeSetData from "./equipment-set-native-data.json";
import type { AbilityDefinition } from "./types";

/** WEGO setting: reuses the existing same-named sect formulas; these effect values are unconfirmed against native data. */
const mappings = [
  [4131, true, "sect_qixing_fangcun_curse_script_soul_seal"],
  [4133, true, "sect_tianmo_li_swift_seal_shadow_bind"],
  [4134, true, "sect_lingxiao_tiangong_exorcist_seal_confusion"],
  [4135, true, "sect_lingxiao_tiangong_exorcist_seal_contract_bind"],
  [4136, false, "sect_mowang_shan_red_flame_searing_curse"],
  [4137, true, "sect_zhenyuan_wuzhuang_heavenly_seal_heaven_lock"],
  [4138, false, "sect_pansi_ling_silk_bind_soul_thread"],
  [4141, false, "sect_youming_difu_dominion_underworld_mark"],
] as const;

export const nativePassiveSetSkills = mappings.map(([nativeId, requiresSeal, sourceAbilityId]) => {
  const source = sectAbilityDefinitions[sourceAbilityId];
  const native = nativeSetData.sets[`native_${nativeId}` as keyof typeof nativeSetData.sets];
  // Sets only reuse the normal effect; the original sect's passives, star talents, action resources and learning requirements are not granted with the skill.
  const ability: AbilityDefinition = {
    id: `set_native_${nativeId}`, label: source.label,
    // Numeric basis: 复用来源技能的现有效果，效果数值待原生校准。
    description: native.nativeDescription,
    tags: [...source.tags], mpCost: 0, targetSide: "enemy", maximumTargets: 1,
    ...(source.element ? { element: source.element } : {}),
    effect: structuredClone(source.effect),
  };
  return { nativeId, requiresSeal, sourceAbilityId, ability };
});

export const nativePassiveSetAbilities: Readonly<Record<string, AbilityDefinition>> = Object.fromEntries(
  nativePassiveSetSkills.map(({ ability }) => [ability.id, ability]),
);
