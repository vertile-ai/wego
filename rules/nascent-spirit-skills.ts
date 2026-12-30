import type { AbilityDefinition, AbilityEffect } from "./types";
import { sectAbilityDefinitions } from "./sects";
import { soulFormulaDefinitions } from "./soul-formulas";
import catalog from "./data/nascent-spirit-catalog.json";

/** WEGO setting: reuses this game's values for similar skills; sources are bound explicitly, never guessed from runtime names. */
const SOURCE_ABILITIES: Record<number, string> = {
  536: "sect_tiance_breakthrough_1105",
  520: "sect_tiance_breakthrough_war_march",
  10702: "soul_tiance_breakthrough",
  10703: "soul_tiance_golden-iron-warhorse",
  502: "sect_wuliang_recovery_spring_dew",
  522: "sect_wuliang_benediction_circle_of_care",
  10704: "soul_wuliang_marrow-cleansing",
  10705: "soul_wuliang_pharmacist-chant",
  523: "sect_qixing_fangcun_curse_script_star_bolt",
  10706: "sect_qixing_fangcun_talisman_guard_heavenly_seal",
  10707: "sect_qixing_fangcun_talisman_guard_soul_lock",
  505: "sect_tianmo_li_shadow_strike_night_blade",
  10708: "soul_tianmo_li_cold-cherry-snow",
  10709: "soul_tianmo_li_shadow-flash",
  506: "sect_lingxiao_tiangong_thunder_guard_thunder_shock",
  525: "sect_lingxiao_tiangong_thunder_guard_heaven_drop",
  10710: "soul_lingxiao_tiangong_soul-chaser",
  10711: "sect_lingxiao_tiangong_exorcist_seal_land_prison",
  507: "sect_nanhai_putuo_spring_rain_kindle_life",
  526: "sect_nanhai_putuo_spring_rain_rain_field",
  10712: "sect_nanhai_putuo_spring_rain_rain_touch",
  508: "sect_donghai_longgong_tidal_wave_rising_tide",
  527: "sect_donghai_longgong_tidal_wave_stormfront",
  10714: "soul_donghai_longgong_thousand-waves",
  10715: "soul_donghai_longgong_thunder-hammer",
  509: "sect_zhenyuan_wuzhuang_sword_intent_sword_point",
  533: "sect_zhenyuan_wuzhuang_sword_intent_smoke_reversal",
  10716: "soul_zhenyuan_wuzhuang_jade-burns-together",
  10717: "soul_zhenyuan_wuzhuang_yin-yang-reversal",
  521: "sect_wanshou_ling_rampage_beast_surge",
  529: "sect_wanshou_ling_rampage_beast_rage",
  10718: "soul_wanshou_ling_blood-devour",
  10719: "soul_wanshou_ling_lion-king-roar",
  512: "sect_mowang_shan_eruption_ember_lance",
  530: "sect_mowang_shan_eruption_flying_sand",
  10720: "soul_mowang_shan_bone-burning-flame",
  10721: "soul_mowang_shan_sky-collapse-earth-rend",
  531: "sect_youming_difu_spirit_link_underworld_bolt",
  10722: "sect_youming_difu_dominion_death_tether",
  10723: "soul_youming_difu_soul-binding-art",
  514: "sect_pansi_ling_silk_bind_soul_thread",
  10725: "sect_pansi_ling_silk_bind_threaded_fate",
  538: "sect_wuming_gu_wind_guard_harvest",
  10726: "soul_wuming_gu_annihilation",
  10727: "soul_wuming_gu_void-shadow",
  539: "sect_guigu_crossfire_star_thunder",
  540: "sect_guigu_crossfire_rock_strike",
  10728: "soul_guigu_thunder_crossbow",
  10729: "soul_guigu_heart_lock",
  10730: "sect_lingyue_flowing_light_revive",
  10731: "sect_lingyue_flowing_light_dance-formation",
  10732: "sect_lingyue_flowing_light_moon-curse-assault",
  10733: "soul_lingyue_mysterious_shield",
};

