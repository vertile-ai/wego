import type { SectRole } from "./sects";
import type { AbilityDefinition, StatusInstance, UnitState } from "./types";
import type { BattleUnit } from "./unit";

export interface Treasure {
  id: number;
  name: string;
  skill: number;
  kind: "active" | "passive" | "utility";
  role?: SectRole;
  cost: number;
  npcId: string;
  quest: string;
  summary: string;
  // One row per rank. Probabilities and percentage deltas use basis points.
  levels: number[][];
}

export const treasures: Treasure[] = [
  { id: 1101, name: "摧心钻", skill: 29050, kind: "active", cost: 5, npcId: "changan-li-jiangjun", quest: "破阵之锋",
    summary: "扣除单个敌人自身等级×@的气血及伤势。", levels: [[4.3], [4.6], [4.9], [5.2], [5.8], [6.4], [7]] },
  { id: 1201, name: "百兽御鼓", skill: 29056, kind: "active", cost: 7, npcId: "changan-wanshoutong", quest: "驭兽鼓声",
    summary: "本回合全队受到非人物伤害降低@%。每场限用一次，全队冷却5回合。", levels: [[2200], [2400], [2600], [2800], [3200], [3600], [4000]] },
  { id: 1202, name: "玄机宝伞", skill: 29057, kind: "active", cost: 9, npcId: "native-1004-31-76", quest: "千机护阵",
    summary: "本回合全队造成和承受的伤害降低@%。每场限用一次，全队冷却5回合。", levels: [[1600], [1700], [1800], [1900], [2100], [2300], [2500]] },
  { id: 1301, name: "火风铃", skill: 29051, kind: "active", cost: 10, npcId: "native-1003-121-18", quest: "风中铃音",
    summary: "持续@回合，每回合末自身愤怒增加@点。", levels: [[3, 11], [3, 12], [4, 13], [4, 14], [4, 16], [4, 18], [5, 20]] },
  { id: 1401, name: "离人锥", skill: 29052, kind: "active", cost: 10, npcId: "changan-jianghu-mitan", quest: "断缘之刺",
    summary: "@%几率令敌人被动法宝失效@回合。", levels: [[4800, 4], [5100, 4], [5400, 5], [5700, 5], [6300, 5], [6900, 5], [7500, 6]] },
  { id: 1402, name: "玉净瓶", skill: 29053, kind: "active", cost: 7, npcId: "native-1003-60-97", quest: "澄心净水",
    summary: "友方每项法宝异常各有@%几率解除，至多@项，免疫法宝异常1回合。", levels: [[6400, 1], [6800, 1], [7200, 2], [7600, 2], [8400, 2], [9200, 2], [10000, 2]] },
  { id: 1403, name: "解灵幡", skill: 29054, kind: "active", cost: 7, npcId: "changan-maifu-daoren", quest: "破障引灵",
    summary: "敌人每项法宝增益各有@%几率驱散，至多@项。", levels: [[4800, 1], [5100, 1], [5400, 2], [5700, 2], [6300, 2], [6900, 2], [7500, 2]] },
  { id: 1404, name: "破宝笛", skill: 29055, kind: "active", cost: 7, npcId: "changan-shuoshu-xiansheng", quest: "长笛封宝",
    summary: "@%几率封禁敌方法宝@回合，当回合打断时清空能量。", levels: [[4800, 2], [5100, 2], [5400, 3], [5700, 3], [6300, 3], [6900, 3], [7500, 4]] },
  { id: 1405, name: "金钟罩", skill: 29064, kind: "active", cost: 8, npcId: "changan-mingxin-zunzhe", quest: "金钟护体",
    summary: "自身持续@回合减伤@%。", levels: [[2, 1650], [2, 1800], [3, 1950], [3, 2100], [3, 2400], [3, 2700], [4, 3000]] },
  { id: 1406, name: "兽神锤", skill: 29066, kind: "active", cost: 8, npcId: "changan-xunchong-daren", quest: "震慑群兽",
    summary: "敌方全体宠物双防降低@%，持续1回合。", levels: [[1050], [1100], [1150], [1200], [1300], [1400], [1500]] },
  { id: 1407, name: "惑心妖琴", skill: 29065, kind: "active", cost: 8, npcId: "changan-fengyao", quest: "弦外之音",
    summary: "魅惑@回合，出手时@%几率行动失败，每次触发后几率减半。", levels: [[2, 600], [2, 700], [3, 800], [3, 900], [3, 1100], [3, 1300], [4, 1500]] },
  { id: 1501, name: "玄龟甲", skill: 29105, kind: "utility", cost: 2, npcId: "native-1004-85-15", quest: "龟甲问卜",
    summary: "占卜当下运势与未来走向，冷却@小时。", levels: [[7], [6], [5], [4], [3], [2], [1]] },
  { id: 1502, name: "金线娃娃", skill: 29103, kind: "utility", cost: 150, npcId: "changan-hongxian-tong", quest: "金线牵缘",
    summary: "代办可选的前@种玩法，每周一零时重置，共@次。", levels: [[1, 1], [2, 1], [2, 2], [4, 2], [5, 2], [6, 2], [6, 3]] },
  { id: 1504, name: "貔貅印", skill: 29101, kind: "utility", cost: 2, npcId: "changan-qian-furen", quest: "瑞兽纳福",
    summary: "开启@分钟祈福，接受其他玩家赠银并回赠祝福，冷却@小时。", levels: [[1, 7], [3, 6], [5, 5], [7, 4], [8, 3], [9, 2], [10, 1]] },
  { id: 2101, name: "清神印", skill: 29007, kind: "passive", cost: 0, npcId: "native-1004-52-91", quest: "心清神明",
    summary: "解封后@%几率提高法伤结果@%，持续2回合。", levels: [[6400, 1000], [6800, 1000], [7200, 1500], [7600, 1500], [8400, 1500], [9200, 1500], [10000, 1500]] },
  { id: 2102, name: "乱灵符", skill: 29008, kind: "passive", cost: 0, npcId: "native-1003-142-107", quest: "灵符扰阵",
    summary: "装备特效法术缭乱的触发率提高@%。", levels: [[750], [800], [850], [900], [1000], [1100], [1200]] },
  { id: 2103, name: "金刚锥", skill: 29009, kind: "passive", cost: 0, npcId: "changan-qin-qiong", quest: "金刚破甲",
    summary: "特效破甲有@%几率使忽防效果翻倍。", levels: [[2200], [2400], [2600], [2800], [3200], [3600], [4000]] },
  { id: 2104, name: "先锋令", skill: 29016, kind: "passive", cost: 0, npcId: "changan-yuchong-shi", quest: "先锋驭兽",
    summary: "首发宠物增伤@%，持续前@回合，玩家对战减半。", levels: [[840, 1], [880, 1], [920, 2], [960, 2], [1040, 2], [1120, 2], [1200, 2]] },
  { id: 2201, name: "铁骨盏", skill: 29001, kind: "passive", cost: 0, npcId: "native-1004-76-90", quest: "杯中铁骨",
    summary: "饮酒当回合@%几率获得@%减伤，另有@%几率将伤害降为1点，后者每场至多3次。", levels: [[6400, 1000, 1000], [6800, 1000, 1000], [7200, 1500, 1500], [7600, 1500, 1500], [8400, 1500, 1500], [9200, 1500, 1500], [10000, 1500, 1500]] },
  { id: 2202, name: "定风珠", skill: 29003, kind: "passive", cost: 0, npcId: "changan-liu-chengfeng", quest: "风止云定",
    summary: "@%几率免疫普通减速，回合末@%几率解除一名队员减速，优先高速者。", levels: [[4200, 2000], [4400, 2000], [4600, 3000], [4800, 3000], [5200, 3000], [5600, 3000], [6000, 4000]] },
  { id: 2203, name: "玄武铠", skill: 29010, kind: "passive", cost: 0, npcId: "changan-xuncheng-xiaowei", quest: "玄武守城",
    summary: "格挡有@%几率再提高@%减伤，不受金刚锥影响。", levels: [[6400, 1000], [6800, 1000], [7200, 1500], [7600, 1500], [8400, 1500], [9200, 1500], [10000, 1500]] },
  { id: 2204, name: "和氏璧", skill: 29024, kind: "passive", cost: 0, npcId: "changan-jianbao-laoweng", quest: "完璧归来",
    summary: "@%几率使所受物伤减少@%。坚甲触发率及效果减半，互斥玉清镜。", levels: [[960, 2500], [1020, 2500], [1080, 3500], [1140, 3500], [1260, 3500], [1380, 3500], [1500, 3500]] },
  { id: 2205, name: "玉清镜", skill: 29025, kind: "passive", cost: 0, npcId: "changan-yan-ruyu", quest: "映月明心",
    summary: "@%几率使所受法伤减少@%。抗灵触发率及效果减半，互斥和氏璧。", levels: [[960, 2500], [1020, 2500], [1080, 3500], [1140, 3500], [1260, 3500], [1380, 3500], [1500, 3500]] },
  { id: 2301, name: "辟毒根", skill: 29000, kind: "passive", cost: 0, npcId: "qinghe-yaodian-yaotong", quest: "百草辟毒",
    summary: "回合末每项毒独立判定，@%几率解除。", levels: [[2200], [2400], [2600], [2800], [3200], [3600], [4000]] },
  { id: 2302, name: "宝莲灯", skill: 29002, kind: "passive", cost: 0, npcId: "native-1004-140-104", quest: "莲灯济世",
    summary: "物法伤害降低15%，施放治疗法术后@%几率提升自身双防@%，持续2回合。", levels: [[4200, 1000], [4400, 1000], [4600, 2000], [4800, 2000], [5200, 2000], [5600, 2000], [6000, 2000]] },
  { id: 2303, name: "暖身玉", skill: 29005, kind: "passive", cost: 0, npcId: "qinghe-yaodian-bai-langzhong", quest: "回春暖玉",
    summary: "受击时克制乱灵符，复活时@%几率提高回复气血@%。", levels: [[6400, 1000], [6800, 1000], [7200, 1500], [7600, 1500], [8400, 1500], [9200, 1500], [10000, 1500]] },
  { id: 2304, name: "鲁班锁", skill: 29011, kind: "passive", cost: 0, npcId: "native-1004-97-90", quest: "机关解锁",
    summary: "封锁特效有@%几率加强@%。", levels: [[6400, 200], [6800, 200], [7200, 300], [7600, 300], [8400, 300], [9200, 300], [10000, 300]] },
  { id: 2305, name: "涤尘玉扇", skill: 29026, kind: "passive", cost: 0, npcId: "native-1004-32-99", quest: "清风涤尘",
    summary: "回合末@%几率为一名队员解除法宝异常，优先高速者。全队间隔3回合。", levels: [[2200], [2400], [2600], [2800], [3200], [3600], [4000]] },
  { id: 2401, name: "醒神鞭", skill: 29004, kind: "active", cost: 6, npcId: "changan-bimawen", quest: "鞭声醒神",
    summary: "被封印时可用，造成@%物伤，回合末@%几率解封。", levels: [[9000, 2200], [9000, 2400], [10000, 2600], [10000, 2800], [10000, 3200], [10000, 3600], [11000, 4000]] },
  { id: 2402, name: "天机筹", skill: 29006, kind: "passive", cost: 0, npcId: "native-1004-131-20", quest: "筹算天机",
    summary: "物法伤害降低15%，回合末@%几率使主目标封印成功率提高@%，持续3回合。倒地必触发。", levels: [[750, 1000], [800, 1000], [850, 1200], [900, 1200], [1000, 1200], [1100, 1200], [1200, 1200]] },
  { id: 3001, name: "护心镜", skill: 0, kind: "passive", cost: 0, npcId: "changan-li-shaobiaotou", quest: "护镖护心",
    summary: "防御增加等级÷18＋等级×0.2，坚甲触发率及效果减半。", levels: [[0]] },
  { id: 3002, name: "万象书简", skill: 0, kind: "passive", cost: 0, npcId: "changan-hanlin-xueshi", quest: "万象入卷",
    summary: "灵力增加等级÷36＋等级×0.1。", levels: [[0]] },
  { id: 3003, name: "龙象臂环", skill: 0, kind: "passive", cost: 0, npcId: "changan-wutian", quest: "龙象之力",
    summary: "攻击增加等级÷24＋等级×0.15。", levels: [[0]] },
  { id: 3004, name: "祈愿环玉", skill: 0, kind: "passive", cost: 0, npcId: "changan-ruyi", quest: "玉环祈愿",
    summary: "自选激活一种@件套装，同一时间仅能激活一种。", levels: [[5]] },
  { id: 3005, name: "定身印", skill: 22961, kind: "passive", cost: 0, npcId: "changan-liu-juren", quest: "定身之术",
    summary: "非玩家对战首次封印主目标时，成功率及上限提高@%。", levels: [[1000]] },
  { id: 11001, name: "净明玉佩", skill: 29058, kind: "active", role: "physical", cost: 10, npcId: "changan-lin-jingyu", quest: "佩玉明净",
    summary: "物攻一次并获得明净5回合，对非人物物伤提高@%，无视@%减伤，另一位高攻队友获得3回合。", levels: [[960, 1650], [1020, 1800], [1080, 1950], [1140, 2100], [1260, 2400], [1380, 2700], [1500, 3000]] },
  { id: 12001, name: "河图洛书", skill: 29060, kind: "active", role: "spell", cost: 10, npcId: "changan-guangchengzi", quest: "河洛推演",
    summary: "法伤提高@%，自身持续@回合，另一位高灵队友持续@回合。", levels: [[1650, 3, 2], [1800, 3, 2], [1950, 4, 3], [2100, 4, 3], [2400, 4, 3], [2700, 4, 3], [3000, 5, 3]] },
  { id: 13001, name: "永劫滞灵灯", skill: 29061, kind: "active", role: "control", cost: 10, npcId: "changan-xuanyi-daoren", quest: "长灯滞灵",
    summary: "每项异常有@%几率延长@回合，不超过初始时长。禁用目标被动法宝及法宝增益@回合。", levels: [[6200, 2, 2], [6400, 2, 2], [6600, 3, 3], [6800, 3, 3], [7200, 3, 3], [7600, 3, 3], [8000, 3, 3]] },
  { id: 14001, name: "太清如意", skill: 29062, kind: "active", role: "support", cost: 10, npcId: "changan-fude-xiaoxian", quest: "如意无尘",
    summary: "持续@回合，回合末@%几率为一名己方人物清除全部异常，同队只生效一个。", levels: [[2, 4300], [2, 4600], [3, 4900], [3, 5200], [3, 5800], [3, 6400], [3, 7000]] },
  { id: 21001, name: "霸王鼎", skill: 29012, kind: "passive", role: "physical", cost: 0, npcId: "changan-li-jing", quest: "一鼎千钧",
    summary: "每次攻击及每回合首次击倒各蓄力20%，满时物伤提高@%，持续@回合。", levels: [[1100, 2], [1200, 2], [1300, 3], [1400, 3], [1600, 3], [1800, 3], [2000, 4]] },
  { id: 22001, name: "九龙神火罩", skill: 29013, kind: "passive", role: "spell", cost: 0, npcId: "changan-lei-yaoer", quest: "九龙聚火",
    summary: "法攻后@%几率追加@%法伤，同队每回合至多两次。", levels: [[1650, 3000], [1800, 3000], [1950, 4000], [2100, 4000], [2400, 4000], [2700, 4000], [3000, 4000]] },
  { id: 23001, name: "逆命璇玑", skill: 29015, kind: "passive", role: "control", cost: 0, npcId: "changan-wanxiang-keeper", quest: "璇玑逆转",
    summary: "施加的异常被解除时，@%几率缩短目标一项增益1回合，至少保留1回合。每回合限一次。", levels: [[5300], [5600], [5900], [6200], [6800], [7400], [8000]] },
  { id: 24001, name: "涅槃金羽", skill: 29014, kind: "passive", role: "support", cost: 0, npcId: "native-1001-52-27", quest: "浴火重生",
    summary: "回合末倒地时@%几率复活，基础回复自身等级×5点气血，每场至多@次。", levels: [[1100, 2], [1200, 2], [1300, 3], [1400, 3], [1600, 3], [1800, 3], [2000, 3]] },
];

