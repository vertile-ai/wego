import type { SectId } from "./sects";

/**
 * The seven major sect skills (WEGO setting): following the reference game, each sect has seven major skills,
 * each governing several sect spells.
 * Sect levels are trained per account as one set of seven slots; each hero reads the major skill in the same slot
 * for its own sect.
 *
 * Slot order: 0 attack, 1 defense, 2 spirit, 3 hit and dodge are the four attribute slots; 4-6 are the other three
 * major skills (in native ID order).
 * Names, native IDs (nativeId) and attribute grouping come from the reference client sect skill description table
 * (DATA of payload 03278, IDs 1001-1151). Lingyue is only listed in payload 01412 (IDs 1152-1158), whose spell
 * lists also give the moves each of its major skills governs. For the other sects governed moves are first matched
 * by name against the "related spells" in the descriptions; WEGO moves the client does not list are grouped by
 * content. Pansi ling's "ruying suixing" governs no moves natively and only raises the guard-web effect by level.
 * The major skill a lingjue skill belongs to follows the spell list in 01412.
 */
export interface SectBigSkill {
  name: string;
  nativeId?: number;
  /** Raises speed by level (tianmo li "wenjin"). */
  speed?: true;
  /** Raises the HP the guard web preserves by level (pansi ling "ruying suixing"). */
  guardNet?: true;
  abilityIds: readonly string[];
}

export const SECT_BIG_SKILL_COUNT = 7;
export const SECT_ATTACK_SLOT = 0;
export const SECT_DEFENSE_SLOT = 1;
export const SECT_SPIRIT_SLOT = 2;
export const SECT_HIT_DODGE_SLOT = 3;

