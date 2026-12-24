import type { AbilityDefinition, BossScriptId, StarBossSkillKind, StarBossSkillParams } from "./types";

/**
 * Phase changes of the Tiangang and Yijie Taoxing bosses: at the threshold the boss shouts first, then casts the announced
 * ultimate next round, leaving players one round to respond (defend, heal, protect).
 * Each of the thirty-six Tiangang stars maps to a set based on its main monster's traits in Fantasy Westward Journey, using
 * player observations from public material (the Yezizhu Tiangang star guide and the 17173 Tiangang guide). Mechanics WEGO
 * lacks, such as summons, energy bars, weather and linked monsters, are approximated with existing resolution of the same
 * effect (reviving fallen allies, casting by round, power rising or falling per cast, and so on). The guides give no original
 * lines or exact values, so lines, thresholds, round intervals and power are WEGO settings, not native values.
 */

/** Power of the announced ultimate: group and Zhenmo boss group spells both 240, single target 320 (WEGO setting). */
export const STAR_BOSS_SPELL_POWER = 240;
export const STAR_BOSS_SINGLE_POWER = 320;
/** Share of max HP restored when reviving a fallen ally. */
export const STAR_BOSS_REVIVE_HP_BPS = 5_000;
/** Damage reduction (basis points) for six-star "Shen" Yijie Taoxing and Tianshang before the phase change, so players cannot just focus the boss. */
export const STAR_BOSS_GUARD_BPS = 8_000;

export interface BossPhase {
  id: string;
  /** Voice lines are looked up by "speaker + line", so the speaker is fixed and does not change with star level or battlefield name. */
  speaker: string;
  line: string;
  /**
   * When to shout: once when own HP ratio is at most `hpAtMost`; every `every` rounds when `round % every === offset`;
   * once on round `round`; once when all allied characters other than itself are down (`alliesDown`);
   * when an allied character goes down (`allyDown`: each shouts for every fallen ally, first only for the first);
   * when at least `foesSealedAtLeast` opposing units are sealed, with at least `cooldown` rounds between shouts.
   */
  trigger:
    | { hpAtMost: number } | { every: number; offset: number } | { round: number } | { alliesDown: true }
    | { allyDown: "each" | "first" } | { foesSealedAtLeast: number; cooldown: number };
  /** Ultimate cast next round; when absent, the boss only shouts. */
  abilityId?: string;
  /** On the shout, names one enemy character; next round's ultimate hits them. */
  mark?: true;
  /** After the shout, the ultimate recurs every this many rounds (first in the round after the shout); when absent, cast once. */
  repeatEvery?: number;
  /** If the ultimate is blocked by a seal, retry every round until it is cast. */
  retryUntilCast?: true;
  /** Damage reduction (basis points) on the boss before the phase change: with an ultimate, until it is cast; without one, until the shout. */
  guardBps?: number;
  /** Before the shout the boss only defends and does not act (Tianjian: leave it alone and it leaves you alone). */
  idleBefore?: true;
  /** After the shout the boss only uses its highest-power damage skill. */
  berserk?: true;
}

const TIANYOU_LINE = "承天之佑，是生是死，由天来定！";
const TIANWEI_DRAIN_LINE = "你们的法力，借我一用！";
const TIANLAO_LINE = "入我天牢，动弹不得！";
const GUIWEI_LINE = "天星不灭！倒下的，都给我站起来！";

