import { getAbility } from "./abilities";
import { TOWER_MECHANIC_DETAILS } from "./tower-mechanics";
import type {
  AbilityId,
  ActionSkipReason,
  BattleEvent,
  DamageKind,
  SideId,
  StatusInstance,
  UnitId,
} from "./types";
import { getInventoryItem } from "./inventory";
import { getCharacterIdentity } from "./character-skills";
import { SUMMON_SKILL_NAMES, type SummonSkillId } from "./summon-skill-catalog";
import { formations } from "./formations";
import { BEAST_TAMING_CATALOG } from "./beast-taming";
import { skillSource } from "./skill-source";
import { starTalentDefinitionByNativeTalentId } from "./star-talents";
import { WHOLE_BATTLE_ROUNDS } from "./rage-abilities";

function formationSkillName(skillId: number): string {
  return formations.find(formation => formation.skill?.id === skillId)?.skill?.name ?? "阵技";
}

const ELEMENT_LABELS = { water: "水系", fire: "火系", thunder: "雷系", earth: "土系", wood: "木系" } as const;

export type UnitLabelResolver = (unitId: UnitId) => string;

export type StatusId = StatusInstance["statusId"];

export interface BattleLogMessages {
  abilityLabel: (abilityId: AbilityId) => string;
  statusLabel: (statusId: StatusId) => string;
  skipReasonLabel: (reason: ActionSkipReason) => string;
  damageKindLabel: (damageKind: DamageKind) => string;
  criticalLabel: (damageKind: "physical" | "magic") => string;
  sideLabel: (side: SideId) => string;
  damageFormula: (
    attackerPower: number,
    defenderGuard: number,
    damageKind: DamageKind,
    varianceBps?: number,
  ) => string;
  roundStarted: (orderCount: number) => string;
  actionSelected: (actor: string, effectiveSpeed: number) => string;
  actionSkipped: (actor: string, ability: string, reason: string) => string;
  targetsSelected: (actor: string, ability: string, count: number, targets: string[]) => string;
  targetCountRolled: (source: string, minimum: number, maximum: number, rollBps: number, targetCount: number) => string;
  actionStarted: (actor: string, ability: string, mpBefore: number, mpAfter: number) => string;
  damageApplied: (
    source: string,
    target: string,
    amount: number,
    damageKind: string,
    formula: string,
    hpBefore: number,
    hpAfter: number,
  ) => string;
  shieldAbsorbed: (source: string, target: string, amount: number, remaining: number) => string;
  healApplied: (source: string, target: string, amount: number, hpBefore: number, hpAfter: number) => string;
  healPrevented: (source: string, target: string, amount: number) => string;
  healRedirected: (
    source: string,
    target: string,
    redirectedTarget: string,
    intendedAmount: number,
    amount: number,
    redirectBps: number,
  ) => string;
  statusApplied: (
    source: string,
    target: string,
    status: string,
    remainingRounds: number,
    amount: number | string | undefined,
    stacks?: number,
  ) => string;
  statusTransferred: (
    source: string,
    target: string,
    transferredTarget: string,
    status: string,
    remainingRounds: number,
  ) => string;
  soulDamageBonus: (amount: number) => string;
  chanceRolled: (
    checkId: string,
    source: string,
    target: string,
    probabilityBps: number,
    rollBps: number,
    success: boolean,
  ) => string;
  statusResisted: (
    source: string,
    target: string,
    status: string,
    probabilityBps: number,
  ) => string;
  statusExpired: (target: string, status: string) => string;
  consumableUsed: (actor: string, item: string, slot: number, remaining: number) => string;
  energyRestored: (source: string, target: string, item: string, amount: number, before: number, after: number) => string;
  energyRegenerated: (target: string, amount: number, before: number, after: number, condition: string) => string;
  energyDrained: (source: string, target: string, ability: string, amount: number, before: number, after: number) => string;
  energyRegenerationBlocked: (target: string, ability: string, preventedAmount: number, before: number, after: number, condition: string) => string;
  setTriggered: (source: string, pieceCount: number, before: number, after: number) => string;
  heroDowned: (target: string) => string;
  systemDowned: (target: string) => string;
  summonGhosted: (target: string, reviveRoundsRemaining: number) => string;
  summonExited: (target: string) => string;
  unitExited: (target: string) => string;
  summonDivineRevived: (target: string, hpAfter: number) => string;
  ghostReviveTick: (target: string, reviveRoundsRemaining: number) => string;
  summonRevived: (target: string, hpAfter: number) => string;
  actionFinished: (actor: string, ability: string) => string;
  roundEnded: () => string;
  battleEnded: (winner: string | null, defeated: string[]) => string;
}