export const SECT_BIG_SKILLS: Readonly<Record<SectId, readonly SectBigSkill[]>> = {
  tiance: [
    { name: "无双诀", nativeId: 1001, abilityIds: ["sect_tiance_breakthrough_1116", "sect_tiance_hidden_edge_1116", "sect_tiance_breakthrough_war_march", "sect_tiance_breakthrough_relentless_strike", "sect_tiance_breakthrough_chasing_edge", "sect_tiance_hidden_edge_chasing_edge", "sect_tiance_breakthrough_final_push", "sect_tiance_hidden_edge_war_march"] },
    { name: "不动如山", nativeId: 1004, abilityIds: ["sect_tiance_breakthrough_1105", "sect_tiance_hidden_edge_1105", "sect_tiance_breakthrough_linebreaker", "sect_tiance_hidden_edge_pursuit"] },
    { name: "其徐如林", nativeId: 1006, abilityIds: ["sect_tiance_breakthrough_1109", "sect_tiance_hidden_edge_1109"] },
    { name: "其疾如风", nativeId: 1007, abilityIds: [] },
    { name: "侵掠如火", nativeId: 1002, abilityIds: ["sect_tiance_breakthrough_first_strike", "sect_tiance_breakthrough_tactical_plan", "sect_tiance_breakthrough_guard_rush", "sect_tiance_breakthrough_last_stand", "sect_tiance_hidden_edge_stored_force", "sect_tiance_hidden_edge_steady_step", "sect_tiance_hidden_edge_first_strike"] },
    { name: "天机谱", nativeId: 1003, abilityIds: [] },
    { name: "用兵之道", nativeId: 1005, abilityIds: ["sect_tiance_breakthrough_1108", "sect_tiance_hidden_edge_1108"] },
  ],
  lingxiao_tiangong: [
    { name: "乾坤战气", nativeId: 1052, abilityIds: ["sect_lingxiao_tiangong_thunder_guard_2104", "sect_lingxiao_tiangong_wind_lightning_2104", "sect_lingxiao_tiangong_exorcist_seal_2104", "sect_lingxiao_tiangong_thunder_guard_thunder_cut", "sect_lingxiao_tiangong_wind_lightning_thunder_cut", "sect_lingxiao_tiangong_exorcist_seal_thunder_cut", "sect_lingxiao_tiangong_thunder_guard_thunder_wrath", "sect_lingxiao_tiangong_thunder_guard_thunder_armor", "sect_lingxiao_tiangong_wind_lightning_arc_flash", "sect_lingxiao_tiangong_wind_lightning_borrowed_momentum", "sect_lingxiao_tiangong_exorcist_seal_thunder_tribulation", "sect_lingxiao_tiangong_wind_lightning_flame_wrath", "sect_lingxiao_tiangong_exorcist_seal_tower_wrath"] },
    { name: "昊天镜", nativeId: 1054, abilityIds: ["sect_lingxiao_tiangong_exorcist_seal_pressure_ray", "sect_lingxiao_tiangong_exorcist_seal_contract_bind"] },
    { name: "千里眼", nativeId: 1053, abilityIds: [] },
    { name: "风火轮", nativeId: 1057, abilityIds: [] },
    { name: "雷神锤", nativeId: 1051, abilityIds: ["sect_lingxiao_tiangong_thunder_guard_2516", "sect_lingxiao_tiangong_wind_lightning_2516", "sect_lingxiao_tiangong_exorcist_seal_2516", "sect_lingxiao_tiangong_thunder_guard_thunder_shock", "sect_lingxiao_tiangong_thunder_guard_earth_shock", "sect_lingxiao_tiangong_wind_lightning_chaos_mark", "sect_lingxiao_tiangong_exorcist_seal_land_prison"] },
    { name: "玲珑塔", nativeId: 1055, abilityIds: ["sect_lingxiao_tiangong_thunder_guard_heaven_drop", "sect_lingxiao_tiangong_exorcist_seal_suppress", "sect_lingxiao_tiangong_exorcist_seal_confusion"] },
    { name: "混天绫", nativeId: 1056, abilityIds: ["sect_lingxiao_tiangong_thunder_guard_2514", "sect_lingxiao_tiangong_wind_lightning_2514", "sect_lingxiao_tiangong_exorcist_seal_2514", "sect_lingxiao_tiangong_wind_lightning_wind_call", "sect_lingxiao_tiangong_wind_lightning_sky_arc", "sect_lingxiao_tiangong_exorcist_seal_exorcist_thunder"] },
  ],
  wanshou_ling: [
    { name: "狩猎本能", nativeId: 1101, abilityIds: ["sect_wanshou_ling_cleave_sky_hunt", "sect_wanshou_ling_cleave_mountain_call", "sect_wanshou_ling_cleave_pack_hunt", "sect_wanshou_ling_rampage_sky_hunt", "sect_wanshou_ling_rampage_beast_surge", "sect_wanshou_ling_rampage_stampede"] },
    { name: "兽性", nativeId: 1107, abilityIds: [] },
    { name: "驭兽法", nativeId: 1102, abilityIds: ["sect_wanshou_ling_cleave_3114", "sect_wanshou_ling_rampage_3114", "sect_wanshou_ling_cleave_3104", "sect_wanshou_ling_rampage_3104"] },
    { name: "鹏程万里", nativeId: 1106, abilityIds: [] },
    { name: "兽王神功", nativeId: 1103, abilityIds: ["sect_wanshou_ling_cleave_beast_cleave", "sect_wanshou_ling_cleave_predator_roar", "sect_wanshou_ling_rampage_beast_rage", "sect_wanshou_ling_rampage_blood_scent"] },
    { name: "混沌诀", nativeId: 1104, abilityIds: ["sect_wanshou_ling_cleave_3107", "sect_wanshou_ling_rampage_3107"] },
    { name: "兽血沸腾", nativeId: 1105, abilityIds: ["sect_wanshou_ling_cleave_3113", "sect_wanshou_ling_rampage_3113", "sect_wanshou_ling_cleave_claw_mark", "sect_wanshou_ling_rampage_rushdown", "sect_wanshou_ling_cleave_beast_dominion", "sect_wanshou_ling_rampage_beast_dominion"] },
  ],
  donghai_longgong: [
    { name: "亢龙有悔", nativeId: 1071, abilityIds: [] },
    { name: "龙潜于渊", nativeId: 1075, abilityIds: ["sect_donghai_longgong_tidal_wave_2317", "sect_donghai_longgong_deep_current_2317", "sect_donghai_longgong_tidal_wave_2307", "sect_donghai_longgong_deep_current_2307", "sect_donghai_longgong_tidal_wave_dragon_abyss", "sect_donghai_longgong_tidal_wave_tide_dragon", "sect_donghai_longgong_deep_current_tide_dragon"] },
    { name: "真龙诀", nativeId: 1072, abilityIds: ["sect_donghai_longgong_tidal_wave_2316", "sect_donghai_longgong_deep_current_2316", "sect_donghai_longgong_tidal_wave_2302", "sect_donghai_longgong_deep_current_2302", "sect_donghai_longgong_tidal_wave_piercing_wave", "sect_donghai_longgong_deep_current_piercing_wave"] },
    { name: "见龙在田", nativeId: 1076, abilityIds: ["sect_donghai_longgong_tidal_wave_2308", "sect_donghai_longgong_deep_current_2308"] },
    { name: "龙战于野", nativeId: 1073, abilityIds: ["sect_donghai_longgong_tidal_wave_rising_tide", "sect_donghai_longgong_deep_current_tidal_barrage"] },
    { name: "龙腾千里", nativeId: 1074, abilityIds: ["sect_donghai_longgong_tidal_wave_2315", "sect_donghai_longgong_deep_current_2315", "sect_donghai_longgong_tidal_wave_stormfront", "sect_donghai_longgong_deep_current_swift_dragon"] },
    { name: "威震四海", nativeId: 1077, abilityIds: ["sect_donghai_longgong_tidal_wave_dragon_chant", "sect_donghai_longgong_deep_current_dragon_howl", "sect_donghai_longgong_deep_current_tidal_ascension"] },
  ],
  mowang_shan: [
    { name: "蛮牛劲", nativeId: 1111, abilityIds: ["sect_mowang_shan_eruption_3215", "sect_mowang_shan_red_flame_3215"] },
    { name: "铜头铁臂", nativeId: 1116, abilityIds: ["sect_mowang_shan_eruption_3209", "sect_mowang_shan_red_flame_3209"] },
    { name: "元神诀", nativeId: 1114, abilityIds: ["sect_mowang_shan_eruption_3216", "sect_mowang_shan_red_flame_3216", "sect_mowang_shan_red_flame_searing_curse", "sect_mowang_shan_eruption_ashfall", "sect_mowang_shan_red_flame_red_surge"] },
    { name: "开山功", nativeId: 1117, abilityIds: [] },
    { name: "魔王护持", nativeId: 1112, abilityIds: [] },
    { name: "火云神功", nativeId: 1113, abilityIds: ["sect_mowang_shan_eruption_flying_sand", "sect_mowang_shan_eruption_ember_lance", "sect_mowang_shan_red_flame_flying_sand", "sect_mowang_shan_red_flame_flame_pierce"] },
    { name: "魔王令", nativeId: 1115, abilityIds: ["sect_mowang_shan_eruption_mountain_imp", "sect_mowang_shan_red_flame_mountain_imp"] },
  ],
  wuliang: [
    { name: "楞严经", nativeId: 1011, abilityIds: ["sect_wuliang_recovery_1228", "sect_wuliang_benediction_1228", "sect_wuliang_recovery_1226", "sect_wuliang_benediction_1226"] },
    { name: "菩提心经", nativeId: 1015, abilityIds: ["sect_wuliang_recovery_1223", "sect_wuliang_benediction_1223", "sect_wuliang_recovery_fury_control", "sect_wuliang_recovery_revive_blessing", "sect_wuliang_recovery_pure_bodhi", "sect_wuliang_benediction_fury_control", "sect_wuliang_benediction_revive_blessing", "sect_wuliang_benediction_pure_bodhi"] },
    { name: "般若心经", nativeId: 1013, abilityIds: ["sect_wuliang_recovery_1222", "sect_wuliang_benediction_1222", "sect_wuliang_recovery_pure_chant", "sect_wuliang_benediction_pure_chant"] },
    { name: "立地成佛", nativeId: 1017, abilityIds: [] },
    { name: "华严经", nativeId: 1012, abilityIds: ["sect_wuliang_recovery_1221", "sect_wuliang_benediction_1221", "sect_wuliang_recovery_1202", "sect_wuliang_benediction_1202", "sect_wuliang_recovery_1201", "sect_wuliang_benediction_1201"] },
    { name: "佛渡众生", nativeId: 1014, abilityIds: ["sect_wuliang_recovery_life_guard", "sect_wuliang_recovery_mercy_mark", "sect_wuliang_recovery_circle_of_care", "sect_wuliang_benediction_golden_chant", "sect_wuliang_benediction_circle_of_care", "sect_wuliang_benediction_quiet_step", "sect_wuliang_benediction_life_guard"] },
    { name: "药师经", nativeId: 1016, abilityIds: ["sect_wuliang_recovery_1224", "sect_wuliang_benediction_1224", "sect_wuliang_recovery_spring_dew", "sect_wuliang_recovery_shared_breath", "sect_wuliang_recovery_clear_mind", "sect_wuliang_recovery_steady_pulse", "sect_wuliang_benediction_spring_dew", "sect_wuliang_benediction_shared_breath", "sect_wuliang_benediction_steady_pulse", "sect_wuliang_benediction_clear_mind"] },
  ],
  nanhai_putuo: [
    { name: "金刚怒目", nativeId: 1061, abilityIds: ["sect_nanhai_putuo_spring_rain_2222", "sect_nanhai_putuo_compassion_2222"] },
    { name: "玉净瓶", nativeId: 1066, abilityIds: ["sect_nanhai_putuo_spring_rain_2211", "sect_nanhai_putuo_compassion_2211", "sect_nanhai_putuo_spring_rain_2209", "sect_nanhai_putuo_compassion_2209", "sect_nanhai_putuo_spring_rain_lotus_guard", "sect_nanhai_putuo_compassion_lotus_guard"] },
    { name: "玲珑心", nativeId: 1064, abilityIds: ["sect_nanhai_putuo_spring_rain_2217", "sect_nanhai_putuo_compassion_2217", "sect_nanhai_putuo_spring_rain_compassion_wave", "sect_nanhai_putuo_spring_rain_rain_field", "sect_nanhai_putuo_spring_rain_flowing_step", "sect_nanhai_putuo_compassion_flowing_step", "sect_nanhai_putuo_compassion_rain_field", "sect_nanhai_putuo_compassion_compassion_wave"] },
    { name: "步步生莲", nativeId: 1067, abilityIds: [] },
    { name: "莲花心法", nativeId: 1062, abilityIds: ["sect_nanhai_putuo_spring_rain_2216", "sect_nanhai_putuo_compassion_2216", "sect_nanhai_putuo_spring_rain_rain_touch", "sect_nanhai_putuo_compassion_rain_touch"] },
    { name: "观世音", nativeId: 1063, abilityIds: ["sect_nanhai_putuo_spring_rain_demon_circle", "sect_nanhai_putuo_spring_rain_kindle_life", "sect_nanhai_putuo_compassion_kindle_life"] },
    { name: "自然法术", nativeId: 1065, abilityIds: ["sect_nanhai_putuo_compassion_sun_radiance", "sect_nanhai_putuo_compassion_water_spirit", "sect_nanhai_putuo_compassion_thunder_spirit", "sect_nanhai_putuo_spring_rain_thunder_spirit"] },
  ],
  pansi_ling: [
    { name: "绝情大法", nativeId: 1135, abilityIds: ["sect_pansi_ling_silk_bind_3409", "sect_pansi_ling_mourning_song_3409", "sect_pansi_ling_silk_bind_3418", "sect_pansi_ling_mourning_song_3418", "sect_pansi_ling_silk_bind_3408", "sect_pansi_ling_mourning_song_3408", "sect_pansi_ling_silk_bind_venom_thread", "sect_pansi_ling_mourning_song_venom_thread"] },
    { name: "天蚕变", nativeId: 1133, abilityIds: ["sect_pansi_ling_silk_bind_lament", "sect_pansi_ling_mourning_song_lament", "sect_pansi_ling_silk_bind_silk_step", "sect_pansi_ling_silk_bind_dragging_web", "sect_pansi_ling_mourning_song_silk_step", "sect_pansi_ling_mourning_song_dragging_web"] },
    { name: "镜花水月", nativeId: 1132, abilityIds: ["sect_pansi_ling_silk_bind_3414", "sect_pansi_ling_mourning_song_3414", "sect_pansi_ling_silk_bind_3419", "sect_pansi_ling_mourning_song_3419", "sect_pansi_ling_silk_bind_3407", "sect_pansi_ling_mourning_song_3407", "sect_pansi_ling_silk_bind_threaded_fate", "sect_pansi_ling_mourning_song_threaded_fate", "sect_pansi_ling_silk_bind_3420", "sect_pansi_ling_mourning_song_3420"] },
    { name: "千丝万缕", nativeId: 1136, abilityIds: [] },
    { name: "眉目传情", nativeId: 1131, abilityIds: ["sect_pansi_ling_silk_bind_3417", "sect_pansi_ling_mourning_song_3417", "sect_pansi_ling_silk_bind_3402", "sect_pansi_ling_mourning_song_3402", "sect_pansi_ling_silk_bind_soul_thread", "sect_pansi_ling_mourning_song_soul_thread"] },
    { name: "意乱情迷", nativeId: 1134, abilityIds: ["sect_pansi_ling_silk_bind_heaven_net", "sect_pansi_ling_silk_bind_silk_seal", "sect_pansi_ling_silk_bind_web_slow", "sect_pansi_ling_mourning_song_heaven_net", "sect_pansi_ling_mourning_song_silk_seal", "sect_pansi_ling_mourning_song_web_slow"] },
    { name: "如影随形", nativeId: 1137, guardNet: true, abilityIds: [] },
  ],
  tianmo_li: [
    { name: "刺杀", nativeId: 1042, abilityIds: ["sect_tianmo_li_shadow_strike_fire_thunder_slash", "sect_tianmo_li_shadow_strike_water_earth_slash", "sect_tianmo_li_shadow_strike_night_blade", "sect_tianmo_li_shadow_strike_shadow_backstab"] },
    { name: "肉体锻炼", nativeId: 1045, abilityIds: ["sect_tianmo_li_shadow_strike_illusion_seal", "sect_tianmo_li_swift_seal_illusion_seal"] },
    { name: "精神锻炼", nativeId: 1046, abilityIds: ["sect_tianmo_li_shadow_strike_lure_poison", "sect_tianmo_li_swift_seal_lure_poison", "sect_tianmo_li_swift_seal_shadow_bind", "sect_tianmo_li_swift_seal_darting_slow"] },
    { name: "云隐之术", nativeId: 1047, abilityIds: ["sect_tianmo_li_shadow_strike_vanish_step"] },
    { name: "手里剑", nativeId: 1041, abilityIds: ["sect_tianmo_li_shadow_strike_shadow_fan", "sect_tianmo_li_shadow_strike_silent_kill", "sect_tianmo_li_swift_seal_thousand_needles", "sect_tianmo_li_swift_seal_dark_cut"] },
    { name: "闻金", nativeId: 1043, speed: true, abilityIds: ["sect_tianmo_li_swift_seal_haste_of_night"] },
    { name: "忍法", nativeId: 1044, abilityIds: ["sect_tianmo_li_shadow_strike_1527", "sect_tianmo_li_swift_seal_1527", "sect_tianmo_li_shadow_strike_1508", "sect_tianmo_li_swift_seal_1508", "sect_tianmo_li_shadow_strike_1533", "sect_tianmo_li_swift_seal_venom_ward"] },
  ],
  zhenyuan_wuzhuang: [
    { name: "御剑术", nativeId: 1081, abilityIds: ["sect_zhenyuan_wuzhuang_sword_intent_sword_point", "sect_zhenyuan_wuzhuang_sword_intent_moonlit_break", "sect_zhenyuan_wuzhuang_sword_intent_smoke_reversal", "sect_zhenyuan_wuzhuang_sword_intent_sword_rain", "sect_zhenyuan_wuzhuang_sword_intent_rooted_edge", "sect_zhenyuan_wuzhuang_heavenly_seal_sword_guardian"] },
    { name: "修身养性", nativeId: 1086, abilityIds: ["sect_zhenyuan_wuzhuang_heavenly_seal_star_dust_return"] },
    { name: "混元诀", nativeId: 1085, abilityIds: ["sect_zhenyuan_wuzhuang_heavenly_seal_illusion_spell", "sect_zhenyuan_wuzhuang_heavenly_seal_sun_moon_harmony"] },
    { name: "逍遥游", nativeId: 1087, abilityIds: [] },
    { name: "乾坤诀", nativeId: 1082, abilityIds: ["sect_zhenyuan_wuzhuang_heavenly_seal_heaven_lock", "sect_zhenyuan_wuzhuang_heavenly_seal_sword_spirit"] },
    { name: "神仙道", nativeId: 1083, abilityIds: ["sect_zhenyuan_wuzhuang_sword_intent_life_breath", "sect_zhenyuan_wuzhuang_heavenly_seal_life_breath", "sect_zhenyuan_wuzhuang_heavenly_seal_mana_focus", "sect_zhenyuan_wuzhuang_heavenly_seal_seven_star_revival", "sect_zhenyuan_wuzhuang_heavenly_seal_four_symbols_return"] },
    { name: "易经", nativeId: 1084, abilityIds: ["sect_zhenyuan_wuzhuang_sword_intent_break_seal", "sect_zhenyuan_wuzhuang_sword_intent_purify_poison", "sect_zhenyuan_wuzhuang_heavenly_seal_break_seal", "sect_zhenyuan_wuzhuang_heavenly_seal_purify_poison"] },
  ],
  qixing_fangcun: [
    { name: "圆真诀", nativeId: 1031, abilityIds: ["sect_qixing_fangcun_talisman_guard_dream_sleep", "sect_qixing_fangcun_curse_script_curse_mark", "sect_qixing_fangcun_talisman_guard_talisman_focus"] },
    { name: "长生术", nativeId: 1035, abilityIds: ["sect_qixing_fangcun_talisman_guard_heavenly_seal"] },
    { name: "驱雷咒", nativeId: 1033, abilityIds: ["sect_qixing_fangcun_curse_script_dream_dominion", "sect_qixing_fangcun_talisman_guard_dream_dominion", "sect_qixing_fangcun_curse_script_star_bolt"] },
    { name: "七星步", nativeId: 1037, abilityIds: [] },
    { name: "道德经", nativeId: 1032, abilityIds: ["sect_qixing_fangcun_curse_script_1401", "sect_qixing_fangcun_talisman_guard_1401", "sect_qixing_fangcun_talisman_guard_binding_light", "sect_qixing_fangcun_talisman_guard_divine_seal", "sect_qixing_fangcun_talisman_guard_chaos_seal", "sect_qixing_fangcun_talisman_guard_soul_lock"] },
    { name: "符咒术", nativeId: 1034, abilityIds: ["sect_qixing_fangcun_curse_script_1420", "sect_qixing_fangcun_talisman_guard_1420", "sect_qixing_fangcun_curse_script_1405", "sect_qixing_fangcun_talisman_guard_1405", "sect_qixing_fangcun_curse_script_armor_break", "sect_qixing_fangcun_curse_script_soul_seal", "sect_qixing_fangcun_talisman_guard_armor_break", "sect_qixing_fangcun_talisman_guard_returning_seal"] },
    { name: "净心咒", nativeId: 1036, abilityIds: ["sect_qixing_fangcun_curse_script_taiyi_thunder", "sect_qixing_fangcun_talisman_guard_taiyi_thunder", "sect_qixing_fangcun_curse_script_1421", "sect_qixing_fangcun_talisman_guard_1421"] },
  ],
  wuming_gu: [
    { name: "锋刃纵横", nativeId: 1138, abilityIds: ["sect_wuming_gu_wind_guard_wind_blessing", "sect_wuming_gu_wind_guard_harvest", "sect_wuming_gu_soul_harvest_harvest"] },
    { name: "星罗棋布", nativeId: 1141, abilityIds: ["sect_wuming_gu_wind_guard_1609", "sect_wuming_gu_soul_harvest_1609", "sect_wuming_gu_wind_guard_1607", "sect_wuming_gu_soul_harvest_1607"] },
    { name: "心神安定", nativeId: 1143, abilityIds: ["sect_wuming_gu_wind_guard_soul_rush", "sect_wuming_gu_soul_harvest_soul_rush"] },
    { name: "隐世凡尘", nativeId: 1144, abilityIds: [] },
    { name: "天刀诀", nativeId: 1139, abilityIds: ["sect_wuming_gu_wind_guard_wind_cut", "sect_wuming_gu_soul_harvest_moon_preparation", "sect_wuming_gu_soul_harvest_void_dash", "sect_wuming_gu_soul_harvest_falling_edge"] },
    { name: "寒风术", nativeId: 1140, abilityIds: ["sect_wuming_gu_wind_guard_1613", "sect_wuming_gu_soul_harvest_1613", "sect_wuming_gu_soul_harvest_moon_strike", "sect_wuming_gu_wind_guard_finishing_wind", "sect_wuming_gu_soul_harvest_finishing_wind"] },
    { name: "雪隐微步", nativeId: 1142, abilityIds: ["sect_wuming_gu_wind_guard_1604", "sect_wuming_gu_soul_harvest_1604", "sect_wuming_gu_wind_guard_dance_formation", "sect_wuming_gu_soul_harvest_dance_formation"] },
  ],
  lingyue: [
    { name: "翠华再生", nativeId: 1152, abilityIds: ["sect_lingyue_flowing_light_wulin-spring-dawn", "sect_lingyue_flowing_light_revive", "sect_lingyue_flowing_light_3612", "sect_lingyue_clear_radiance_wulin-spring-dawn", "sect_lingyue_clear_radiance_revive", "sect_lingyue_clear_radiance_3612"] },
    { name: "兽血沸腾", nativeId: 1155, abilityIds: ["sect_lingyue_flowing_light_moon-curse-chain", "sect_lingyue_flowing_light_moon-blessing", "sect_lingyue_clear_radiance_moon-curse-chain", "sect_lingyue_clear_radiance_moon-blessing"] },
    { name: "流光溢彩", nativeId: 1157, abilityIds: ["sect_lingyue_flowing_light_draw-moon-mark", "sect_lingyue_flowing_light_3602", "sect_lingyue_clear_radiance_draw-moon-mark", "sect_lingyue_clear_radiance_3602"] },
    { name: "云林神隐", nativeId: 1158, abilityIds: [] },
    { name: "兽灵庇佑", nativeId: 1153, abilityIds: ["sect_lingyue_flowing_light_bai-jie", "sect_lingyue_flowing_light_moon-curse-assault", "sect_lingyue_flowing_light_3615", "sect_lingyue_clear_radiance_bai-jie", "sect_lingyue_clear_radiance_moon-curse-assault", "sect_lingyue_clear_radiance_3615"] },
    { name: "飞花古神", nativeId: 1154, abilityIds: ["sect_lingyue_flowing_light_dance-formation", "sect_lingyue_flowing_light_moon-curse-guard", "sect_lingyue_flowing_light_3614", "sect_lingyue_clear_radiance_dance-formation", "sect_lingyue_clear_radiance_moon-curse-guard", "sect_lingyue_clear_radiance_3614"] },
    { name: "荆棘突刺", nativeId: 1156, abilityIds: ["sect_lingyue_flowing_light_butterfly-dance", "sect_lingyue_clear_radiance_butterfly-dance"] },
  ],
  guigu: [
    { name: "纵横捭阖", nativeId: 1145, abilityIds: [] },
    { name: "无懈可击", nativeId: 1148, abilityIds: ["sect_guigu_crossfire_1712", "sect_guigu_stargazing_1712", "sect_guigu_crossfire_morning_shield", "sect_guigu_stargazing_morning_shield"] },
    { name: "七星落", nativeId: 1150, abilityIds: ["sect_guigu_crossfire_1714", "sect_guigu_stargazing_1714", "sect_guigu_crossfire_rock_strike", "sect_guigu_stargazing_rock_strike"] },
    { name: "远交近攻", nativeId: 1151, abilityIds: [] },
    { name: "电光火石", nativeId: 1146, abilityIds: ["sect_guigu_crossfire_1715", "sect_guigu_stargazing_1715", "sect_guigu_crossfire_star_thunder", "sect_guigu_stargazing_star_thunder"] },
    { name: "道法自然", nativeId: 1147, abilityIds: ["sect_guigu_crossfire_cleansing_dust", "sect_guigu_stargazing_cleansing_dust"] },
    { name: "星象无常", nativeId: 1149, abilityIds: ["sect_guigu_crossfire_1716", "sect_guigu_stargazing_1716", "sect_guigu_crossfire_1713", "sect_guigu_stargazing_1713", "sect_guigu_crossfire_star_eclipse", "sect_guigu_stargazing_star_eclipse"] },
  ],
  youming_difu: [
    { name: "转生诀", nativeId: 1121, abilityIds: ["sect_youming_difu_dominion_death_tether", "sect_youming_difu_dominion_soul_reap", "sect_youming_difu_spirit_link_death_tether", "sect_youming_difu_spirit_link_soul_exorcism", "sect_youming_difu_nether_king_death_tether", "sect_youming_difu_nether_king_soul_reap"] },
    { name: "控尸术", nativeId: 1126, abilityIds: ["sect_youming_difu_spirit_link_3322", "sect_youming_difu_dominion_3310", "sect_youming_difu_spirit_link_3310", "sect_youming_difu_nether_king_3310", "sect_youming_difu_dominion_corpse_blast", "sect_youming_difu_dominion_underworld_mark", "sect_youming_difu_spirit_link_corpse_blast", "sect_youming_difu_spirit_link_soul_fade", "sect_youming_difu_nether_king_corpse_blast", "sect_youming_difu_nether_king_underworld_mark"] },
    { name: "招魂幡", nativeId: 1125, abilityIds: ["sect_youming_difu_dominion_death_contract", "sect_youming_difu_dominion_dark_tether", "sect_youming_difu_dominion_dark_aura", "sect_youming_difu_spirit_link_death_contract", "sect_youming_difu_spirit_link_ghost_step", "sect_youming_difu_spirit_link_dark_aura", "sect_youming_difu_nether_king_death_contract", "sect_youming_difu_nether_king_dark_aura"] },
    { name: "百鬼夜行", nativeId: 1127, abilityIds: [] },
    { name: "生死簿", nativeId: 1122, abilityIds: ["sect_youming_difu_dominion_life_death_judgment", "sect_youming_difu_dominion_nether_strike", "sect_youming_difu_dominion_shura_hunt", "sect_youming_difu_spirit_link_shura_hunt", "sect_youming_difu_spirit_link_life_death_judgment", "sect_youming_difu_nether_king_life_death_judgment", "sect_youming_difu_nether_king_nether_strike", "sect_youming_difu_nether_king_shura_hunt"] },
    { name: "拘魂引", nativeId: 1123, abilityIds: ["sect_youming_difu_dominion_impermanence_call", "sect_youming_difu_spirit_link_underworld_bolt", "sect_youming_difu_nether_king_impermanence_call", "sect_youming_difu_nether_king_underworld_bolt"] },
    { name: "通灵诀", nativeId: 1124, abilityIds: ["sect_youming_difu_dominion_weakening_call", "sect_youming_difu_spirit_link_spirit_call", "sect_youming_difu_dominion_soul_journey", "sect_youming_difu_spirit_link_soul_journey", "sect_youming_difu_nether_king_soul_journey"] },
  ],
};

const SLOT_BY_ABILITY = new Map<string, number>(
  Object.values(SECT_BIG_SKILLS).flatMap(skills => skills.flatMap((skill, slot) => skill.abilityIds.map(id => [id, slot] as const))),
);

/** Which major skill slot a sect move belongs to; empty when it is not a sect move. */
export function sectBigSkillSlot(abilityId: string): number | undefined {
  return SLOT_BY_ABILITY.get(abilityId);
}

/** Slot of tianmo li "wenjin"; other sects have no speed slot. */
export function sectSpeedSlot(sectId: string | undefined): number | undefined {
  const index = sectId ? SECT_BIG_SKILLS[sectId as SectId]?.findIndex(skill => skill.speed) : -1;
  return index === undefined || index < 0 ? undefined : index;
}

/** Slot of pansi ling "ruying suixing"; other sects have no guard-web slot. */
export function sectGuardNetSlot(sectId: string | undefined): number | undefined {
  const index = sectId ? SECT_BIG_SKILLS[sectId as SectId]?.findIndex(skill => skill.guardNet) : -1;
  return index === undefined || index < 0 ? undefined : index;
}

export function emptySectSkillLevels(): number[] {
  return Array<number>(SECT_BIG_SKILL_COUNT).fill(0);
}