/** The thirty-six Tiangang stars: keys are star names (map names); stars that differ at six stars get an extra "name:six-star" entry. */
const TIANGANG: Readonly<Record<string, readonly BossPhase[]>> = {
  // Tiankui: the main monster tells you in advance what it seals next round, and seals for only one round.
  天魁星: [{ id: "fengyin", speaker: "天魁星", line: "下一回合，你们谁也别想出手！", trigger: { every: 2, offset: 1 }, abilityId: "star_tiankui_fengyin" }],
  // Tiangang: no guide data; WEGO design is a group physical ultimate after half HP.
  天罡星: [{ id: "zhengqi", speaker: "天罡星", line: "天罡在上，正气荡尽群邪！", trigger: { hpAtMost: 0.5 }, abilityId: "star_tiangang_zhengqi" }],
  // Tianji: Tianlei Gungun when energy is full.
  天机星: [{ id: "tianlei", speaker: "天机星", line: "天机已现——天雷滚滚！", trigger: { every: 3, offset: 2 }, abilityId: "star_tianji_tianlei" }],
  // Tianxian: seals two at first speed, one when energy is low.
  天闲星: [{ id: "xianyun", speaker: "天闲星", line: "闲来无事，锁你两人玩玩。", trigger: { every: 2, offset: 1 }, abilityId: "star_tianxian_suo" }],
  // Tianyong: casts four moves in sequence after taking damage.
  天勇星: [
    { id: "silian", speaker: "天勇星", line: "伤我者，先吃我四拳！", trigger: { hpAtMost: 0.8 }, abilityId: "star_tianyong_silian", mark: true },
    { id: "leiting", speaker: "天勇星", line: "雷霆万钧，给我落！", trigger: { hpAtMost: 0.6 }, abilityId: "star_tianyong_leiting" },
    { id: "cuimian", speaker: "天勇星", line: "都给我睡下！", trigger: { hpAtMost: 0.4 }, abilityId: "star_tianyong_cuimian" },
    { id: "baizhua", speaker: "天勇星", line: "百爪狂杀——！", trigger: { hpAtMost: 0.2 }, abilityId: "star_tianyong_baizhua", mark: true },
  ],
  // Tianxiong: four weather energies, fire, thunder, water and wood.
  天雄星: [{ id: "tianqi", speaker: "天雄星", line: "风雨雷火，听我号令！", trigger: { hpAtMost: 0.5 }, abilityId: "star_tianxiong_tianqi" }],
  // Tianmeng: seals magic treasures and items at first speed.
  天猛星: [{ id: "fengbao", speaker: "天猛星", line: "法宝道具？今日一样也别想用！", trigger: { every: 3, offset: 2 }, abilityId: "star_tianmeng_fengbao" }],
  // Tianwei: the more linked monsters on the field, the harder the ultimate hits.
  天威星: [{ id: "tianwei", speaker: "天威星", line: "兄弟们都在，天威便在！", trigger: { every: 4, offset: 3 }, abilityId: "star_tianwei_zhennu" }],
  // Tianying: heals the minions while it has energy.
  天英星: [{ id: "kumu", speaker: "天英星", line: "枯木逢春，弟兄们再撑一撑！", trigger: { hpAtMost: 0.5 }, abilityId: "star_tianying_kumu" }],
  // Tiangui: summons a phoenix every three rounds that self-destructs if not killed.
  天贵星: [{ id: "fenghuang", speaker: "天贵星", line: "凤凰涅槃，与你们同归于尽！", trigger: { every: 3, offset: 2 }, abilityId: "star_tiangui_fenghuang" }],
  // Tianfu: summons five waves of minions in a row; here it revives fallen allies in three stages instead.
  天富星: [
    { id: "boyi", speaker: "天富星", line: "来人，再来一波！", trigger: { hpAtMost: 0.75 }, abilityId: "star_tianfu_zhaohuan" },
    { id: "boer", speaker: "天富星", line: "还有一波，给我上！", trigger: { hpAtMost: 0.5 }, abilityId: "star_tianfu_zhaohuan" },
    { id: "bosan", speaker: "天富星", line: "最后一波，全都给我上！", trigger: { hpAtMost: 0.25 }, abilityId: "star_tianfu_zhaohuan" },
  ],
  // Tianman: "water overflows when full", hits the highest-HP target for 60% of current HP.
  天满星: [{ id: "shuiman", speaker: "天满星", line: "水满则溢，你那满身气血，分我六成！", trigger: { every: 3, offset: 1 }, abilityId: "star_tianman_shuiman" }],
  // Tiangu: an ultimate every few rounds; damage doubles for each person fewer.
  天孤星: [{ id: "guxing", speaker: "天孤星", line: "孤星照命，你们谁也逃不掉。", trigger: { every: 4, offset: 3 }, abilityId: "star_guxing_zhaoming" }],
  // Tianshang: the main monster does not act while minions live; after they die it learns their skills.
  天伤星: [{ id: "chuangong", speaker: "天伤星", line: "你们的力量……如今都归我了！", trigger: { alliesDown: true }, guardBps: STAR_BOSS_GUARD_BPS, berserk: true }],
  // Tianli: three main monsters take turns hitting everyone every three rounds.
  天立星: [{ id: "sancai", speaker: "天立星", line: "三才轮转，这一剑轮到我！", trigger: { every: 3, offset: 2 }, abilityId: "star_tianli_sancai" }],
  // Tianjie: clones, damage keeps rising.
  天捷星: [{ id: "yuezhan", speaker: "天捷星", line: "越打越痛快，再来！", trigger: { every: 3, offset: 2 }, abilityId: "star_tianjie_yuezhan" }],
  // Tian'an: the less energy, the fewer targets hit.
  天暗星: [{ id: "feisha", speaker: "天暗星", line: "天色暗了……飞沙走石，起！", trigger: { hpAtMost: 0.5 }, abilityId: "star_feisha_zoushi", repeatEvery: 2 }],
  // Tianyou: names a target, full HP or double HP loss.
  天佑星: [{ id: "chengtian", speaker: "天佑星", line: TIANYOU_LINE, trigger: { every: 3, offset: 2 }, abilityId: "star_chengtian_zhiyou", mark: true }],
  // Guide: six-star Tianyou's Chengtian Zhi You becomes once every two rounds and hits everyone.
  "天佑星:六星": [{ id: "chengtian", speaker: "天佑星", line: TIANYOU_LINE, trigger: { every: 2, offset: 1 }, abilityId: "star_chengtian_zhiyou_all" }],
  // Tiankong: summons five fog units.
  天空星: [{ id: "dawu", speaker: "天空星", line: "大雾起，倒下的都回来！", trigger: { hpAtMost: 0.6 }, abilityId: "star_tiankong_dawu" }],
  // Tiansu: five linked monsters in the back row, no special mechanic.
  天速星: [{ id: "kuai", speaker: "天速星", line: "快！再快一点，看你们跟不跟得上！", trigger: { hpAtMost: 0.5 }, berserk: true }],
  // Tianyi: transforms in turn into turtle, monkey and alien, rotating physical and magic resistance.
  天异星: [{ id: "bianshen", speaker: "天异星", line: "变！这回看你们打不打得动！", trigger: { every: 2, offset: 1 }, abilityId: "star_tianyi_bianshen" }],
  // Tiansha: combo attacks after taking enough damage.
  天杀星: [{ id: "shaqi", speaker: "天杀星", line: "杀气已满，下一刀，取你性命！", trigger: { hpAtMost: 0.6 }, abilityId: "star_shaqi_manyi", mark: true }],
  // Tianwei (drain): drains everyone's MP at the start.
  天微星: [{ id: "xilan", speaker: "天微星", line: TIANWEI_DRAIN_LINE, trigger: { round: 1 }, abilityId: "star_tianwei_xilan" }],
  // Guide: six-star Tianwei drains all MP on entry, then Longyin every round.
  "天微星:六星": [
    { id: "xilan", speaker: "天微星", line: TIANWEI_DRAIN_LINE, trigger: { round: 1 }, abilityId: "star_tianwei_xilan" },
    { id: "longyin", speaker: "天微星", line: "龙吟九霄！", trigger: { round: 2 }, abilityId: "star_tianwei_longyin", repeatEvery: 1 },
  ],
  // Tianjiu: keeps sealing special skills.
  天究星: [{ id: "fengji", speaker: "天究星", line: "特技？下一回合一招也放不出来！", trigger: { every: 2, offset: 1 }, abilityId: "star_tianjiu_fengji" }],
  // Tiantui: hits ten and drains MP.
  天退星: [{ id: "haolan", speaker: "天退星", line: "退无可退，那就把你们的法力也耗干！", trigger: { hpAtMost: 0.5 }, abilityId: "star_tiantui_haolan" }],
  // Tianshou: the main monster speaks when its HP drops far enough, then hits everyone hard next round.
  天寿星: [{ id: "shoujin", speaker: "天寿星", line: "寿数将尽？那就拉你们一起归西！", trigger: { hpAtMost: 0.5 }, abilityId: "star_shoujin_tiannian" }],
  // Tianjian: if you do not touch the main monster, it does not move.
  天剑星: [{ id: "jianqi", speaker: "天剑星", line: "谁敢动我？剑来！", trigger: { hpAtMost: 0.9 }, abilityId: "star_tianjian_jianqi", idleBefore: true }],
  // Tianping: Shesheng Quyi at first speed, saving the lowest-HP minion.
  天平星: [{ id: "junheng", speaker: "天平星", line: "均衡之道，伤一个，补一个！", trigger: { every: 2, offset: 1 }, abilityId: "star_tianping_shesheng" }],
  // Tianzui: keeps summoning minions until it dies.
  天罪星: [{ id: "lunhui", speaker: "天罪星", line: "罪业未消，倒下的再站起来！", trigger: { every: 3, offset: 2 }, abilityId: "star_tianzui_lunhui" }],
  // Tiansun: names one person each round; when a minion dies, super Lipi on that person.
  天损星: [{ id: "lipi", speaker: "天损星", line: "兄弟的仇，算在你头上！", trigger: { allyDown: "each" }, abilityId: "star_tiansun_lipi", mark: true }],
  // Tianbai: when the son in the front row dies, the father in the back row takes revenge.
  天败星: [{ id: "baochou", speaker: "天败星", line: "谁伤了我儿？我要你偿命！", trigger: { allyDown: "first" }, abilityId: "star_tianbai_baochou", mark: true }],
  // Tianlao: seals at first speed for only one round; seals two at six stars.
  天牢星: [{ id: "tianlao", speaker: "天牢星", line: TIANLAO_LINE, trigger: { every: 2, offset: 1 }, abilityId: "star_tianlao_feng" }],
  "天牢星:六星": [{ id: "tianlao", speaker: "天牢星", line: TIANLAO_LINE, trigger: { every: 2, offset: 1 }, abilityId: "star_tianlao_feng_top" }],
  // Tianhui: keeps hitting everyone, fiercer the fuller its energy.
  天慧星: [{ id: "huijian", speaker: "天慧星", line: "慧光所至，群邪俱斩！", trigger: { every: 2, offset: 1 }, abilityId: "star_tianhui_huijian" }],
  // Tianbao: fixed damage at first speed, halved after half HP, followed by a single-target burn.
  天暴星: [{ id: "baonu", speaker: "天暴星", line: "暴怒之火，烧尽一切！", trigger: { every: 3, offset: 2 }, abilityId: "star_tianbao_baonu" }],
  // Tianku: keeps sealing summons.
  天哭星: [{ id: "kuhun", speaker: "天哭星", line: "你的宝宝，也该哭一哭了。", trigger: { every: 2, offset: 1 }, abilityId: "star_tianku_kuhun" }],
  // Tianqiao: seals its opposite; when enough people are sealed, casts the talisman explosion ultimate.
  天巧星: [{ id: "fuzhou", speaker: "天巧星", line: "封得住你，也炸得死你！", trigger: { foesSealedAtLeast: 3, cooldown: 3 }, abilityId: "star_tianqiao_fuzhou" }],
};