const defaultStatusLabels: Record<StatusId, string> = {
  clearMind: "清神印", lotusLamp: "宝莲灯", heavenTally: "天机筹", overlord: "霸王鼎", ironCup: "铁骨盏",
  formationSkill: "阵技",
  formationColdCamp: "寒风袭营",
  formationEclipse: "遮天蔽日",
  formationFrozen: "冰冻",
  xunfengDomain: "巽风魔阵",
  guixuMutant: "变异",
  fireThunderWeak: "火雷虚弱",
  waterEarthWeak: "水土虚弱",
  dungeonConfused: "乱魂",
  towerBleeding: "流血",
  tripleBlessing: "三世加持",
  birthBlessing: "降生",
  boundlessDomain: "无量乾坤",
  tabooWard: "百无禁忌",
  sealMirror: "反射",
  deception: "瞒天过海",
  elementFireWard: "雷火不入",
  elementEarthWard: "水土不侵",
  rainBalm: "沐雨",
  dragonAscend: "飞龙镇海",
  spellCharge: "蓄势待发",
  fiendForm: "魔神附体",
  flameHeart: "魔心",
  winterWard: "冷若冰霜",
  moonDomain: "月盈巫峡",
  spiritGuard: "天灵护佑",
  focusSpirit: "聚灵术",
  calmMind: "定神诀",
  dragonVenomWard: "抗毒",
  spiritClaw: "蛟龙出海",
  bell: "火风铃",
  warDrum: "百兽御鼓",
  umbrella: "玄机宝伞",
  clearJade: "明净",
  riverBook: "河图洛书",
  taiqing: "太清如意",
  goldBell: "金钟罩",
  bottleWard: "玉净瓶",
  wakeWhip: "醒神鞭",
  soulReinforcement: "星曜夺灵",
  poisonedCup: "饮鸩止渴",
  vajraWrath: "金刚一怒",
  thunderOath: "雷法正道",
  starGale: "星穹·天罡法障",
  sandWill: "狂沙之意",
  dragonAwe: "龙威震慑",
  manaCorrosion: "蚀魔",
  dragonSeaGuard: "星穹·飞龙镇海",
  dragonSeaDomain: "潜龙闹海",
  graveWound: "重创",
  heartLock: "封心靡音",
  tideVortex: "潮漩",
  relicMute: "破宝笛",
  passiveMute: "离人锥",
  relicLamp: "永劫滞灵灯",
  petHammer: "兽神锤",
  enchanted: "魅惑",
  waveFear: "畏浪",
  thunderCalamity: "雷劫",
  thunderWeakness: "弱点雷", earthWeakness: "弱点土", waterWeakness: "弱点水", fireWeakness: "弱点火",
  unloadForce: "卸力",
  burningHeart: "焚心",
  rockSoul: "岩魂",
  purpleGourd: "紫金葫芦",
  towerConfused: "反间",
  wineResistance: "酒抗",
  medicineDigestion: "药抗",
  qiankun: "乾坤",
  sealGuard: "抗封",
  poisonGuard: "抗毒",
  dizzy: "昏眩",
  wineDefenseDown: "蛇胆酒",
  frenzy: "疯狂",
  sealed: "封印",
  itemSealed: "幻术封印",
  exorcismTower: "降魔塔",
  bound: "束缚",
  thunderShock: "惊雷",
  chaosMark: "乱神",
  feared: "恐怖",
  chaosSeal: "乱神",
  confused: "迷乱",
  fearOnFirstHit: "诅咒反恐",
  beastForm: "兽形",
  beastRage: "兽神狂怒",
  petCommand: "驾驭术",
  rushing: "驰战",
  dragonAbyss: "龙渊",
  dodgeBoost: "龙隐闪避",
  transformationRevealed: "变身识破",
  sealWeakness: "封印弱点",
  mowangWill: "熔意",
  rageSuppressed: "焚念",
  boneFlame: "骨焰",
  taunted: "嘲讽",
  tauntGuard: "黑暗护持",
  deathTether: "诅咒",
  borrowedGhost: "临时·高级鬼魂术",
  borrowedExorcism: "临时·驱鬼",
  soulJourney: "魂途",
  poisonInfusion: "剧毒附化",
  moonEcho: "月影",
  battlePlanning: "谋势",
  guardedRushCharge: "御势蓄力",
  thunderSoul: "雷魂",
  flameSoul: "炎魄",
  energyBlocked: "能量禁制",
  setDamageBoost: "套装增伤",
  warSoulTrueBody: "战魂真身",
  setCriticalBoost: "千机暴",
  setRecoveryBoost: "狂化生息",
  setResilience: "狂化坚韧",
  setSpiritGathering: "聚灵术",
  setCelestialBarrier: "天罡法障",
  setSilkwormCocoon: "天蚕茧",
  setDragonEmergence: "蛟龙出海",
  setLotusSalvation: "莲华度世",
  setManaConcentration: "凝神聚气",
  setLifeContinuance: "生生不息",
  setSealFocus: "沉心定气",
  setRegeneration: "逢春生辉",
  setEnergyFlow: "千机灵",
  setImmortality: "狂化不灭",
  setImmortalityPhase: "不灭余威",
  lifeGuard: "护生",
  divineBlessing: "神佑",
  swordGuardian: "仙剑护持",
  lifeBreath: "生生不息",
  swordIntent: "剑意",
  danceFormation: "舞阵",
  lingyueMoonWind: "月咒乘风",
  lingyueMedicineSpirit: "药灵",
  lingyueMoonStrike: "月咒奇袭",
  lingyueMoonChain: "月咒连诀",
  lingyueBaiJie: "百解",
  lingyueVoidGuard: "虚护",
  lingyueProtection: "护佑",
  lingyueFoxHeart: "狐心",
  lingyueShieldGuard: "玄盾",
  guiguStarChart: "星图",
  guiguTanlang: "贪狼星",
  guiguPojun: "破军星",
  guiguQisha: "七杀星",
  guiguStarEnergy: "星能",
  guiguMorningLight: "辰光",
  guiguStargazing: "观星",
  guiguRecovery: "涤尘受疗",
  setRageDiscount: "狂化怒意",
  perception: "感知",
  dragonBlessingCooldown: "龙鳞冷却",
  attackUp: "战意",
  attackDown: "降攻",
  defenseUp: "护防",
  defenseDown: "破防",
  speedUp: "加速",
  accuracyDown: "迷幻",
  speedDown: "减速",
  healingDown: "受疗降低",
  healingReversal: "治疗转伤",
  healingBlocked: "阴阳逆转",
  lingeringMelody: "琴音袅袅",
  poison: "中毒",
  demonCircle: "伏魔圈",
  spellMarked: "雷法符",
  stealthed: "隐身",
  nightShadow: "夜影",
  senluo: "森罗",
  breakAir: "破空",
  shadowAssault: "暗袭",
  poisonErosion: "毒蚀",
  towerMarked: "搜查标记",
  towerCloneUsed: "分身已用",
  towerThiefPermit: "飞贼反击许可",
  venomWard: "毒心",
  venomArmor: "御毒",
  lotusSanctuary: "慈渡莲生",
  heartlessDomain: "绝情迷阵",
  disoriented: "意乱",
  sharedDrunk: "同醉",
  shield: "护盾",
  damageReduction: "减伤",
  firstAttackImmune: "缥缈符",
  resting: "休息",
  skillLocked: "技能锁定",
  fatigued: "疲劳",
  reviveBlocked: "禁复活",
  soulSevered: "断魂",
  banishedYin: "驱逐·阴",
  isolated: "孤立",
  dragonGaze: "龙瞰天地",
  magicImmune: "法术免疫",
  rageTaxed: "魔音摄心",
  thornWard: "刺甲",
  spellGuard: "仙衣云裳",
  clearMirror: "明镜非台",
  sealFocus: "封锁",
  hunterMark: "猎印",
  swordArray: "剑匣护阵",
  lightSleep: "浅眠",
  buffBlocked: "禁增益",
  righteousFury: "义愤",
  counterAttack: "反击",
  bloodDevour: "血噬",
  goldenIron: "金戈铁马",
  sealImmune: "封印免疫",
  sealWard: "净心抗封",
  windLin: "风临",
  abnormalImmune: "异常免疫",
  rageImmune: "特技免疫",
  physicalImmune: "物理免疫",
  greatCompassion: "大悲咒",
  lingXing: "灵性",
  lotusIntent: "莲意",
  regeneration: "持续恢复",
  lifeSiphon: "生命虹吸",
  reviveCooldown: "复活冷却",
  transformation: "变身",
  mirrorFlower: "镜花缘",
  soulErasure: "灭魂",
  momentum: "气势",
  intimidation: "震慑",
  unyielding: "不屈",
  stoneSkinOpening: "磐石",
  concealmentStealth: "隐匿",
  concealmentCooldown: "隐匿触发衰减",
  distantStrikeUsed: "隔山打牛已触发",
  tamingLocked: "威压",
  soulLocked: "锁魂",
  soulBreakMagic: "破法",
  soulBreakShield: "破盾",
  soulSpiritSlash: "斩灵",
  soulForceBreak: "力破",
  soulRevenge: "复仇",
  soulEcho: "回响",
  soulGrudge: "龙怨",
  shieldQi: "盾气",
  weakened: "衰弱",
  sacredTree: "圣树降临",
  rainAbundance: "雨润丰泽",
  thickHide: "皮糙肉厚",
  riverUpheavalCast: "翻江倒海",
};

const defaultSkipReasonLabels: Record<ActionSkipReason, string> = {
  downed: "已死亡",
  ghost: "鬼魂状态",
  exited: "已退场",
  sealed: "被封印",
  "exorcism-tower": "降魔塔限制技能",
  resting: "休息中",
  dizzy: "昏眩中",
  "skill-locked": "技能锁定中",
  fatigued: "疲劳中",
  "insufficient-mp": "魔法不足",
  "insufficient-energy": "能量不足",
  "insufficient-hp": "气血不足",
  "excess-hp": "气血过高",
  "swallowed": "被饕餮吞入腹中",
  "insufficient-rage": "愤怒不足",
  "unavailable-ability": "未获得该技能",
  "empty-consumable-slot": "药品格为空或不可用",
  "no-valid-target": "没有有效目标",
  asleep: "浅眠中",
  stealthed: "召唤兽隐身期间不能施法",
  "character-skill-cooldown": "角色技冷却中",
  "rage-skill-cooldown": "特技冷却中",
};

