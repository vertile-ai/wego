import type { UnitState } from "./types";
import { nativeStarTalentDefinition } from "./star-talents";
import { PlayerError } from "../player-error";

/** Star Burst is fixed per school; cost and description come from the star-sky nodes of the current offline pack. */
export interface StarBurstDefinition {
  cost: number;
  description: string;
}

const STAR_BURSTS: Record<string, StarBurstDefinition> = {
  "guigu/crossfire": { cost: 70, description: "本回合下次门派法术或御魂法诀必定触发连星。" },
  "guigu/stargazing": { cost: 60, description: "开启后同时获得贪狼、破军、七杀三种星象。" },
  "lingyue/clear_radiance": { cost: 95, description: "获得一回合古巫状态。" },
  "lingyue/flowing_light": { cost: 95, description: "获得四个灵印并消耗全部灵印；本回合指定门派技能额外作用一个目标，优先输出人物。" },
  "youming_difu/nether_king": { cost: 85, description: "使用死亡缠绕时额外为己方一个宠物附加一回合诅咒，优先力量或魔力较高的宠物；该诅咒下每回合首次受击必定令攻击者恐怖两回合。" },
  "tiance/breakthrough": { cost: 70, description: "单体物理攻击忽视目标30%防御，但自身额外消耗5%最大气血，人物等级达到飞升120级后不消耗气血。" },
  "tiance/hidden_edge": { cost: 75, description: "星爆状态下，单体物理攻击将目标击倒时无视目标的复活、保命、不屈类效果，并使目标进入[断魂]3回合。断魂状态下无法被复活。" },
  "wuliang/recovery": { cost: 90, description: "治疗类法术、复活法术效果提高50%，同时解除受治疗目标的非封系、属性异常状态以及[酒精消化度]和[药品消化度]。酒精消化度：使用酒类道具恢复愤怒的效果降低；药品消化度：受到药物、神技治疗时的效果降低。" },
  "wuliang/benediction": { cost: 80, description: "星爆状态下若成功复活目标，则清除目标携带的所有非封印异常状态，并使其获得2回合的降生状态；若复活时目标处于驱逐阴或断魂状态，则清除目标的驱逐、断魂状态，目标会在回合末复活并获得2回合的降生。" },
  "qixing_fangcun/talisman_guard": { cost: 90, description: "星爆状态下可不消耗魔法、气血、能量使用门派技能。" },
  "qixing_fangcun/curse_script": { cost: 70, description: "星爆状态下使用神霄雷法会额外多攻击两个目标，优先选择不处于符印状态的目标。" },
  "tianmo_li/swift_seal": { cost: 80, description: "成功出手后（除防御、保护、逃跑外），自身进入3回合的[潜行]状态。潜行不会受到攻击，使用攻击指令、门派技能或酒类道具后会取消状态，可被感知识破。" },
  "tianmo_li/shadow_strike": { cost: 60, description: "出手时为自身附加[潜行]状态1回合（可直接使用背刺、影风车、吹矢等技能）。潜行不会受到攻击，使用攻击指令、门派技能或酒类道具后会取消状态，可被感知识破。" },
  "lingxiao_tiangong/thunder_guard": { cost: 80, description: "攻击的选中目标进入2回合的惊雷斩或乱神斩状态，非选中目标则有30%几率进入，最多3个。进入的状态和幅度受自身力量或魔力点数影响。" },
  "lingxiao_tiangong/exorcist_seal": { cost: 80, description: "攻击的选中目标进入3回合的“孤立”状态，该状态下每回合受到的第一次伤害提高且无法被保护；其余目标则有30%几率进入“孤立”状态。" },
  "lingxiao_tiangong/wind_lightning": { cost: 80, description: "开启星爆后，疾风雷攻击携带自身附加的[炎魄]单位可对2个其他目标溅射伤害×（[炎魄]层数+1）×20%的伤害（仅生效一次）。攻击处于炎魄状态下的目标提高等级×0.4的伤害结果，炎魄可叠加3层，持续4回合或目标阵亡后消失，仅对自身附加的炎魄状态有效。" },
  "nanhai_putuo/spring_rain": { cost: 90, description: "使用门派技能额外作用2个目标（复活类法术优先选择速度快的目标复活）。" },
  "nanhai_putuo/compassion": { cost: 80, description: "星爆状态下可复活处于驱逐阴、断魂状态下的目标，若成功复活目标，则清除目标携带的封印状态和驱逐、断魂状态。" },
  "zhenyuan_wuzhuang/sword_intent": { cost: 60, description: "开启星爆当回合，获得[星月]状态。星月状态下攻击力提高，并且可无视气血限制使用穿云斩或太极剑法。" },
  "zhenyuan_wuzhuang/heavenly_seal": { cost: 60, description: "开启星爆当回合免疫所有异常状态。" },
  "donghai_longgong/tidal_wave": { cost: 60, description: "本次使用的群体法术必定触发星穹之力效果，并额外忽视目标10%灵力。" },
  "donghai_longgong/deep_current": { cost: 60, description: "开启后进入3回合“龙瞰天地”状态，该状态下可以攻击隐身或潜行单位，获得状态的首回合可额外清除目标的隐身或潜行状态。" },
  "wanshou_ling/cleave": { cost: 70, description: "星爆状态下使用飞击会额外攻击一个目标。" },
  "wanshou_ling/rampage": { cost: 70, description: "本回合不处于兽神狂怒状态下使用疯狂连击前可获得1回合兽神狂怒，且不取消兽神附体状态。" },
  "mowang_shan/eruption": { cost: 60, description: "星穹之力的法术暴击和闪避效果增加15%，且使用门派群体法术时至少暴击1个目标（若目标携带幸运类效果可免疫暴击）。" },
  "mowang_shan/red_flame": { cost: 70, description: "星爆状态下，攻击选中命中的目标获得持续4回合的魔法毒状态，其他目标则有60%几率进入魔法毒状态。" },
  "youming_difu/dominion": { cost: 85, description: "对当回合对选中的目标施放黑暗光环时命中率提高至100%，非选中目标提高10%命中率；[护盾]的减伤效果提高10%。" },
  "youming_difu/spirit_link": { cost: 85, description: "星爆状态下使用门派法术、御魂法诀后，必定召唤牵魂牛头和拘魂马面参战。" },
  "pansi_ling/silk_bind": { cost: 80, description: "星爆状态下，使用封印法术时，使目标当回合内第一次获得的治疗转成扣除。" },
  "pansi_ling/mourning_song": { cost: 80, description: "门派技能作用的主目标必然进入动物毒状态3回合。" },
  "wuming_gu/wind_guard": { cost: 70, description: "攻击的目标正面状态全部移除，并进入3回合的[晦命]状态。晦命状态下倒地无法触发复活、保命、不屈类效果。" },
  "wuming_gu/soul_harvest": { cost: 70, description: "造成伤害后恢复本次伤害值50%的气血和伤势，若击倒目标则恢复效果提高为80%，只对主目标生效。" },
};

export function getStarBurst(unit: Pick<UnitState, "kind" | "starTalentPageId" | "starTalentIds"> & { sectId?: string; pathId?: string }): StarBurstDefinition | undefined {
  const learned = unit.starTalentIds?.some(id => nativeStarTalentDefinition(id, unit.starTalentPageId)?.type === 2);
  return unit.kind === "hero" && learned ? STAR_BURSTS[`${unit.sectId}/${unit.pathId}`] : undefined;
}

/** Star Burst only applies in the round it is activated; effects that state a round count persist separately as statuses. */
export function isStarBurstActive(unit: { starBurstRound?: number }, round: number): boolean {
  return unit.starBurstRound === round;
}

/** Shared validation when the server accepts an order; if it fails, the whole order is rejected. */
export function assertStarBurstOrder(unit: UnitState): void {
  const definition = getStarBurst(unit);
  if (!definition) throw new PlayerError("该单位没有可开启的星爆。");
  if (unit.condition !== "active") throw new PlayerError("倒地或离场的人物不能开启星爆。");
  if ((unit.starBurst ?? 0) < definition.cost) throw new PlayerError(`星爆值不足：需要 ${definition.cost} 点。`);
}
