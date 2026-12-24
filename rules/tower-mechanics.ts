import type { TowerMechanicId } from "./types";

/** Shared by the Chinese-language list and AI queries; the numeric behavior is implemented in battle resolution. */
export const TOWER_MECHANIC_DETAILS: Record<TowerMechanicId, { name: string; effect: string; counter: string }> = {
  "assassin-stealth": { name: "刺客隐身", effect: "入场隐身2回合，主动攻击依普通隐身规则显形。", counter: "感知或群体攻击。" },
  "devout-revive": { name: "虔诚神佑", effect: "致命伤害30%概率恢复30%最大气血，一次成功后消耗；不叠加高级神佑书。", counter: "审判或禁止复活。" },
  "blood-sweat": { name: "血汗", effect: "回合初损失当前气血20%，主动攻击伤害增加10%。", counter: "控制并利用其自身掉血。" },
  "bleeding-strike": { name: "流血打击", effect: "物理攻击实际扣血且目标存活时附加3回合流血，回合末固定扣除施法者等级×4气血。", counter: "通用解除异常技能；解毒药只解毒。" },
  "miracle-cleanse": { name: "高级神迹（塔专用）", effect: "第2回合起，每回合初清除敌方施加的负面状态；保留浅眠和自身状态。", counter: "当回合控制并集中击杀。" },
  "spell-critical": { name: "高级法术暴击（塔专用）", effect: "法术暴击基础概率20%，暴击倍率2倍；门派与技能另有加成时按共用规则计算。", counter: "幸运免暴击、法术减伤。" },
  warlike: { name: "好战", effect: "每回合主动攻击伤害增加5%，上限30%。", counter: "尽早击杀或封印。" },
  "drunk-ramp": { name: "酒鬼增伤", effect: "每回合主动攻击伤害增加5%，上限30%。", counter: "睡眠期间准备，醒后集中控制。" },
  "drunk-sleep": { name: "酒鬼沉睡", effect: "入场浅眠3回合，受到实际伤害会醒；更夫从第3回合初起每回合可唤醒。", counter: "避免提前唤醒。" },
  "odd-round-spell": { name: "离火炽盛", effect: "单数回合主动法术伤害增加50%。", counter: "单数回合前给全队上法术减伤（如天地护法），或提高法抗。" },
  "even-round-burst": { name: "蓄锐", effect: "奇数回合休息，偶数回合主动攻击伤害增加100%。", counter: "偶数回合防御或控制。" },
  "soldier-ramp": { name: "军卒遗志", effect: "每名已败友方使主动攻击伤害增加10%，上限50%。", counter: "优先处理军卒。" },
  "dead-man": { name: "死士自爆", effect: "回合初气血不高于30%时，对全部活跃敌人造成自身最大气血20%的直接伤害，随后离场。", counter: "在回合结束前击倒，避免留下低血死士。" },
  "commoner-clone": { name: "百姓分身", effect: "回合末己方五人物、五召唤兽共10个普通格有空位时，每名活跃的百姓本体各生成一只满血满蓝的同名分身（每只本体每回合至多一只）；只有本体会分身，分身不继承本词缀、不会再分身，其余词缀（如自愈）照常保留；分身不是召唤物，不占左右召唤物位；分身ID独立、保留技能书与门派；打倒的分身下一回合移出战场。", counter: "先杀百姓本体，本体倒下后不再补分身；压满10个普通格也能阻止补位。" },
  "puppet-owner": { name: "傀儡主人", effect: "主人被击败时，己方活跃召唤类傀儡全部最终离场。", counter: "优先击败主人。" },
  puppet: { name: "傀儡", effect: "随傀儡主人被击败而最终离场。", counter: "攻击主人。" },
  "guard-protect": { name: "护卫挡刀", effect: "为其他友方承接物理单体攻击；多护卫按单位ID先后选择，不连环挡刀。", counter: "法术或群体攻击。" },
  "catcher-mark": { name: "捕快标记", effect: "回合初30%概率标记首个可选敌人2回合；自己的下一次有效主动攻击对该标记伤害增加100%，随后消耗。", counter: "解除异常、保护被标记者或控制捕快。" },
  "watchman-sleep": { name: "更夫沉睡", effect: "入场浅眠3回合，受到实际伤害会醒。", counter: "利用沉睡窗口。" },
  "watchman-cleanse": { name: "更夫持续解封", effect: "活跃更夫从第3回合初起每回合为己方全队解除封印，并唤醒酒鬼与更夫。", counter: "尽早击倒更夫。" },
  "self-heal": { name: "自愈", effect: "回合末恢复最大气血20%，受共用治疗规则影响。", counter: "集中伤害、禁疗或治疗反转。" },
  "physical-immune": { name: "物理免疫", effect: "免疫物理伤害，可受法术、直接伤害。", counter: "改用法术。" },
  "magic-immune": { name: "法术免疫", effect: "免疫法术伤害，可受物理、直接伤害。", counter: "改用物理。" },
  "thief-reprisal": { name: "飞贼报复", effect: "只有已被这只飞贼主动出手伤害过的对手才能伤害它（物理、法术、固定伤害都算），许可持续99回合且按来源分别记录。", counter: "让被飞贼打过的单位输出；不要封住它，封住它就拿不到许可。" },
  "rich-counterplot": { name: "富豪反间", effect: "回合初塔机制先行；每名活跃富豪随机选择一只对面活跃召唤兽，使其本回合把敌方目标转为己方召唤兽。富豪若被封印，会在下一回合初自动解封。", counter: "优先封控或击倒富豪，并保护己方召唤兽。" },
  "bell-summon-flee": { name: "驱兽铃", effect: "第1回合起每回合每只铃对至多2只敌方在场召唤兽分别作一次50%离场判定；双铃每回合最多4次判定。50%为WEGO当前参数。", counter: "预备补召，并保留人物队伍战力。" },
  "guardian-blessing": { name: "星宿庇护", effect: "回合初只要己方有在场的庇护者，其余在场友方没有神佑的各补上一次神佑（倒下时恢复50%最大气血），当回合有效；庇护者自身不受庇护，全部倒下后不再补。50%与每回合一次为WEGO设定。", counter: "先击败庇护者；同一回合把同一单位打倒两次也能击杀。" },
  "altar-summon": { name: "社稷补怪", effect: "回合末本单位在场时，补回至多2只倒下的友方，满血满蓝，己方在场单位不超过开场总数；补回的单位再倒下后下一回合移出战场。每回合2只为WEGO设定。", counter: "找出并先击败本单位，之后不再补怪。" },
  "life-link": { name: "生命联结", effect: "第5回合起，带此机制的在场单位受到敌方物理或法术伤害时，由全部在场联结单位平摊，平摊方式与归虚同调相同。", counter: "攻击防御最低的联结单位，平摊后全体一起掉血；群体攻击同样划算。" },
};

/** Life link starts sharing damage from this round (native start round). */
export const TOWER_LIFE_LINK_ROUND = 5;

/** Units spawned by the tower commoner clone mechanic. Ids look like `<source>-clone-r<round>[-index]`, which keeps them apart from other cloneSourceId units such as zhenhun clones and shijing mirrors. */
export function isTowerCommonerCloneId(id: string): boolean {
  return /-clone-r\d+(-\d+)?$/.test(id);
}