const defaultChanceLabels: Record<string, string> = {
  "element-absorb": "法术属性吸收",
  "rune-destiny": "符石命格",
  "seal-hit": "封印命中",
  "character-passive": "角色被动",
  "star-burst": "星爆",
  "summon.divine-blessing": "高级神佑",
  "summon.pomelo-rebirth": "超级神柚复生",
  "summon.super-combo": "超级连击第三击",
  "summon.super-agility": "超级敏捷",
  "summon.super-critical": "超级暴击", "summon.super-strength": "超级强力", "summon.super-wisdom": "超级慧根",
  "summon.super-poison-stat": "超级毒减属性",
  "summon.super-luck": "超级幸运",
  "star.evolve": "物竞天择", "star.jungle": "弱肉强食", "star.raid": "急袭", "star.raid-target": "急袭目标",
  "star.conceal": "敛息", "star.conceal-target": "敛息改选目标", "star.mastery": "精通", "star.riposte": "反扑",
  "star.relief": "驰援", "star.cheer": "助威",
  "summon.super-regeneration": "超级再生",
  "summon.element-weakness": "附加元素弱点",
  "summon.first-strike": "先声夺人追击",
  "summon.yaoguang-chase": "瑶光追影",
  "summon.roaring-wind-follow-up": "啸风破势追加",
  "equipment.last-stand": "坚毅",
  "equipment.divine-rescue": "神佑",
  "summon-defeat-follow-up": "宠物击倒追击",
  "spell-critical": "法术暴击",
  "physical-critical": "物理暴击",
  "physical-evasion": "物理躲避",
  "set-trigger": "套装触发",
  "sect-secondary-status": "门派次目标状态",
  "sect-target-count": "门派额外目标",
  "sect-follow-up-target": "门派追击目标",
  "sect-extra-target": "门派追加目标",
  "sect-status": "门派状态触发",
  "set-healing": "狂化生息倍率",
  "cleanse-status": "驱散状态", "cleanse-selection": "驱散选择",
  "auto-protect": "自动保护", "spell-evasion": "法术闪避", "speed-roll": "速度浮动", "damage-variance": "伤害浮动", "skill-injury": "技能致伤",
  "status-replacement": "状态替换", "healing-redirect": "治疗转移", "invisibility-rounds": "隐身回合数", "sect-multi-hit": "门派连击段数",
  "group-target": "群体选目标", "confused-target": "迷乱选目标", "frenzy-target": "疯狂选目标",
  "retarget-defeated": "目标倒地后改选目标", "retarget-hidden": "目标隐身后改选目标", "retarget-status-present": "目标已有状态后改选目标",
  "flee-trigger": "残血逃跑触发", "flee-success-rate": "逃跑成功率", "flee-success": "逃跑成功", "wine-frenzy-duration": "酒后疯狂回合数",
  "guaxiang.mana-free": "卦象免魔法消耗", "guaxiang.chase": "攻击卦象追击", "guaxiang.buff-extend": "卦象延长增益", "guaxiang.abnormal-shorten": "卦象缩短异常",
  "equipment.follow-up": "追捕", "equipment.block": "格挡", "equipment.meditation": "冥想", "equipment.splash": "伤害溅射", "equipment.knockback": "击退",
  "equipment.healing-bloom": "回春", "equipment.energy-preservation": "急速冷却", "equipment.berserk-strike": "狂暴",
  "tower.devout-revive": "信徒复活", "tower.catcher-mark": "捕快标记", "tower.bell-summon-flee": "铃声惊逃召唤兽",
  "difu.life-death-judgment": "生死判", "lingxiao.thunder-tribulation": "雷劫天降", "trait.specialty-rounds": "特性延长回合",
};

/** A check without a name of its own is named by the kind of effect it belongs to, so the log never prints its code. */
const chanceGroupLabels: Record<string, string> = {
  "star-talent": "星穹", star: "星穹", summon: "召唤兽技能", taming: "驭兽", soul: "魂技", nascent: "元神", equipment: "装备特效", guaxiang: "卦象",
  formation: "阵法", tower: "镇魔机制", zhenmo: "镇魔首领", guixu: "归墟", set: "套装", rage: "特技", trait: "特性",
};

export function chanceLabel(checkId: string): string {
  if (defaultChanceLabels[checkId]) return defaultChanceLabels[checkId];
  if (checkId.startsWith("star-talent.lingyue")) return "灵印";
  if (checkId.startsWith("summon.rune.")) return "召唤兽符石";
  const [group = "", key = ""] = checkId.split(".");
  if (group === "star-talent") {
    const node = starTalentDefinitionByNativeTalentId(Number(key));
    if (node) return "星穹·" + node.name;
  }
  if (group === "taming") {
    const skill = BEAST_TAMING_CATALOG.find(entry => entry.id === key);
    if (skill) return "驭兽·" + skill.name;
  }
  // "puppet-chase-pick" is a step of the skill "puppet-chase".
  if (group === "summon") for (let id = key; id; id = id.slice(0, Math.max(0, id.lastIndexOf("-")))) {
    const name = SUMMON_SKILL_NAMES[id as SummonSkillId] ?? SUMMON_SKILL_NAMES["advanced-" + id as SummonSkillId];
    if (name) return name;
  }
  return chanceGroupLabels[group] ?? chanceGroupLabels[group.split("-")[0]!] ?? "其他";
}

/** Chinese name table for every status; the client looks up names by status ID and must get every status, not only those in one round's snapshot. */
export function allDefaultStatusLabels(): Record<string, string> {
  return { ...defaultStatusLabels };
}

function skipReasonText(event: Extract<BattleEvent, { type: "ActionSkipped" }>, messages: BattleLogMessages): string {
  const maximumHpBps = getAbility(event.abilityId)?.maximumHpBps;
  return event.reason === "excess-hp" && maximumHpBps !== undefined
    ? `气血高于 ${maximumHpBps / 100}%，无法使用${messages.abilityLabel(event.abilityId)}`
    : messages.skipReasonLabel(event.reason);
}