function basic(effect: AbilityEffect, description: string, support = false): AbilityDefinition {
  return { id: "", label: "", tags: support ? ["support"] : ["physical"],
    mpCost: 180, mpCostMultiplier: 2, targetSide: support ? "ally" : "enemy", maximumTargets: 1, effect, description };
}

const own: Record<number, AbilityDefinition> = {
  504: { ...basic({ kind: "sequence", effects: [
    { kind: "status", statusId: "sealed", restriction: "physical", remainingRounds: 2, chanceBps: 6_000 },
    { kind: "status", statusId: "defenseDown", remainingRounds: 2, amount: 160, defenseScope: "both" },
  ] }, "封印目标物理指令两回合，并降低双防160点两回合。"), tags: ["spell"], sealSpell: true },
  524: { ...basic({ kind: "sequence", effects: [
    { kind: "damage", damageKind: "physical", basePower: 280 },
    { kind: "status", statusId: "defenseDown", remainingRounds: 2, amount: 160, defenseScope: "physical" },
  ] }, "以80%出手速率物理攻击目标，并降低物防160点两回合。"), actionSpeedMultiplierBps: 8_000 },
  10713: { ...basic({ kind: "status", statusId: "greatCompassion", remainingRounds: 2, amountBps: 2_000 },
    "为两名友方提高20%接受治疗效果，持续两回合。", true), maximumTargets: 2 },
  537: { ...basic({ kind: "sequence", effects: [
    { kind: "fixedDamage", perSkillLevel: 12 },
    { kind: "status", statusId: "speedDown", remainingRounds: 2, amount: 200 },
  ] }, "造成技能等级×12的基础固定伤害，并降低目标200点速度两回合。"), tags: ["spell"], element: "water" },
  532: { ...basic({ kind: "status", statusId: "healingDown", remainingRounds: 3, healingReceivedReductionRatio: 0.5 },
    "使目标接受治疗效果降低50%，持续三回合。"), tags: ["spell"] },
  10724: { ...basic({ kind: "sequence", effects: [
    { kind: "fixedDamage", perSkillLevel: 12 },
    { kind: "status", statusId: "poison", remainingRounds: 3, amount: 120, poisonKind: "animal" },
  ] }, "造成技能等级×12的基础固定伤害，并施加三回合动物毒，每回合基础伤害120。"), tags: ["spell"], element: "fire" },
  534: basic({ kind: "soulFormula", formula: "nascent-front-blade" },
    "提高20%本次物攻，物理攻击目标，恢复实际伤害20%的自身气血和魔法。"),
};

const sourceAbilities = { ...sectAbilityDefinitions, ...soulFormulaDefinitions };
export const nascentSpiritAbilityDefinitions: Record<string, AbilityDefinition> = {};
for (const school of catalog.schools) {
  for (const skill of school.skills) {
    const source = own[skill.nativeId] ?? sourceAbilities[SOURCE_ABILITIES[skill.nativeId]!];
    if (!source) throw new Error(`元神技能缺少战斗定义：${skill.nativeId}`);
    const mpMultiplier = Number(skill.description.match(/消耗魔法值：自身等级×([\d.]+)/)?.[1] ?? 0);
    const id = `nascent_${skill.nativeId}`;
    nascentSpiritAbilityDefinitions[id] = { ...source, id, label: skill.name,
      // Numeric basis: 采用本游戏同类技能规则。
      description: source.description ?? skill.description,
      sectId: school.id, pathId: undefined, soulFormula: false, minimumSkillLevel: skill.minimumLevel,
      requiresStatus: undefined, consumesStatus: undefined, prepareIfMissingStatus: undefined, missingStatusFallbackAbilityId: undefined,
      // Energy costs follow the matching sect spell; nascent-spirit skills without a matching spell cost no energy.
      mpCost: Math.round(99 * mpMultiplier), mpCostMultiplier: mpMultiplier, energyCost: source.energyCost ?? 0 };
  }
}