export const treasureById = new Map(treasures.map(item => [item.id, item]));
export const treasureBySkill = new Map(treasures.filter(item => item.skill).map(item => [item.skill, item]));

export function treasureDescription(item: Treasure, rank: number) {
  let index = 0;
  const values = item.levels[rank - 1];
  return item.summary.replace(/@%?/g, token => {
    const value = values[index++];
    return token === "@%" ? value / 100 + "%" : String(value);
  });
}

export interface TreasureLoadout {
  ranks: Record<number, number>;
  power: number;
}

export const treasureMoves: Record<string, AbilityDefinition> = Object.fromEntries(
  treasures.filter(t => t.kind === "active").map(item => {
    const n = item.skill;
    const id = "treasure_" + n;
    const physical = n === 29004 || n === 29058;
    const targetSide = [29051, 29056, 29057, 29060, 29062, 29064, 29066].includes(n) ? "none" : n === 29053 ? "ally" : "enemy";
    return [id, {
      id, nativeSkillId: n, label: item.name, targetSide, maximumTargets: targetSide === "none" ? 0 : 1,
      tags: [physical ? "physical" : [29052, 29055, 29061, 29065].includes(n) ? "control" : "support"],
      mpCost: 0, energyCost: item.cost,
      effect: physical ? { kind: "damage", damageKind: "physical", basePower: 180, damageMultiplierBps: n === 29004 ? 9000 : 10000 } : { kind: "nativeSkill" },
      description: treasureDescription(item, 1) + "消耗元力" + item.cost + "点",
    } satisfies AbilityDefinition];
  }),
);