export const defaultBattleLogMessages: BattleLogMessages = {
  abilityLabel: (abilityId) => getAbility(abilityId)?.label ?? abilityId,
  statusLabel: (statusId) => defaultStatusLabels[statusId] ?? statusId,
  skipReasonLabel: (reason) => defaultSkipReasonLabels[reason],
  damageKindLabel: (damageKind) => (
    damageKind === "physical"
      ? "物理"
      : damageKind === "magic"
        ? "法术"
        : damageKind === "poison"
          ? "中毒"
          : "直接"
  ),
  criticalLabel: (damageKind) => damageKind === "physical" ? "物理暴击" : "法术暴击",
  sideLabel: (side) => (side === "ours" ? "我方" : "敌方"),
  damageFormula: (attackerPower, defenderGuard, damageKind, varianceBps) => {
    const [attack, defense] = damageKind === "magic" ? ["法攻", "法防"] : ["物攻", "物防"];
    return [
      `${attack} ${attackerPower}`, `${defense} ${defenderGuard}`,
      varianceBps === undefined ? "" : `波动 ${varianceBps / 100}%`,
    ].filter(Boolean).join(" / ") + "，";
  },
  roundStarted: (orderCount) => `回合开始，锁定 ${orderCount} 份行动。`,
  actionSelected: (actor, effectiveSpeed) => `选择 ${actor} 行动（速度 ${effectiveSpeed}）。`,
  actionSkipped: (actor, ability, reason) => `${actor} 的 ${ability} 未执行：${reason}。`,
  targetsSelected: (actor, ability, count, targets) => `${actor} 的 ${ability} 选中 ${count} 个目标：${targets.join("、")}。`,
  targetCountRolled: (source, minimum, maximum, rollBps, targetCount) => `${source} 目标数判定为 ${targetCount}（范围 ${minimum}–${maximum}，随机值 ${rollBps}）。`,
  actionStarted: (actor, ability, mpBefore, mpAfter) => `${actor} 使用 ${ability}（魔法 ${mpBefore} → ${mpAfter}）。`,
  damageApplied: (source, target, amount, damageKind, formula, hpBefore, hpAfter) =>
    `${source} 对 ${target} 造成 ${amount} 点${damageKind}伤害（${formula}气血 ${hpBefore} → ${hpAfter}）。`,
  shieldAbsorbed: (source, target, amount, remaining) =>
    `${source} 对 ${target} 的攻击被护盾吸收 ${amount} 点（剩余 ${remaining}）。`,
  healApplied: (source, target, amount, hpBefore, hpAfter) =>
    `${source} 为 ${target} 恢复 ${amount} HP（${hpBefore} → ${hpAfter}）。`,
  healPrevented: (source, target, amount) =>
    `${source} 对 ${target} 的 ${amount} 点治疗被阴阳逆转阻止。`,
  healRedirected: (source, target, redirectedTarget, intendedAmount, amount, redirectBps) =>
    `${source} 对 ${target} 的 ${intendedAmount} 点治疗被阴阳逆转，${amount} 点转移给 ${redirectedTarget}（${redirectBps / 100}%）。`,
  statusApplied: (source, target, status, remainingRounds, amount, stacks) =>
    `${source} 使 ${target} 获得${status}（${remainingRounds >= WHOLE_BATTLE_ROUNDS ? "持续到战斗结束" : `${remainingRounds} 回合`}${stacks === undefined ? (amount === undefined ? "" : `，数值 ${amount}`) : `，${stacks} 层`}）。`,
  statusTransferred: (source, target, transferredTarget, status, remainingRounds) =>
    `${source} 将 ${target} 的${status}转移到 ${transferredTarget}（${remainingRounds >= WHOLE_BATTLE_ROUNDS ? "持续到战斗结束" : `剩余 ${remainingRounds} 回合`}）。`,
  soulDamageBonus: (amount) => `魂印使本次伤害结果额外增加 ${amount}。`,
  chanceRolled: (checkId, source, target, probabilityBps, rollBps, success) =>
    `${source} 对 ${target} 进行${chanceLabel(checkId)}判定（${probabilityBps / 100}% / 随机值 ${rollBps / 100}%，${success ? "成功" : "失败"}）。`,
  statusResisted: (source, target, status, probabilityBps) =>
    `${source} 对 ${target} 施加${status}失败（命中率 ${probabilityBps / 100}%）。`,
  statusExpired: (target, status) => `${target} 的${status}结束。`,
  consumableUsed: (actor, item, slot, remaining) => `${actor} 使用 ${item}（药品格 ${slot + 1}，剩余 ${remaining}）。`,
  energyRestored: (source, target, item, amount, before, after) => `${source} 对 ${target} 使用 ${item}，能量 +${amount}（${before} → ${after}）。`,
  energyRegenerated: (target, amount, before, after, condition) => `${target} 回合结束恢复能量 +${amount}（${before} → ${after}${condition === "active" ? "" : condition === "downed" ? "，倒地中" : "，已离场"}）。`,
  energyDrained: (source, target, ability, amount, before, after) => `${source} 使 ${target} 的 ${ability} 能量 -${amount}（${before} → ${after}）。`,
  energyRegenerationBlocked: (target, ability, preventedAmount, before, after, condition) => `${target} 的 ${ability} 被能量禁制，本回合末未获得 ${preventedAmount} 点能量（${before} → ${after}，${condition}）。`,
  setTriggered: (source, pieceCount, before, after) => before === after
    ? `${source}触发套装效果（${pieceCount} 件）。`
    : `${source}触发套装效果（${pieceCount} 件，能量 ${before} → ${after}）。`,
  heroDowned: (target) => `${target} 已死亡，但人物仍留在场上。`,
  systemDowned: (target) => `${target} 已被击败，但系统单位仍留在场上。`,
  summonGhosted: (target, reviveRoundsRemaining) => `${target} 进入鬼魂状态，${reviveRoundsRemaining} 回合后复活。`,
  summonExited: (target) => `${target} 被击飞退场。`,
  unitExited: (target) => `${target} 被击飞退场。`,
  summonDivineRevived: (target, hpAfter) => `${target} 触发高级神佑，满血复活（气血 ${hpAfter}）。`,
  ghostReviveTick: (target, reviveRoundsRemaining) => `${target} 的鬼魂倒计时：${reviveRoundsRemaining}。`,
  summonRevived: (target, hpAfter) => `${target} 从鬼魂状态复活（气血 ${hpAfter}）。`,
  actionFinished: (actor, ability) => `${actor} 的 ${ability} 结算结束。`,
  roundEnded: () => "回合结束。",
  battleEnded: (winner, defeated) => winner === null
    ? "战斗结束：双方完全死亡或退场。"
    : `战斗结束：${winner}获胜，${defeated.join("、")}完全死亡或退场。`,
};

/** Explanation for a status that failed to apply: the same skill's status is already present, a special status is not strong enough, or a specific effect blocked it. */
function statusBlockedText(
  event: Extract<BattleEvent, { type: "StatusBlocked" }>,
  labelForUnit: UnitLabelResolver,
  messages: BattleLogMessages,
): string {
  const target = labelForUnit(event.targetId);
  const status = messages.statusLabel(event.statusId);
  if (event.reason === "already-present") return `${target} 身上已有同一技能的${status}，本次没有生效。`;
  if (event.reason === "weaker-special") return `${target} 身上已有更强或同等的${status}，本次没有生效。`;
  const blocker = event.reason === "buff-blocked" ? "禁增益" : event.reason === "sword-array" ? "剑匣护阵"
    : event.reason === "star-burst-immune" ? "乾坤星爆" : "琼华剑心";
  return `${target} 的${status}被${blocker}挡下。`;
}

type HitEvent = Extract<BattleEvent, { type: "DamageApplied" | "ShieldAbsorbed" | "DamageAbsorbed" }>;

const RATE_STATUSES = new Set<string>(["rushing", "dragonAbyss", "mowangWill", "petCommand", "rageSuppressed", "divineBlessing",
  "damageReduction", "danceFormation", "towerMarked"]);
/** `amount` is a plain value on most events; on these it is a rate in basis points and must be shown as a percentage. */
export function amountIsRate(event: { type?: unknown; amount?: unknown; statusId?: unknown; mechanicId?: unknown }): boolean {
  return typeof event.amount === "number" && (event.type === "StatusApplied" && RATE_STATUSES.has(String(event.statusId))
    || event.type === "TowerMechanicTriggered" && event.mechanicId === "catcher-mark");
}

function effectName(id: string): string {
  const ability = getAbility(id);
  if (ability?.label) return ability.label;
  if (id.startsWith("变身卡·")) return "变身卡·" + effectName(id.slice(4));
  return SUMMON_SKILL_NAMES[id as SummonSkillId] ?? defaultStatusLabels[id as StatusId] ?? skillSource(id)?.label ?? id;
}

function hitName(event: HitEvent): string {
  if (event.type === "DamageApplied" && event.trigger === "counterattack") return "「反击」";
  const name = event.abilityId ? effectName(event.abilityId) : "";
  const hit = event.hitIndex === undefined ? "" : `段号${event.hitIndex}`;
  return name || hit ? `「${name}${hit}」` : "";
}

function absorptionText(event: Extract<HitEvent, { type: "DamageAbsorbed" }>, label: UnitLabelResolver): string {
  const sources = event.absorbSources?.map(effectName).join("、") || "未公开";
  return `${label(event.targetId)} 吸收了${label(event.sourceId)}${hitName(event)}的${ELEMENT_LABELS[event.element]}法术伤害 ${event.amount} 点，实际回血 ${event.healed} 点（吸收来源：${sources}）。`;
}

function shieldText(event: Extract<HitEvent, { type: "ShieldAbsorbed" }>, label: UnitLabelResolver): string {
  const provider = label(event.shieldSourceId);
  const skill = event.sourceSkillId ? effectName(event.sourceSkillId) : "来源技能未知";
  return `${label(event.sourceId)}${hitName(event)} 对 ${label(event.targetId)} 的伤害被护盾吸收 ${event.amount} 点（剩余 ${event.remaining}，${provider}·${skill}）。`;
}

function blockedDamageText(event: Extract<HitEvent, { type: "DamageApplied" }>, label: UnitLabelResolver): string {
  if (event.shieldAbsorbed || event.absorbedElement) return "";
  const target = label(event.targetId);
  if (event.trigger === "last-stand") return `${target} 触发坚毅，保留 1 点气血。`;
  return `${target} 挡下了这次伤害。`;
}

