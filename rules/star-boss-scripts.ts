import type { AbilityDefinition, BossScriptId, StarBossSkillKind, StarBossSkillParams } from "./types";

import { getBossScriptsConfig, type BossPhaseConfig } from "./config-loader";

/**
 * Phase changes of the Tiangang and Yijie Taoxing bosses: at the threshold the boss shouts first, then casts the announced
 * ultimate next round, leaving players one round to respond (defend, heal, protect).
 * The phase tables, their basis and the shared numbers live in config/units/boss-scripts.yaml; this module keeps the
 * ultimate definitions and the lookup functions.
 */
const bossConfig = getBossScriptsConfig();

/** Power of the announced ultimate: group spells and single target (WEGO setting, boss-scripts.yaml). */
export const STAR_BOSS_SPELL_POWER = bossConfig.constants.spellPower;
export const STAR_BOSS_SINGLE_POWER = bossConfig.constants.singlePower;
/** Share of max HP restored when reviving a fallen ally. */
export const STAR_BOSS_REVIVE_HP_BPS = bossConfig.constants.reviveHpBps;
/** Damage reduction (basis points) for six-star "Shen" Yijie Taoxing and Tianshang before the phase change, so players cannot just focus the boss. */
export const STAR_BOSS_GUARD_BPS = bossConfig.constants.guardBps;

/** One boss phase; fields are described in config/units/boss-scripts.schema.ts. */
export type BossPhase = BossPhaseConfig;

export const BOSS_SCRIPTS: Readonly<Record<BossScriptId, readonly BossPhase[]>> = {
  ...Object.fromEntries(Object.entries(bossConfig.tiangang).map(([name, phases]) => [`tiangang:${name}`, phases])),
  ...bossConfig.scripts,
};

/** Tiangang bosses get scripts by star name, active at five and six stars; stars that differ at six stars use the six-star entry. */
export function tiangangBossScript(star: number, memberName: string): BossScriptId | undefined {
  if (star < 5) return undefined;
  const top = `tiangang:${memberName}:六星`;
  if (star >= 6 && BOSS_SCRIPTS[top]) return top;
  return BOSS_SCRIPTS[`tiangang:${memberName}`] ? `tiangang:${memberName}` : undefined;
}

export function yijieBossScript(star: number): BossScriptId | undefined {
  return star >= 6 ? "yijie-shen" : star === 5 ? "yijie-mo" : undefined;
}

export function bossPhase(script: BossScriptId, phaseId: string): BossPhase | undefined {
  return BOSS_SCRIPTS[script]?.find((phase) => phase.id === phaseId);
}

/** All shout lines; the voice-over script is generated from this. */
export function bossShoutLines(): Array<{ speaker: string; line: string }> {
  const lines = new Map<string, { speaker: string; line: string }>();
  for (const phases of Object.values(BOSS_SCRIPTS)) {
    for (const { speaker, line } of phases) lines.set(`${speaker}\n${line}`, { speaker, line });
  }
  return [...lines.values()];
}

/** Boss ultimate targeting all enemies (default), one (named or random), or no target. */
function bossSkill(
  id: string,
  label: string,
  description: string,
  skill: StarBossSkillKind,
  params: StarBossSkillParams = {},
  target: "all" | "single" | "none" = "all",
  extra: Partial<AbilityDefinition> = {},
): AbilityDefinition {
  return {
    id, label, description, tags: ["spell"], mpCost: 0, targetSide: target === "none" ? "none" : "enemy",
    maximumTargets: target === "all" ? 10 : target === "single" ? 1 : 0,
    ...(target === "all" ? { targetSelection: "all-enemies" as const } : {}),
    effect: { kind: "starBossSkill", skill, ...(Object.keys(params).length > 0 ? { params } : {}) }, ...extra,
  };
}

const PHYSICAL = { tags: ["physical"] } as Partial<AbilityDefinition>;
const SUPPORT = { tags: ["support"] } as Partial<AbilityDefinition>;