export function unavailableTreasure(actor: UnitState, ability: AbilityDefinition, round: number) {
  const n = ability.nativeSkillId!;
  const data = actor.starTalentBattle;
  if (n === 29004 && !actor.statuses.some(s => ["sealed", "lightSleep", "itemSealed", "chaosSeal", "dungeonConfused", "towerConfused", "exorcismTower"].includes(s.statusId))) return true;
  if (actor.statuses.some(s => s.statusId === "relicMute") || (data?.treasurePower ?? 0) < (ability.energyCost ?? 0)) return true;
  if (n === 29056 || n === 29057) return data?.barrierUsed?.includes(n) || (data?.barrierReadyRound?.[n] ?? 0) > round;
  return false;
}

export function passive(unit: BattleUnit, id: number): number[] | undefined {
  const rank = unit.starTalentBattle.treasureRanks?.[id] ?? (id === 2305 && unit.starTalentBattle.jadeFan ? 1 : 0);
  if (!rank || unit.hasStatus("passiveMute") || unit.hasStatus("relicLamp")) return;
  return treasureById.get(id)!.levels[rank - 1];
}

export function buffValues(unit: BattleUnit, status: StatusInstance["statusId"], id: number) {
  const marker = unit.statuses.find(s => s.statusId === status);
  if (marker && !unit.hasStatus("relicLamp")) return treasureById.get(id)!.levels[(marker.treasureRank ?? 1) - 1];
}