function damageDetail(event: Extract<HitEvent, { type: "DamageApplied" }>): string {
  const parts: string[] = [];
  if (event.trigger === "protect" || event.trigger === "auto-protect") parts.push("保护分担");
  if (event.trigger === "shadow-raid") parts.push("影袭");
  if (event.trigger === "puppet-chase") parts.push("灵傀逐影·追击");
  if (event.trigger === "thunder-calamity") parts.push("惊雷");
  if (event.trigger === "guixu-link") parts.push("归虚同调分担");
  if (event.trigger === "treasure-follow-up") parts.push("九龙神火罩·追加法伤");
  if (event.element) parts.push(ELEMENT_LABELS[event.element] + (event.absorbedElement ? "已吸收" : "未吸收"));
  const steps = event.damageSteps ?? [];
  const base = event.damageStages?.base ?? steps[0]?.before;
  if (event.preVarianceAmount !== undefined && event.preVarianceAmount !== base) {
    parts.push(`攻防结算 ${event.preVarianceAmount}`);
  }
  if (base !== undefined) parts.push(`基础 ${base}`);
  for (const step of steps) {
    const delta = step.before - step.after;
    let detail = delta > 0 && step.stage.endsWith("减伤")
      ? `${step.stage}减免 ${delta} 后 ${step.after}` : `${step.stage}后 ${step.after}`;
    if (step.stage === "减伤") {
      const breakdown = event.reductionSources?.map(entry => `${effectName(entry.source)} ${entry.amount}`).join("、");
      const allocation = (event.reductionSources?.length ?? 0) > 1 ? "分摊：" : "";
      detail = `减免 ${step.before - step.after}${breakdown ? `（${allocation}${breakdown}）` : ""}后 ${step.after}`;
    }
    parts.push(detail);
  }
  if (event.hpBefore !== undefined && event.hpAfter !== undefined && event.hpBefore - event.hpAfter !== event.amount) {
    parts.push(`气血净变化 ${event.hpAfter - event.hpBefore}`);
  }
  return parts.length ? `〔${parts.join(" → ")}〕` : "";
}

export function formatBattleLog(
  events: readonly BattleEvent[],
  labelForUnit: UnitLabelResolver = (unitId) => unitId,
  messages: BattleLogMessages = defaultBattleLogMessages,
): string[] {
  return events.map(event => formatBattleEvent(event, labelForUnit, messages)).filter(Boolean);
}

/** Damage lines without a skill of their own are named after the action that caused them. */
function withActionSkill(events: readonly BattleEvent[]): BattleEvent[] {
  const actions = new Map<string, Extract<BattleEvent, { type: "ActionStarted" }>>();
  return events.map(event => {
    if (event.type === "ActionStarted") actions.set(event.actionId, event);
    if ((event.type === "DamageApplied" || event.type === "ShieldAbsorbed" || event.type === "DamageAbsorbed")
      && !event.abilityId && event.actionId && event.actionId !== "round-end") {
      const action = actions.get(event.actionId);
      if (action?.actorId === event.sourceId && (event.type !== "DamageApplied"
        || event.trigger === "protect" || event.trigger === "auto-protect" || event.trigger === "guixu-link")) {
        return { ...event, abilityId: action.abilityId };
      }
    }
    return event;
  });
}

/** The battle report a player reads: visible results only, or with `full` every check and formula step. */
export function battleReport(events: readonly BattleEvent[], labelForUnit: UnitLabelResolver, full = false): string[] {
  const named = withActionSkill(events);
  if (full) return formatBattleLog(named, labelForUnit);
  return named.flatMap(event => formatBattleChannelEvent(event, labelForUnit) || []);
}

/**
 * The player-facing battle channel keeps only observable results; audit facts such as chances, formulas and
 * before/after resource values stay in the full event stream.
 */
