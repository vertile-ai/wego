import { getSectSoulFormulas } from "./soul-formulas";
import type { AbilityDefinition, AbilityEffect } from "./types";
import { PlayerError } from "../player-error";
import { getZhenmoConfig } from "./config-loader";

const zhenmoConfig = getZhenmoConfig();

/**
 * Exclusive skills of the six zhenmo stage bosses. Skill descriptions come from reference client data (new skill table 03529,
 * ids 31330 to 31335); actual cadence and target counts are observed from five recorded zhenmo battles (tiers 32, 38, 40, 45, 59).
 * The reference game gives no damage coefficient, so the power is a WEGO setting: in the recordings a single hit of an exclusive
 * skill is about as strong as the boss's own regular group spell, so it uses 240, the same as sect group spells.
 */
export const ZHENMO_BOSS_SPELL_POWER = zhenmoConfig.bossSpellPower;
/** Boss single-target spell power, equal to the single-target coefficient of lingxiao_tiangong's suoshen jue (WEGO setting). */
export const ZHENMO_BOSS_SINGLE_POWER = zhenmoConfig.bossSinglePower;

function bossSkill(
  id: string,
  label: string,
  description: string,
  skill: Extract<AbilityEffect, { kind: "zhenmoBossSkill" }>["skill"],
  extra: Partial<AbilityDefinition>,
): AbilityDefinition {
  return {
    id, label, description, tags: ["spell"], mpCost: 0, targetSide: "enemy", maximumTargets: 10,
    targetSelection: "all-enemies", effect: { kind: "zhenmoBossSkill", skill }, ...extra,
  };
}

export const zhenmoBossAbilities: Record<string, AbilityDefinition> = Object.fromEntries([
  bossSkill("zhenmo_xikan_bingjie", "习坎冰结",
    "对随机2～5个敌方目标造成水属性法术伤害，并使其中1～3个目标冰结2回合：无法行动，也不会受到攻击。", "xikan",
    { element: "water" }),
  bossSkill("zhenmo_xunfeng_mozhen", "巽风魔阵",
    "展开巽风魔阵：施法者在场期间，场上所有单位每回合的出手速度变为随机值。", "xunfeng",
    { targetSide: "none", maximumTargets: 0, targetSelection: undefined }),
  bossSkill("zhenmo_tianhuo_qiyue", "天火契约",
    "施放两次，每次对随机3个敌方目标造成火属性法术伤害，并附加神火燃天：持续灼烧5回合。", "tianhuo",
    { element: "fire" }),
  bossSkill("zhenmo_houtu_zhenjie", "后土箴诫",
    "对单体造成物理伤害，再召唤巨石砸击造成土属性法术伤害与30%伤势；击倒目标则转向气血比例最低的敌人再次施放，最多3次。之后追加一次普通攻击。",
    "houtu", { element: "earth", maximumTargets: 1, targetSelection: undefined, tags: ["physical", "spell"] }),
  bossSkill("zhenmo_jiuxiao_leidong", "九霄雷动",
    "施放4次，每次对随机3个敌方目标造成雷属性法术伤害；被重复命中的目标陷入孤立2回合。", "jiuxiao",
    { element: "thunder" }),
  bossSkill("zhenmo_tianhe_jingshui", "天河净水",
    "清除双方所有单位的休息与筋疲力竭状态，并对敌方全体造成水属性法术伤害。", "tianhe",
    { element: "water" }),
  soulClone("lingxiao_tiangong", "锁神诀", "zhenmo_suoshen_jue"),
  // Native generic monster spells (3xx ids) and soul formulas used by zhenmo minions. Skills and target counts are observed from recordings; power is a WEGO setting.
  bossSpell("zhenmo_botao_benteng", "波涛奔腾", "对3个敌方目标造成水属性法术伤害。", 3, "water"),
  bossSpell("zhenmo_hongliu", "洪流", "对单个敌方目标造成水属性法术伤害。", 1, "water"),
  bossSpell("zhenmo_fenyan", "焚焰", "对单个敌方目标造成火属性法术伤害。", 1, "fire"),
  bossSpell("zhenmo_jianqi_sishe", "剑气四射", "对3个敌方目标造成法术伤害。", 3),
  bossSpell("zhenmo_leidong_jiutian", "雷动九天", "对3个敌方目标造成雷属性法术伤害。", 3, "thunder"),
  bossSpell("zhenmo_jinglei", "惊雷", "对单个敌方目标造成雷属性法术伤害。", 1, "thunder"),
  soulClone("tianmo_li", "寒樱似雪", "zhenmo_hanying_sixue"),
  soulClone("lingxiao_tiangong", "追魂斩", "zhenmo_zhuihun_zhan"),
  soulClone("zhenyuan_wuzhuang", "逆转阴阳", "zhenmo_nizhuan_yinyang"),
  soulClone("donghai_longgong", "雷神之锤", "zhenmo_leishen_zhichui"),
  // Generic monster spells (native 3xx ids) bosses use on rounds without their ultimate. Cadence and target counts are observed from recordings; power is a WEGO setting.
  bossSpell("zhenmo_fengjuan_canyun", "风卷残云", "对3个敌方目标造成法术伤害。", 3),
  bossSpell("zhenmo_feihua_zhuyue", "飞花逐月", "对单个敌方目标造成法术伤害。", 1),
  bossSpell("zhenmo_honglian_yehuo", "红莲业火", "对3个敌方目标造成火属性法术伤害。", 3, "fire"),
  bossSpell("zhenmo_shanbeng_diqing", "山崩地倾", "对3个敌方目标造成土属性法术伤害。", 3, "earth"),
  bossSpell("zhenmo_fanjiang_daohai", "翻江倒海", "对3个敌方目标造成水属性法术伤害。", 3, "water"),
  bossSkill("zhenmo_nupo_jiuxiao", "怒破九霄", "对单个敌方目标造成法术伤害，再对其追加一次普通攻击。", "nupo",
    { maximumTargets: 1, targetSelection: undefined }),
].map(definition => [definition.id, definition]));

function bossSpell(id: string, label: string, description: string, targets: number, element?: AbilityDefinition["element"]): AbilityDefinition {
  return {
    id, label, description, tags: ["spell"], mpCost: 0, targetSide: "enemy", maximumTargets: targets,
    ...(element === undefined ? {} : { element }),
    effect: { kind: "damage", damageKind: "magic", basePower: targets === 1 ? ZHENMO_BOSS_SINGLE_POWER : ZHENMO_BOSS_SPELL_POWER },
  };
}

/**
 * Soul formulas used by zhenmo monsters. In recordings of the reference game, bosses and minions use the sect soul formulas
 * themselves (for example suoshen jue, 6018). Monsters have no energy or soul cultivation, so this reuses the same skill effect
 * without energy cost, MP cost or the sect restriction.
 */
function soulClone(sectId: Parameters<typeof getSectSoulFormulas>[0], label: string, id: string): AbilityDefinition {
  const native = getSectSoulFormulas(sectId).find(ability => ability.label === label);
  if (!native) throw new PlayerError(`${sectId} 没有御魂法诀 ${label}`);
  const { sectId: _sectId, pathId: _pathId, mpCostMultiplier: _mpCostMultiplier, ...rest } = native;
  return { ...rest, id, mpCost: 0, energyCost: 0 };
}