export const BOSS_SCRIPTS: Readonly<Record<BossScriptId, readonly BossPhase[]>> = {
  ...Object.fromEntries(Object.entries(TIANGANG).map(([name, phases]) => [`tiangang:${name}`, phases])),
  // Stargazer: one set for each of the three world bosses.
  "stargazer:huntian": [
    { id: "guizhua", speaker: "浑天星官", line: "星轨所指，你的魂魄归我了！", trigger: { every: 2, offset: 1 }, abilityId: "stargazer_huntian_guizhua", mark: true },
    { id: "jizhuan", speaker: "浑天星官", line: "浑天星轨，随我疾转！", trigger: { hpAtMost: 0.3 }, berserk: true },
  ],
  // Sealing it in the round after the shout stops Zhoutian Xingtu from being cast; it is not cast later.
  "stargazer:sixing": [
    { id: "xingtu", speaker: "司星天君", line: "星图既展，万象皆落！", trigger: { every: 3, offset: 2 }, abilityId: "stargazer_sixing_xingtu" },
  ],
  // 50% damage reduction before half HP; after the half-HP shout breaks its restraint, no reduction and only its strongest damage.
  "stargazer:tianwai": [
    { id: "pojie", speaker: "天外守望者", line: "守望万古，今日破戒！", trigger: { hpAtMost: 0.5 }, guardBps: 5_000, berserk: true },
    { id: "juquan", speaker: "天外守望者", line: "天外一拳，接得住吗？", trigger: { every: 3, offset: 2 }, abilityId: "stargazer_tianwai_juquan", mark: true },
  ],
  // Yijie Taoxing: the slot-one boss shouts when all other heavenly stars are down and revives them all next round; if sealed, it retries every round.
  // Tribulation finale: on round 4 the boss warns that every linked monster shares damage from round 5 (life-link tower mechanic).
  "tribulation:riyan": [{ id: "lianjie", speaker: "日魇", line: "下一回合起，我等性命相连，伤一个便是伤全部！", trigger: { round: 4 } }],
  "yijie-mo": [{ id: "guiwei", speaker: "异界逃星", line: GUIWEI_LINE, trigger: { alliesDown: true }, abilityId: "star_dixing_guiwei", retryUntilCast: true }],
  // Six-star "Shen" takes heavily reduced damage until it casts Dixing Guiwei, so players must clear the other heavenly stars first.
  "yijie-shen": [
    { id: "guiwei", speaker: "异界逃星", line: GUIWEI_LINE, trigger: { alliesDown: true }, abilityId: "star_dixing_guiwei", retryUntilCast: true, guardBps: STAR_BOSS_GUARD_BPS },
    { id: "xingyun", speaker: "异界逃星", line: "既已逃出异界，便不会再回去！", trigger: { hpAtMost: 0.25 }, abilityId: "star_xingyun", repeatEvery: 1 },
  ],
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