export function formatBattleChannelEvent(
  event: BattleEvent,
  labelForUnit: UnitLabelResolver,
  messages: BattleLogMessages = defaultBattleLogMessages,
): string | null {
  const line = (content: string) => content;

  switch (event.type) {
    case "RoundStarted":
      return line(`第 ${event.round} 回合开始。`);
    case "BossShouted":
      return line(`${event.speaker}：「${event.line}」`);
    case "StarBurstActivated":
      return line(`${labelForUnit(event.unitId)} 开启星爆，消耗 ${event.cost} 点星爆值（剩余 ${event.after}）。`);
    case "FormationSkillActivated":
      return line(`${labelForUnit(event.actorId)} 发动阵技「${formationSkillName(event.skillId)}」·${event.level}级。`);
    case "FormationMoraleChanged":
      return null;
    case "ActionStarted":
      return event.abilityId === "useItem"
        ? null
        : line(`${labelForUnit(event.actorId)} 使用 ${messages.abilityLabel(event.abilityId)}。`);
    case "FleeResolved":
      return line(`${labelForUnit(event.actorId)}${event.automatic ? "触发残血自动" : "主动"}逃跑，${event.success ? "成功退场" : "逃跑失败"}。`);
    case "ActionSkipped":
      return line(messages.actionSkipped(
        labelForUnit(event.actorId),
        messages.abilityLabel(event.abilityId),
        skipReasonText(event, messages),
      ));
    case "ActionForced":
      return line(`${labelForUnit(event.actorId)} 被迫改为${messages.abilityLabel(event.forcedAbilityId)}。`);
    case "TargetRedirected":
      if (event.reason === "target-hidden") return line(`${labelForUnit(event.requestedTargetId)} 隐身，${labelForUnit(event.actorId)} 改为攻击 ${labelForUnit(event.forcedTargetId)}。`);
      return event.reason === "protect"
        ? line(`${labelForUnit(event.forcedTargetId)} 为 ${labelForUnit(event.requestedTargetId)} 分担伤害。`)
        : line(`${labelForUnit(event.actorId)} 的目标从 ${labelForUnit(event.requestedTargetId)} 转向 ${labelForUnit(event.forcedTargetId)}。`);
    case "DamageApplied": {
      if (event.amount <= 0) return blockedDamageText(event, labelForUnit) || null;
      const critical = event.critical ? "暴击，" : "";
      return line(`${labelForUnit(event.sourceId)}${hitName(event)} 对 ${labelForUnit(event.targetId)} ${critical}造成 ${event.amount} 点${messages.damageKindLabel(event.damageKind)}伤害。${damageDetail(event)}`);
    }
    case "ShieldAbsorbed":
      return line(shieldText(event, labelForUnit));
    case "DamagePrevented":
      return line(`${labelForUnit(event.targetId)} 免疫${messages.damageKindLabel(event.damageKind)}伤害。`);
    case "DamageEvaded":
      return line(`${labelForUnit(event.targetId)} 闪避了攻击。`);
    case "HealApplied":
      return event.amount > 0
        ? line(`${labelForUnit(event.sourceId)} 为 ${labelForUnit(event.targetId)} 恢复 ${event.amount} 点气血。`)
        : null;
    case "DamageAbsorbed":
      return line(absorptionText(event, labelForUnit));
    case "HealPrevented":
      return line(`${labelForUnit(event.targetId)} 的治疗被阻止。`);
    case "HealRedirected":
      return line(`${labelForUnit(event.targetId)} 的治疗转移给 ${labelForUnit(event.redirectedTargetId)}。`);
    case "InjuryRestored":
      return event.amount > 0
        ? line(`${labelForUnit(event.sourceId)} 为 ${labelForUnit(event.targetId)} 恢复 ${event.amount} 点伤势。`)
        : null;
    case "ManaDrained":
      return event.amount > 0
        ? line(`${labelForUnit(event.sourceId)} 吸取 ${labelForUnit(event.targetId)} ${event.amount} 点魔法。`)
        : null;
    case "ManaRestored":
      return event.amount > 0 ? line(`${labelForUnit(event.targetId)} 恢复 ${event.amount} 点魔法。`) : null;
    case "RageDrained":
      return event.amount > 0
        ? line(`${labelForUnit(event.sourceId)} 降低 ${labelForUnit(event.targetId)} ${event.amount} 点愤怒。`)
        : null;
    case "CombatSliceSwapped":
      return line(
        `${labelForUnit(event.sourceId)} 与 ${labelForUnit(event.targetId)} 交换了`
        + `${event.field === "hp" ? "气血" : "魔法"}。`,
      );
    case "SummonEvolved":
      return line(`${labelForUnit(event.targetId)} 吞噬进化，进入第 ${event.stage} 次进化形态。`);
    case "OwnerSwallowed":
      return line(event.released ? `${labelForUnit(event.targetId)} 从${labelForUnit(event.sourceId)}腹中脱身。` : `${labelForUnit(event.sourceId)} 将 ${labelForUnit(event.targetId)} 吞入腹中。`);
    case "SummonCreated":
      return line(`${labelForUnit(event.sourceId)} 召唤了 ${event.label}。`);
    case "StatusApplied":
      return line(`${labelForUnit(event.sourceId)}${event.sourceSkillId ? `「${effectName(event.sourceSkillId)}」` : ""} 使 ${labelForUnit(event.targetId)} 获得${messages.statusLabel(event.statusId)}（${event.remainingRounds} 回合）。`);
    case "StatusRemoved":
      return line(`${labelForUnit(event.sourceId)} 移除 ${labelForUnit(event.targetId)} 的${messages.statusLabel(event.statusId)}。`);
    case "StatusTransferred":
      return line(`${labelForUnit(event.sourceId)} 将${messages.statusLabel(event.statusId)}转移到 ${labelForUnit(event.transferredTargetId)}。`);
    case "StatusResisted":
      return line(`${labelForUnit(event.targetId)} 抵抗了${messages.statusLabel(event.statusId)}。`);
    case "StatusExpired":
      return line(`${labelForUnit(event.targetId)} 的${messages.statusLabel(event.statusId)}结束。`);
    case "StatusBlocked":
      return line(statusBlockedText(event, labelForUnit, messages));
    case "TowerMechanicTriggered":
      return line(`${labelForUnit(event.sourceId)} 触发神魔之塔机制「${TOWER_MECHANIC_DETAILS[event.mechanicId].name}」${event.targetId === undefined ? "" : `，目标 ${labelForUnit(event.targetId)}`}。`);
    case "CharacterPassiveTriggered":
      return line(`${labelForUnit(event.sourceId)} 触发${getCharacterIdentity(event.characterId).passiveName}。`);
    case "ActionPlanned":
      return line(`${labelForUnit(event.actorId)} 运筹帷幄，${labelForUnit(event.allyId)} 紧接着行动。`);
    case "ConsumableUsed":
      return line(`${labelForUnit(event.actorId)} 使用 ${getInventoryItem(event.itemId).label}${event.quality === undefined ? "" : `（品质 ${event.quality}）`}。`);
    case "EnergyRestored":
      return event.amount > 0 ? line(`${labelForUnit(event.targetId)} 恢复 ${event.amount} 点能量。`) : null;
    case "EnergyDrained":
      return event.amount > 0 ? line(`${labelForUnit(event.targetId)} 损失 ${event.amount} 点能量。`) : null;
    case "HeroDowned":
      return line(`${labelForUnit(event.targetId)} 倒下了。`);
    case "NascentSpiritDowned":
      return line(`${labelForUnit(event.targetId)}（元神）倒下了。`);
    case "SystemDowned":
      return line(`${labelForUnit(event.targetId)} 被击败。`);
    case "HeroRevived":
      return line(`${labelForUnit(event.sourceId)} 复活了 ${labelForUnit(event.targetId)}。`);
    case "NascentSpiritRevived":
      return line(`${labelForUnit(event.sourceId)} 复活了元神 ${labelForUnit(event.targetId)}。`);
    case "RevivePrevented":
      return line(`${labelForUnit(event.targetId)} 无法复活。`);
    case "SummonGhosted":
      return line(`${labelForUnit(event.targetId)} 进入鬼魂状态。`);
    case "SummonExited":
      return line(`${labelForUnit(event.targetId)} 被击飞退场。`);
    case "UnitExited":
      return line(messages.unitExited(labelForUnit(event.targetId)));
    case "SummonDivineRevived":
      return line(`${labelForUnit(event.targetId)} 触发高级神佑，满血复活。`);
    case "SummonRevived":
      return line(`${labelForUnit(event.targetId)} 复活。`);
    case "BattleEnded": {
      if (event.reason === "escape" && event.escapedSide !== undefined) {
        return line(`${messages.sideLabel(event.escapedSide)}撤退，${messages.sideLabel(event.winner)}获胜。`);
      }
      const winner = event.winner === null ? null : messages.sideLabel(event.winner);
      const defeated = event.defeatedSides.map(messages.sideLabel);
      return line(messages.battleEnded(winner, defeated));
    }
    default:
      return null;
  }
}