export const starBossAbilities: Record<string, AbilityDefinition> = Object.fromEntries([
  bossSkill("star_shaqi_manyi", "杀气满溢", "对喊话时点名的目标连续普通攻击5次；目标倒下即停。", "multiHit", { count: 5 }, "single", PHYSICAL),
  bossSkill("star_shoujin_tiannian", "寿尽天年", "对敌方全体连续造成两次法术伤害。", "groupSpell", { count: 2 }),
  bossSkill("star_guxing_zhaoming", "孤星照命", "对敌方全体造成法术伤害；敌方每有一名人物倒地，伤害翻一倍。", "guxing"),
  bossSkill("star_chengtian_zhiyou", "承天之佑", "对喊话时点名的目标：一半几率回满气血，一半几率受到加倍的法术伤害。", "chengtian", {}, "single"),
  bossSkill("star_chengtian_zhiyou_all", "承天之佑", "对敌方全体逐个判定：一半几率回满气血，一半几率受到加倍的法术伤害。", "chengtian"),
  bossSkill("star_feisha_zoushi", "飞沙走石", "对敌方全体造成土属性法术伤害。", "groupSpell", {}, "all", { element: "earth" }),
  bossSkill("star_dixing_guiwei", "地星归位", "扶起己方所有倒地的天星人物，恢复一半气血。", "revive", {}, "none", SUPPORT),
  bossSkill("star_xingyun", "星陨", "对敌方全体造成法术伤害。", "groupSpell"),
  bossSkill("star_tiankui_fengyin", "天魁锁令", "随机封印敌方3个单位1回合。", "seal", { count: 3, rounds: 1 }, "all", { tags: ["control"] }),
  bossSkill("star_tiangang_zhengqi", "天罡正气", "对敌方全体造成物理伤害。", "groupPhysical", {}, "all", PHYSICAL),
  bossSkill("star_tianji_tianlei", "天雷滚滚", "对敌方全体造成雷属性法术伤害。", "groupSpell", {}, "all", { element: "thunder" }),
  bossSkill("star_tianxian_suo", "闲云锁", "随机封印敌方2个单位1回合；自身气血不高于一半时只封1个。", "seal", { count: 2, countWhenHurt: 1, rounds: 1 }, "all", { tags: ["control"] }),
  bossSkill("star_tianyong_silian", "四连击", "对喊话时点名的目标连续普通攻击4次。", "multiHit", { count: 4 }, "single", PHYSICAL),
  bossSkill("star_tianyong_leiting", "雷霆万钧", "对敌方全体造成雷属性法术伤害。", "groupSpell", {}, "all", { element: "thunder" }),
  bossSkill("star_tianyong_cuimian", "群体催眠", "使敌方全体陷入浅睡2回合，受到伤害即醒。", "groupStatus", { statusId: "lightSleep", rounds: 2 }, "all", { tags: ["control"] }),
  bossSkill("star_tianyong_baizhua", "百爪狂杀", "对喊话时点名的目标造成三倍的物理伤害。", "multiHit", { count: 1, multiplierBps: 30_000 }, "single", PHYSICAL),
  bossSkill("star_tianxiong_tianqi", "呼风唤雨", "随机唤来一种天气：火——敌方全体固定伤害；雷——敌方全体雷属性法术伤害；水——己方全体回复三成气血。", "weather",
    { perLevel: 6, hpBps: 3_000 }),
  bossSkill("star_tianmeng_fengbao", "封宝", "敌方全体1回合不能使用道具。", "groupStatus", { statusId: "itemSealed", rounds: 1 }, "all", { tags: ["control"] }),
  bossSkill("star_tianwei_zhennu", "天威震怒", "对敌方全体造成固定伤害；己方在场的人物越多，伤害越高。", "fixedGroup", { perLevel: 5, perAlly: true }),
  bossSkill("star_tianying_kumu", "枯木逢春", "己方全体回复三成气血。", "groupHeal", { hpBps: 3_000 }, "none", SUPPORT),
  bossSkill("star_tiangui_fenghuang", "凤凰涅槃", "凤凰自爆，对敌方全体造成固定伤害。", "fixedGroup", { perLevel: 8 }, "all", { element: "fire" }),
  bossSkill("star_tianfu_zhaohuan", "唤来小弟", "扶起己方所有倒地的人物，恢复一半气血。", "revive", {}, "none", SUPPORT),
  bossSkill("star_tianman_shuiman", "水满则溢", "对敌方气血最高的单位造成其当前气血六成的伤害。", "currentHpStrike", { hpBps: 6_000 }, "all", { element: "water" }),
  bossSkill("star_tianli_sancai", "三才剑阵", "对敌方全体造成法术伤害。", "groupSpell"),
  bossSkill("star_tianjie_yuezhan", "越战越勇", "对敌方全体造成法术伤害；本场每多放过一次，威力提高五成。", "groupSpell", { powerStepBps: 5_000 }),
  bossSkill("star_tiankong_dawu", "大雾重生", "扶起己方所有倒地的人物，恢复一半气血。", "revive", {}, "none", SUPPORT),
  bossSkill("star_tianyi_bianshen", "变身", "变身两回合：单数回合变乌龟，受到的法术伤害大减；双数回合变猴子，受到的物理伤害大减。", "bianshen",
    { hpBps: 7_000, rounds: 2 }, "none", SUPPORT),
  bossSkill("star_tianwei_xilan", "吸蓝", "吸干敌方全体的魔法。", "manaDrain"),
  bossSkill("star_tianwei_longyin", "龙吟", "对敌方全体造成法术伤害。", "groupSpell"),
  bossSkill("star_tianjiu_fengji", "封特技", "封住敌方全体的怒气技能1回合。", "seal", { count: 10, restriction: "rage", rounds: 1 }, "all", { tags: ["control"] }),
  bossSkill("star_tiantui_haolan", "耗蓝", "对敌方全体造成法术伤害，并扣除一成魔法上限的魔法。", "groupSpell", { mpDrainBps: 1_000 }),
  bossSkill("star_tianjian_jianqi", "剑气纵横", "对敌方全体造成物理伤害。", "groupPhysical", {}, "all", PHYSICAL),
  bossSkill("star_tianping_shesheng", "舍生取义", "为己方气血比例最低的单位回满气血。", "healLowest", {}, "none", SUPPORT),
  bossSkill("star_tianzui_lunhui", "罪业轮回", "扶起己方所有倒地的人物，恢复一半气血。", "revive", {}, "none", SUPPORT),
  bossSkill("star_tiansun_lipi", "超级力劈", "对喊话时点名的目标造成其气血上限三分之二的固定伤害。", "maxHpStrike", { hpBps: 6_667 }, "single", PHYSICAL),
  bossSkill("star_tianbai_baochou", "报仇", "对喊话时点名的目标连续普通攻击2次。", "multiHit", { count: 2 }, "single", PHYSICAL),
  bossSkill("star_tianlao_feng", "日月乾坤", "随机封印敌方1个单位的全部行动1回合。", "seal", { count: 1, rounds: 1 }, "all", { tags: ["control"] }),
  bossSkill("star_tianlao_feng_top", "日月乾坤", "随机封印敌方2个单位的全部行动1回合。", "seal", { count: 2, rounds: 1 }, "all", { tags: ["control"] }),
  bossSkill("star_tianhui_huijian", "慧剑群斩", "对敌方全体造成法术伤害；本场每多放过一次，威力降低两成，最低四成。", "groupSpell", { powerStepBps: -2_000 }),
  bossSkill("star_tianbao_baonu", "暴怒之火", "对敌方全体造成等级×10的固定伤害（自身气血不高于一半时减半），再灼烧随机一名目标5回合。", "fixedGroup",
    { perLevel: 10, halveWhenHurt: true, burnRounds: 5 }, "all", { element: "fire" }),
  bossSkill("star_tianku_kuhun", "哭魂锁", "随机封印敌方2只召唤兽1回合。", "seal", { count: 2, targetKind: "summon", rounds: 1 }, "all", { tags: ["control"] }),
  bossSkill("stargazer_huntian_guizhua", "鬼爪撕魂", "对喊话时点名的目标造成三倍的物理伤害。", "multiHit", { count: 1, multiplierBps: 30_000 }, "single", PHYSICAL),
  bossSkill("stargazer_sixing_xingtu", "周天星图", "对敌方全体连续造成两次法术伤害。", "groupSpell", { count: 2 }),
  bossSkill("stargazer_tianwai_juquan", "天外巨拳", "对喊话时点名的目标造成两倍半的物理伤害。", "multiHit", { count: 1, multiplierBps: 25_000 }, "single", PHYSICAL),
  bossSkill("star_tianqiao_fuzhou", "符咒爆炸", "对敌方全体造成固定伤害。", "fixedGroup", { perLevel: 24 }),
].map((definition) => [definition.id, definition]));