export function formatBattleEvent(
  event: BattleEvent,
  labelForUnit: UnitLabelResolver,
  messages: BattleLogMessages = defaultBattleLogMessages,
): string {
  const prefix = `[第${event.round}回合]`;

  // A player snapshot deliberately omits the opponent's resources and rolls.
  if ((event.type === "ActionSelected" && event.effectiveSpeed === undefined)
    || (event.type === "ActionStarted" && event.mpBefore === undefined)
    || (event.type === "TargetCountRolled" && event.rollBps === undefined)
    || (event.type === "StatusResisted" && event.probabilityBps === undefined)
    || (event.type === "FleeResolved" && event.probabilityBps === undefined)
    || (event.type === "CombatSliceSwapped" && event.sourceBefore === undefined)
    || (event.type === "InjuryRestored" && event.injuryBefore === undefined)
    || ((event.type === "ManaRestored" || event.type === "ManaDrained") && event.mpBefore === undefined)
    || (event.type === "RageDrained" && event.rageBefore === undefined)
    || ((event.type === "HeroRevived" || event.type === "SummonRevived" || event.type === "NascentSpiritRevived"
      || event.type === "SummonDivineRevived" || event.type === "HealApplied" || event.type === "DamageApplied"
      || event.type === "DamageAbsorbed") && event.hpAfter === undefined)) {
    const visible = formatBattleChannelEvent(event, labelForUnit, messages);
    return visible ? `${prefix} ${visible}` : "";
  }
  switch (event.type) {
    case "RoundStarted":
      return `${prefix} ${messages.roundStarted(event.orderCount)}`;
    case "BossShouted":
      return `${prefix} ${labelForUnit(event.unitId)}（${event.speaker}）喊话：「${event.line}」${event.abilityId ? `下一回合将放${messages.abilityLabel(event.abilityId)}` : ""}${event.targetIds?.length ? `，点名${event.targetIds.map(labelForUnit).join("、")}` : ""}。`;
    case "StarBurstActivated":
      return `${prefix} ${labelForUnit(event.unitId)} 开启星爆，消耗 ${event.cost} 点星爆值（${event.before} → ${event.after}）。`;
    case "FormationSkillActivated":
      return `${prefix} ${labelForUnit(event.actorId)} 发动阵技「${formationSkillName(event.skillId)}」·${event.level}级（士气 ${event.moraleBefore} → 0）。`;
    case "FormationMoraleChanged":
      return `${prefix} ${event.side === "ours" ? "我方" : "敌方"}士气 ${event.before} → ${event.after}。`;
    case "ActionSelected":
      return `${prefix} ${messages.actionSelected(labelForUnit(event.actorId), event.effectiveSpeed)}`;
    case "ActionForced":
      return event.forcedAbilityId === "flee"
        ? `${prefix} ${labelForUnit(event.actorId)} 因残血改为逃跑（原行动：${messages.abilityLabel(event.requestedAbilityId)}）。`
        : `${prefix} ${labelForUnit(event.actorId)} 受到恐怖影响，被迫防御（原行动：${messages.abilityLabel(event.requestedAbilityId)}）。`;
    case "ActionSkipped":
      return `${prefix} ${messages.actionSkipped(
        labelForUnit(event.actorId),
        messages.abilityLabel(event.abilityId),
        skipReasonText(event, messages),
      )}`;
    case "TargetsSelected": {
      const targets = event.targetIds.map(labelForUnit).join("、");
      return `${prefix} ${messages.targetsSelected(
        labelForUnit(event.actorId),
        messages.abilityLabel(event.abilityId),
        event.targetIds.length,
        event.targetIds.map(labelForUnit),
      )}`;
    }
    case "TargetRedirected":
      return event.reason === "protect"
        ? `${prefix} ${labelForUnit(event.forcedTargetId)} 为 ${labelForUnit(event.requestedTargetId)} 承接攻击。`
        : event.reason === "target-hidden"
          ? `${prefix} ${labelForUnit(event.requestedTargetId)} 隐身，${labelForUnit(event.actorId)} 改为攻击 ${labelForUnit(event.forcedTargetId)}。`
        : event.reason === "taunted"
          ? `${prefix} ${labelForUnit(event.actorId)} 受到嘲讽影响，目标从 ${labelForUnit(event.requestedTargetId)} 转向 ${labelForUnit(event.forcedTargetId)}。`
        : event.reason === "status-present"
          ? `${prefix} ${labelForUnit(event.requestedTargetId)} 身上已有该状态，${labelForUnit(event.actorId)} 的目标随机改为 ${labelForUnit(event.forcedTargetId)}。`
          : `${prefix} ${labelForUnit(event.actorId)} 的目标从 ${labelForUnit(event.requestedTargetId)} 转向 ${labelForUnit(event.forcedTargetId)}。`;
    case "TargetCountRolled":
      return `${prefix} ${messages.targetCountRolled(
        labelForUnit(event.sourceId),
        event.minimum,
        event.maximum,
        event.rollBps,
        event.targetCount,
      )}`;
    case "ActionStarted":
      return `${prefix} ${messages.actionStarted(
        labelForUnit(event.actorId),
        messages.abilityLabel(event.abilityId),
        event.mpBefore,
        event.mpAfter,
      )}`;
    case "DamageApplied": {
      if (event.amount <= 0) {
        const blocked = blockedDamageText(event, labelForUnit);
        return blocked ? `${prefix} ${blocked}${damageDetail(event)}` : "";
      }
      const formula = event.attackerPower === undefined || event.defenderGuard === undefined
        ? ""
        : messages.damageFormula(event.attackerPower, event.defenderGuard, event.damageKind, event.varianceBps);
      const trigger = event.trigger === "rune-destiny"
        ? "符石命格追加伤害。"
        : event.trigger === "poison-detonation"
        ? "（引爆中毒，未消耗中毒回合）"
        : event.trigger === "bound"
          ? "（束缚反噬）"
          : event.trigger === "life-guard"
            ? "（护生触发）"
          : event.trigger === "last-stand"
            ? "（坚毅触发）"
          : event.trigger === "sword-guardian"
            ? "（仙剑护持）"
          : "";
      const critical = event.critical && (event.damageKind === "physical" || event.damageKind === "magic")
        ? `（${messages.criticalLabel(event.damageKind)}）`
        : "";
      const soulBonus = event.soulDamageBonus === undefined
        ? ""
        : `（${messages.soulDamageBonus(event.soulDamageBonus)}）`;
      const primaryTargetBonus = event.primaryTargetDamageBonusBps === undefined
        ? ""
        : `（主目标伤害结果 +${event.primaryTargetDamageBonusBps / 100}%）`;
      const swordIntentBonus = event.swordIntentDamageBonusBps === undefined
        ? ""
        : `（剑意异常增伤 +${event.swordIntentDamageBonusBps / 100}%）`;
      const tianmoStealthBonus = event.tianmoStealthDamageBonusBps === undefined
        ? ""
        : `（暗袭隐身增伤 +${event.tianmoStealthDamageBonusBps / 100}%）`;
      const qixingCurseBonus = event.qixingCurseDamageBonusBps === undefined
        ? ""
        : `（咒魂雷法增伤 +${event.qixingCurseDamageBonusBps / 100}%）`;
      const damageMultiplier = event.damageMultiplierBps === undefined
        ? ""
        : `（本次伤害结果 ×${event.damageMultiplierBps / 100}%）`;
      // The cultivation difference compares both sides; write it whether positive or negative, otherwise the battle log cannot show why damage was suppressed.
      const cultivation = event.cultivationDelta === undefined
        ? ""
        : `（修炼差 ${event.cultivationDelta > 0 ? "+" : ""}${event.cultivationDelta} 级：`
          + `×${(event.cultivationMultiplierBps ?? 10_000) / 100}%`
          + `${event.cultivationFlatBonus === undefined
            ? ""
            : `，${event.cultivationFlatBonus > 0 ? "+" : ""}${event.cultivationFlatBonus} 点`}）`;
      const damageStages = damageDetail(event);
      const temporaryAttack = event.temporaryAttackBonusBps === undefined
        ? "" : `（本次攻击力 +${event.temporaryAttackBonusBps / 100}%）`;
      return `${prefix} ${messages.damageApplied(
        labelForUnit(event.sourceId) + hitName(event),
        labelForUnit(event.targetId),
        event.amount,
        messages.damageKindLabel(event.damageKind),
        formula,
        event.hpBefore,
        event.hpAfter,
      )}${trigger}${critical}${soulBonus}${primaryTargetBonus}${swordIntentBonus}${tianmoStealthBonus}${qixingCurseBonus}${damageMultiplier}${cultivation}${temporaryAttack}${damageStages}`;
    }
    case "ShieldAbsorbed":
      return `${prefix} ${shieldText(event, labelForUnit)}`;
    case "DamagePrevented":
      return `${prefix} ${labelForUnit(event.targetId)}免疫${messages.damageKindLabel(event.damageKind)}伤害。`;
    case "DamageEvaded":
      return `${prefix} ${labelForUnit(event.targetId)}闪避了${messages.damageKindLabel(event.damageKind)}攻击。`;
    case "DamageAbsorbed":
      return `${prefix} ${absorptionText(event, labelForUnit)}气血 ${event.hpBefore} → ${event.hpAfter}。`;
    case "HealApplied":
      return `${prefix} ${messages.healApplied(
        labelForUnit(event.sourceId),
        labelForUnit(event.targetId),
        event.amount,
        event.hpBefore,
        event.hpAfter,
      )}`;
    case "HealPrevented":
      return `${prefix} ${messages.healPrevented(
        labelForUnit(event.sourceId),
        labelForUnit(event.targetId),
        event.amount,
      )}`;
    case "HealRedirected":
      return `${prefix} ${messages.healRedirected(
        labelForUnit(event.sourceId),
        labelForUnit(event.targetId),
        labelForUnit(event.redirectedTargetId),
        event.intendedAmount,
        event.amount,
        event.redirectBps,
      )}`;
    case "InjuryRestored":
      return `${prefix} ${labelForUnit(event.sourceId)} 为 ${labelForUnit(event.targetId)} 恢复 ${event.amount} 点伤势（${event.injuryBefore} → ${event.injuryAfter}）。`;
    case "ManaDrained":
      return `${prefix} ${labelForUnit(event.sourceId)} 从 ${labelForUnit(event.targetId)} 吸取 ${event.amount} MP（${event.mpBefore} → ${event.mpAfter}）。`;
    case "ManaRestored":
      return `${prefix} ${labelForUnit(event.targetId)} 恢复 ${event.amount} MP（${event.mpBefore} → ${event.mpAfter}）。`;
    case "RageGained":
      return `${prefix} ${labelForUnit(event.targetId)} 获得 ${event.amount} 点愤怒（${event.rageBefore} → ${event.rageAfter}）。`;
    case "RageDrained":
      return `${prefix} ${labelForUnit(event.sourceId)} 使 ${labelForUnit(event.targetId)} 降低 ${event.amount} 点愤怒（${event.rageBefore} → ${event.rageAfter}）。`;
    case "CombatSliceSwapped":
      return `${prefix} ${labelForUnit(event.sourceId)} 与 ${labelForUnit(event.targetId)} 交换`
        + `${event.field === "hp" ? "气血" : "魔法"}（${event.sourceBefore} ⇄ ${event.targetBefore}）。`;
    case "SummonEvolved":
      return `${prefix} ${labelForUnit(event.targetId)} 吞噬进化，进入第 ${event.stage} 次进化形态。`;
    case "OwnerSwallowed":
      return `${prefix} ${labelForUnit(event.sourceId)} ${event.released ? "放出" : "吞入"} ${labelForUnit(event.targetId)}。`;
    case "SummonCreated":
      return `${prefix} ${labelForUnit(event.sourceId)} 召唤了 ${event.label}。`;
    case "StatusApplied":
      return `${prefix} ${messages.statusApplied(
        labelForUnit(event.sourceId),
        labelForUnit(event.targetId),
        messages.statusLabel(event.statusId),
        event.remainingRounds,
        amountIsRate(event) ? event.amount! / 100 + "%" : event.amount,
        event.stacks,
      )}`;
    case "StatusRemoved":
      return `${prefix} ${labelForUnit(event.sourceId)} 移除 ${labelForUnit(event.targetId)} 的${messages.statusLabel(event.statusId)}。`;
    case "StatusTransferred":
      return `${prefix} ${messages.statusTransferred(
        labelForUnit(event.sourceId),
        labelForUnit(event.targetId),
        labelForUnit(event.transferredTargetId),
        messages.statusLabel(event.statusId),
        event.remainingRounds,
      )}`;
    case "ChanceRolled":
      if (event.rollBps === undefined || event.probabilityBps === undefined) return "";
      return `${prefix} ${messages.chanceRolled(
        event.checkId,
        labelForUnit(event.sourceId),
        labelForUnit(event.targetId),
        event.probabilityBps,
        event.rollBps,
        event.success,
      )}`;
    case "FleeResolved":
      return `${prefix} ${labelForUnit(event.actorId)}${event.automatic ? "触发残血自动" : "主动"}逃跑，`
        + `本次成功率 ${event.probabilityBps / 100}%，${event.success ? "成功退场" : "逃跑失败"}。`;
    case "StatusResisted":
      return `${prefix} ${messages.statusResisted(
        labelForUnit(event.sourceId),
        labelForUnit(event.targetId),
        messages.statusLabel(event.statusId),
        event.probabilityBps,
      )}`;
    case "StatusExpired":
      return `${prefix} ${messages.statusExpired(labelForUnit(event.targetId), messages.statusLabel(event.statusId))}`;
    case "StatusBlocked":
      return `${prefix} ${statusBlockedText(event, labelForUnit, messages)}`;
    case "TowerMechanicTriggered":
      return `${prefix} ${labelForUnit(event.sourceId)} 触发神魔之塔机制「${TOWER_MECHANIC_DETAILS[event.mechanicId].name}」${event.targetId === undefined ? "" : `，目标 ${labelForUnit(event.targetId)}`}。`;
    case "CharacterPassiveTriggered":
      return `${prefix} ${labelForUnit(event.sourceId)} 触发${getCharacterIdentity(event.characterId).passiveName}。`;
    case "ActionPlanned":
      return `${prefix} ${labelForUnit(event.actorId)} 运筹帷幄，${labelForUnit(event.allyId)} 紧接着行动。`;
    case "ConsumableUsed":
      return `${prefix} ${messages.consumableUsed(labelForUnit(event.actorId), getInventoryItem(event.itemId).label, event.slotIndex, event.remainingQuantity)}`;
    case "EnergyRestored":
      return `${prefix} ${messages.energyRestored(labelForUnit(event.sourceId), labelForUnit(event.targetId), getInventoryItem(event.itemId).label, event.amount, event.energyBefore, event.energyAfter)}`;
    case "EnergyRegenerated":
      return `${prefix} ${messages.energyRegenerated(event.resource === "set" ? `${labelForUnit(event.targetId)}的套装`
        : event.abilityId ? `${labelForUnit(event.targetId)}的${messages.abilityLabel(event.abilityId)}` : labelForUnit(event.targetId), event.amount, event.energyBefore, event.energyAfter, event.condition)}`;
    case "EnergyDrained":
      return `${prefix} ${messages.energyDrained(labelForUnit(event.sourceId), labelForUnit(event.targetId), messages.abilityLabel(event.abilityId), event.amount, event.energyBefore, event.energyAfter)}`;
    case "EnergyRegenerationBlocked":
      return `${prefix} ${messages.energyRegenerationBlocked(labelForUnit(event.targetId), messages.abilityLabel(event.abilityId), event.preventedAmount, event.energyBefore, event.energyAfter, event.condition)}`;
    case "SetTriggered":
      return `${prefix} ${messages.setTriggered(
        labelForUnit(event.sourceId),
        event.pieceCount,
        event.energyBefore,
        event.energyAfter,
      )}`;
    case "HeroDowned":
      return `${prefix} ${messages.heroDowned(labelForUnit(event.targetId))}`;
    case "NascentSpiritDowned":
      return `${prefix} ${labelForUnit(event.targetId)}（元神）倒下了。`;
    case "SystemDowned":
      return `${prefix} ${messages.systemDowned(labelForUnit(event.targetId))}`;
    case "HeroRevived":
      return `${prefix} ${labelForUnit(event.sourceId)} 复活 ${labelForUnit(event.targetId)}（气血 ${event.hpAfter}）。`;
    case "NascentSpiritRevived":
      return `${prefix} ${labelForUnit(event.sourceId)} 复活元神 ${labelForUnit(event.targetId)}（气血 ${event.hpAfter}）。`;
    case "RevivePrevented":
      return `${prefix} ${labelForUnit(event.targetId)}无法复活。`;
    case "SummonGhosted":
      return `${prefix} ${messages.summonGhosted(labelForUnit(event.targetId), event.reviveRoundsRemaining)}`;
    case "SummonExited":
      return `${prefix} ${messages.summonExited(labelForUnit(event.targetId))}`;
    case "UnitExited":
      return `${prefix} ${messages.unitExited(labelForUnit(event.targetId))}`;
    case "SummonDivineRevived":
      if (event.sourceSkillId === "pomelo-rebirth") return `${prefix} ${labelForUnit(event.targetId)} 触发超级神柚复生，恢复至 ${event.hpAfter} 点气血。`;
      return `${prefix} ${messages.summonDivineRevived(labelForUnit(event.targetId), event.hpAfter)}`;
    case "GhostReviveTick":
      return `${prefix} ${messages.ghostReviveTick(labelForUnit(event.targetId), event.reviveRoundsRemaining)}`;
    case "SummonRevived":
      return `${prefix} ${messages.summonRevived(labelForUnit(event.targetId), event.hpAfter)}`;
    case "ActionFinished":
      return `${prefix} ${messages.actionFinished(labelForUnit(event.actorId), messages.abilityLabel(event.abilityId))}`;
    case "RoundEnded":
      return `${prefix} ${messages.roundEnded()}`;
    case "BattleEnded": {
      if (event.reason === "escape" && event.escapedSide !== undefined) {
        return `${prefix} 战斗结束：${messages.sideLabel(event.escapedSide)}撤退，${messages.sideLabel(event.winner)}获胜。`;
      }
      const winner = event.winner === null ? null : messages.sideLabel(event.winner);
      const defeated = event.defeatedSides.map(messages.sideLabel);
      return `${prefix} ${messages.battleEnded(winner, defeated)}`;
    }
  }
}
