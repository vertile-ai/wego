import { abilities, getAbility } from "./abilities";
import type { BattleView } from "./battle-view";
import { DRAGON_SOUL_SKILLS } from "./dragon-tripod";
import { allDefaultStatusLabels, defaultBattleLogMessages } from "./format-log";
import { formations, formationSkillText } from "./formations";
import { getInventoryItem, itemAmount } from "./inventory";
import { medicineCleanseStatusIds } from "./medicine-cleanse";
import { sets } from "./sets";
import { reasonNames } from "./skill-guide";
import { soulSkillId } from "./soul-skills";
import { starTalentDefinitionByNativeTalentId } from "./star-talents";
import { SUMMON_SKILL_CATALOG } from "./summon-skill-catalog";
import { treasures, treasureDescription } from "./treasures";
import type { AbilityDefinition, ActionRestriction, BattleState, StatusInstance, UnitState } from "./types";
import { blockedBySeal, createBattleUnit } from "./unit";

/** Rule explanations for AI players, in Chinese. What a seal or control stops is judged by the resolver's own checks, never by a hand-written list. */

const LABELS = allDefaultStatusLabels() as Record<string, string>;
const percent = (bps: number) => bps / 100 + "%";

export const RESTRICTION_LABEL: Record<ActionRestriction, string> = {
  skills: "技能封", physicalAndSpell: "物法双封", all: "全封", physical: "物理封", spell: "法术封", rage: "愤怒封",
};

type ActionKind = { label: string; abilityId: string; only?: UnitState["kind"][] };
/** One representative ability per kind of action. */
const ACTIONS: ActionKind[] = [
  { label: "普通攻击", abilityId: "basicAttack" },
  { label: "物理技能", abilityId: "physicalStrike" },
  { label: "法术（含治疗、辅助、封印）", abilityId: "mend" },
  { label: "愤怒特技", abilityId: "rage_haste", only: ["hero"] },
  { label: "法宝", abilityId: "treasure_29052", only: ["hero"] },
  { label: "药品等物品", abilityId: "useItem", only: ["hero", "summon"] },
  { label: "召唤召唤兽", abilityId: "callSummon", only: ["hero"] },
  { label: "召唤元神", abilityId: "callNascentSpirit", only: ["hero"] },
  { label: "保护", abilityId: "protect" },
  { label: "防御", abilityId: "defend" },
  { label: "逃跑", abilityId: "flee" },
];
/** The only treasure that counts as a physical action while still being sealable. */
const PHYSICAL_TREASURE = "treasure_29058";

function limitText(blocked: (id: string) => boolean, kinds: ActionKind[], heroOnly = true): string {
  const no = kinds.filter(kind => blocked(kind.abilityId)).map(kind => kind.label);
  const yes = kinds.filter(kind => !blocked(kind.abilityId)).map(kind => kind.label);
  const treasure = kinds.find(kind => kind.abilityId === "treasure_29052");
  if (heroOnly && treasure && blocked(treasure.abilityId) !== blocked(PHYSICAL_TREASURE)) {
    (blocked(PHYSICAL_TREASURE) ? no : yes).push("法宝净明玉佩");
  }
  if (!no.length) return "";
  return "不能用：" + no.join("、") + (yes.length ? "；还能用：" + yes.join("、") : "");
}

/** What one kind of seal stops, judged action by action by the engine. */
export function restrictionText(restriction: ActionRestriction): string {
  return limitText(id => blockedBySeal(getAbility(id), restriction), ACTIONS);
}

/** Which seals stop this ability. */
export function sealedByText(ability: AbilityDefinition): string {
  if (ability.nativeSkillId === 29004) return "只能在中了封类异常时用，不受封印限制";
  if (ability.nativeSkillId === 1613) return "被封印时也能用";
  if (ability.tags.includes("item")) return "只会被幻术封印挡住";
  const names = (Object.keys(RESTRICTION_LABEL) as ActionRestriction[]).filter(key => blockedBySeal(ability, key)).map(key => RESTRICTION_LABEL[key]);
  return names.length ? "会被" + names.join("、") + "挡住" : "任何封印都挡不住";
}

/** What this unit can and cannot do now. Empty when nothing limits it. */
export function actionLimits(unit: UnitState, state: Pick<BattleState, "round" | "mode">): string {
  if (unit.condition !== "active" || !unit.statuses.length) return "";
  const active = (id: StatusInstance["statusId"]) => unit.statuses.some(s => s.statusId === id
    && (("activeFromRound" in s ? s.activeFromRound : undefined) ?? 0) <= state.round);
  // Opponent units arrive without stats; only statuses decide what they can do, so placeholders are enough.
  const actor = createBattleUnit(unit.baseStats ? unit
    : { traits: [], ...unit, baseStats: { maxHp: 1, maxMp: 1 } as UnitState["baseStats"] } as UnitState, state.mode);
  const reason = (id: string) => actor.actionSkipReason(getAbility(id), state.round);
  // Missing skills say nothing about seals, so only real restrictions count.
  const blocked = (id: string) => {
    const why = reason(id);
    return why !== undefined && !["unavailable-ability", "rage-skill-cooldown"].includes(why)
      || id.startsWith("treasure_") && active("relicMute");
  };
  const kinds = ACTIONS.filter(kind => !kind.only || kind.only.includes(unit.kind));
  if (kinds.every(kind => blocked(kind.abilityId))) return "什么都不能做";
  if (active("feared")) return "所有指令都会改成防御";
  if (active("frenzy")) return "所有指令都会改成随机普通攻击，可能打到己方";
  if (active("confused")) return "所有指令都会改成随机普通攻击敌方";
  const limits = limitText(blocked, kinds, unit.kind === "hero");
  const chaos = active("chaosSeal") && "普通攻击、物理技能、法术和法宝会改成随机普通攻击敌方，愤怒特技、用药、召唤、保护、防御、逃跑照常";
  return [limits, chaos].filter(Boolean).join("；");
}

/** Why the unit cannot use an ability right now; the order may still work if a teammate lifts the control first. Fatigue is left out: `actionLimits` covers it. */
export function blockedReason(unit: UnitState, abilityId: string, state: Pick<BattleState, "round" | "mode">): string | undefined {
  const reason = createBattleUnit(unit, state.mode).actionSkipReason(getAbility(abilityId), state.round);
  if (!reason || ["fatigued", "unavailable-ability", "downed", "ghost", "exited"].includes(reason)) return undefined;
  const label = reasonNames[reason] ?? defaultBattleLogMessages.skipReasonLabel(reason);
  return reason === "rage-skill-cooldown" ? label + "，还剩" + (unit.rageSkillCooldowns?.[abilityId] ?? 0) + "回合" : label;
}

/** Fixed rule text for statuses whose fields and source skill do not say it. */
const EFFECT: Partial<Record<StatusInstance["statusId"], string>> = {
  itemSealed: "不能用药和其他物品，其他行动照常",
  lightSleep: "什么都不能做，扣到气血就醒",
  dizzy: "什么都不能做",
  resting: "只能用药",
  skillLocked: "不能用技能和法宝，还能普通攻击、愤怒特技、用药、召唤、保护、防御",
  exorcismTower: "只能普通攻击、防御、用药",
  formationFrozen: "不能行动，也不会受到攻击",
  feared: "所有指令都会改成防御",
  confused: "所有指令都会改成随机普通攻击敌方",
  frenzy: "所有指令都会改成随机普通攻击，可能打到己方，受到的伤害提高20%",
  chaosSeal: "普通攻击、物理技能、法术和法宝会改成随机普通攻击敌方，愤怒特技、用药、召唤、保护、防御、逃跑照常",
  taunted: "攻击的主目标被强制转向施加者，群攻仍会波及其他人",
  guardedRushCharge: "已蓄力，下回合自动攻击锁定目标，手动指令无效",
  relicMute: "不能使用主动法宝，中招当回合法宝能量清空",
  passiveMute: "被动法宝全部失效",
  relicLamp: "被动法宝和法宝增益失效",
  enchanted: "行动时有几率失败，每失败一次几率减半",
  tamingLocked: "驭兽技能失效",
  soulLocked: "魂技失效",
  buffBlocked: "不能获得任何增益",
  formationColdCamp: "不能获得增益",
  formationEclipse: "首次受到治疗改为扣除治疗量一半的气血，之后治疗无效",
  healingBlocked: "受到治疗时不回气血",
  healingReversal: "每回合第一次受到的治疗转为伤害",
  lingeringMelody: "不能恢复气血",
  medicineDigestion: "受到药品和神技治疗的气血恢复降低30%",
  disoriented: "受到技能和药品治疗的效果降低30%",
  wineResistance: "再喝酒时获得的愤怒减少，剩2回合减20%，剩1回合减15%",
  manaCorrosion: "不能恢复魔法",
  reviveBlocked: "倒地后不能复活，也不触发神佑",
  soulSevered: "倒地后不能被普通复活",
  banishedYin: "倒地后不能被普通复活",
  reviveCooldown: "暂时不能再次复活",
  isolated: "不能被保护，每回合第一次受到的伤害提高",
  unyielding: "剩1点气血硬撑，受到治疗也会在本回合末倒下，不会自动逃跑",
  stealthed: "隐身，没有感知的敌人不能选中，攻击后现身",
  concealmentStealth: "隐身，没有感知的敌人不能选中",
  dragonGaze: "能看见并攻击隐身单位",
  physicalImmune: "免疫物理伤害",
  magicImmune: "免疫法术伤害",
  rageImmune: "免疫愤怒特技伤害",
  sealImmune: "免疫封印",
  abnormalImmune: "免疫新的异常状态，已有的不清除",
  sealMirror: "下一次受到的封印反弹给施法者",
  firstAttackImmune: "抵挡敌方的一次攻击或诅咒",
  sealGuard: "抗封率提高15%",
  poisonGuard: "抵抗新的中毒",
  qiankun: "有15%几率不受降攻、破防、减速等属性异常影响",
  soulErasure: "击倒目标时无视复活和保命效果",
  birthBlessing: "倒地时立即复活，恢复气血上限的30%",
  deception: "倒地时立即复活，恢复气血上限的30%",
  tabooWard: "倒地后在回合末复活，恢复气血上限的30%",
  tripleBlessing: "用不耗能量的单体单段攻击技能时，75%几率再打一次，触发后消失",
  setImmortalityPhase: "本回合不能被选中，回合末倒地",
  transformationRevealed: "变身卡效果暂时失效",
  shieldQi: "受到的物理伤害降低，盾气30%、高级盾气40%，有逆击的攻击者可无视",
  momentum: "物理伤害提高，气势20%、高级气势30%，对勇敢的目标无效",
  intimidation: "法术伤害提高，震慑15%、高级震慑25%，对勇敢的目标无效",
  weakened: "受到的伤害提高20%，再放翻江倒海时伤害降低30%",
  rainAbundance: "双防提高30%，免疫暴击，自身伤害降低50%",
  stoneSkinOpening: "本回合出手前，前三次受击伤害降低，磐石15%、高级磐石25%",
  elementFireWard: "雷系、火系法术有30%几率打不中，免疫暴击",
  elementEarthWard: "水系、土系法术有30%几率打不中，免疫暴击",
  demonCircle: "不算毒，驱魔丹解不掉",
  bound: "使用技能或物理攻击时掉血",
  goldenIron: "门派攻击按伤害回血，门派技能不再扣气血",
  lotusSanctuary: "免疫法术和法系神技伤害，受到的物理伤害提高20%",
  lingyueVoidGuard: "不能被敌方主动选中，群攻仍会波及",
  lingyueProtection: "不能被敌方主动选中，群攻仍会波及",
  tideVortex: "速度降低20%",
};

const TRUE_BODY: Record<string, string> = {
  strength: "物理伤害提高", intellect: "法术伤害提高", guard: "受到的伤害降低", agility: "抗封率提高", vitality: "受到的治疗提高",
};
const SCOPE: Record<string, string> = { physical: "物理", magic: "法术", both: "物理和法术" };
const POISON: Record<string, string> = { summon: "召唤兽毒", plant: "植物毒", animal: "动物毒", magic: "魔法毒", gu: "蚀心蛊" };

/** Numbers carried by the status itself. */
const NUMBERS: Record<string, string> = {
  stacks: "层数", hitsRemaining: "剩余次数", hpAmount: "每回合回气血", injuryAmount: "每回合回伤势",
  damageBonusBps: "造成伤害提高", physicalDamageBonusBps: "物理伤害提高", damageDealtBps: "造成伤害提高", incomingDamageBonusBps: "受到伤害提高",
  damageTakenBonusBps: "受到伤害提高", damageReductionBps: "受到伤害降低", incomingDamageReductionBps: "受到伤害降低",
  outgoingDamageReductionBps: "造成伤害降低", criticalChanceBonusBps: "暴击率提高", criticalDamageBonusBps: "暴击伤害提高",
  physicalAttackBonusBps: "物理攻击提高", magicAttackBonusBps: "法术攻击提高", magicStatBonusBps: "法术攻击和法术防御提高",
  physicalDefenseBonusBps: "物理防御提高", magicDefenseBonusBps: "法术防御提高", magicDefenseBonus: "法术防御提高",
  defenseBonusBps: "双防提高", defenseIgnoreBps: "忽略防御", damageIgnoreReductionBps: "忽略减伤", hitRateBonusBps: "命中提高",
  sealBonusBps: "封印命中提高", sealResistanceBps: "抗封率提高", sealVulnerabilityBps: "更容易被封", healingReceivedBps: "受到治疗提高",
  healingReceivedPenaltyBps: "受到治疗降低", healingRedirectBps: "治疗转给敌方", damageRecoveryBps: "按伤害回血", damageToHealingBps: "按伤害回血",
  reflectBps: "反弹", rageGainMultiplierBps: "愤怒获取只剩", multiplierBps: "魔法和愤怒消耗变为", chanceBps: "触发几率",
  damageMultiplierBps: "伤害倍率", damageBps: "每回合损失气血上限的", hpPercentBps: "恢复气血比例", discountBps: "愤怒消耗降低",
};

function signedEffect(status: StatusInstance): string | undefined {
  const row = status as unknown as Record<string, number | string | undefined>;
  const amount = typeof row.amountBps === "number" ? percent(row.amountBps) : typeof row.amount === "number" ? String(row.amount) : "";
  switch (status.statusId) {
    case "sealed": {
      const restriction = status.restriction ?? "spell";
      return RESTRICTION_LABEL[restriction] + "，" + restrictionText(restriction)
        + (status.sourceSkillId?.endsWith("_heaven_net") ? "，也不能逃跑" : "")
        + (status.sourceSkillId?.endsWith("_web_slow") ? "，不能接受保护" : "");
    }
    case "fatigued": return status.allowDefensiveCommands ? "只能等待、召唤、用药、防御或保护"
      : status.allowItems === false ? "只能等待或召唤" : "只能等待、召唤或用药";
    case "soulGrudge": return status.activeFromRound !== undefined ? "从第" + status.activeFromRound + "回合起不能用技能和法宝，持续一回合" : "忽视双防" + amount;
    case "attackUp": case "attackDown": return SCOPE[status.attackScope] + "攻击" + (status.statusId === "attackUp" ? "提高" : "降低") + amount;
    case "defenseUp": case "defenseDown": return SCOPE[status.defenseScope] + "防御" + (status.statusId === "defenseUp" ? "提高" : "降低") + amount;
    case "thunderShock": return "物理防御降低" + amount;
    case "chaosMark": return "法术防御降低" + amount;
    case "wineDefenseDown": return "双防降低" + amount;
    case "speedUp": return "速度提高" + amount;
    case "speedDown": return "速度降低" + amount;
    case "accuracyDown": return "物理命中降低" + amount;
    case "sealWeakness": return "被封成功率提高" + amount;
    case "healingDown": return "受到的治疗减少" + amount;
    case "shield": return "还能吸收" + amount + "点伤害";
    case "damageReduction": return "受到的" + (status.damageKind ? SCOPE[status.damageKind] : "") + "伤害降低" + amount;
    case "dodgeBoost": return (status.physicalOnly ? "物理" : "物理和法术") + "躲避提高" + amount;
    case "fireThunderWeak": return "受到的火系、雷系法术伤害提高" + amount;
    case "waterEarthWeak": return "受到的水系、土系法术伤害提高" + amount;
    case "soulBreakMagic": return "法术防御降低" + amount;
    case "soulBreakShield": return "物理防御降低" + amount;
    case "soulSpiritSlash": return "法术攻击降低" + amount;
    case "soulForceBreak": return "物理攻击降低" + amount;
    case "soulRevenge": return "物理伤害提高" + amount;
    case "soulEcho": return "法术伤害提高" + amount;
    case "warSoulTrueBody": return (TRUE_BODY[status.attribute] ?? "战魂增益") + amount;
    case "setEnergyFlow": return "每回合末获得愤怒" + amount;
    case "setDamageBoost": return status.damageKind ? "只对" + SCOPE[status.damageKind] + "伤害生效" : undefined;
    case "poison": return (POISON[status.poisonKind ?? "summon"] ?? "中毒") + "，每回合掉血" + status.damage * Math.max(1, status.stacks ?? 1);
    case "energyBlocked": return "能量技能受限" + (status.blocksRage ? "，不能获得愤怒" : "");
    case "deathTether": return status.nativeCurse ? "受到单体伤害减免30%、群体伤害减免15%，被打掉血时可能让攻击者中异常" : undefined;
    case "formationSkill": return [status.actionSpeedBps && "出手速率变为" + percent(status.actionSpeedBps),
      status.damageTakenBps && "受到伤害" + percent(status.damageTakenBps), status.damageToLowestHealBps && "伤害的" + percent(status.damageToLowestHealBps) + "回给己方气血最低者",
      status.speedGapCapBps && "面对更快的敌人时增伤和减伤，上限" + percent(status.speedGapCapBps),
      status.statModifiers?.sealResistanceBps && "抗封率提高" + percent(status.statModifiers.sealResistanceBps),
      status.lethalGuard && "免疫首次致命伤害", status.firstDamageRecovery && "首次受伤时恢复气血", status.seesStealth && "能攻击隐身单位"].filter(Boolean).join("，") || undefined;
    default: return undefined;
  }
}

let sources: Map<string, { label: string; description?: string }> | undefined;
/** Name and text of the skill, set, treasure or star talent behind a `sourceSkillId`. */
export function skillSource(id: string): { label: string; description?: string } | undefined {
  const star = id.match(/^star-talent\.(\d+)$/);
  if (star) {
    const node = starTalentDefinitionByNativeTalentId(Number(star[1]));
    return node && { label: node.name, description: node.displayDescription || node.description };
  }
  sources ??= new Map([
    ...treasures.flatMap(t => t.kind === "passive" && t.skill ? [["treasure_" + t.skill, { label: t.name, description: treasureDescription(t, 1) }] as const] : []),
    ...formations.flatMap(f => f.skill ? [["formation_skill_" + f.skill.id, { label: f.skill.name, description: formationSkillText(f, 1) }] as const] : []),
    ...DRAGON_SOUL_SKILLS.map(s => [soulSkillId(s.id), { label: s.name, description: s.description }] as const),
    ...Object.values(SUMMON_SKILL_CATALOG).map(s => [s.id, { label: s.label, description: s.description }] as const),
    ...Object.entries(abilities).map(([key, a]) => [key, { label: a.label, description: a.description }] as const),
    ...Object.values(sets).map(s => ["set_" + s.id, { label: s.referenceName, description: s.description }] as const),
  ]);
  return sources.get(id);
}

const clean = (text: string | undefined) => text?.replace(/#r/g, " ").replace(/#[A-Za-z]/g, "").replace(/\s+/g, " ").trim() || undefined;

/** The effect of one status on its holder, with its real numbers. */
export function statusEffectText(status: StatusInstance): string {
  const row = status as unknown as Record<string, unknown>;
  const parts = [signedEffect(status) ?? EFFECT[status.statusId]].filter(Boolean) as string[];
  for (const [field, label] of Object.entries(NUMBERS)) {
    const value = row[field];
    if (typeof value !== "number" || value === 0 || field === "stacks" && status.statusId === "poison") continue;
    parts.push(label + (field.endsWith("Bps") ? percent(value) : value));
  }
  if (!parts.length) parts.push(clean(status.sourceSkillId && skillSource(status.sourceSkillId)?.description) ?? "效果未公开");
  if (status.dispellable === false) parts.push("普通驱散解不掉");
  return parts.join("，");
}

/** General text for looking up a status that is not on the field. */
export function statusRuleText(statusId: StatusInstance["statusId"]): string | undefined {
  if (statusId === "sealed") return (Object.keys(RESTRICTION_LABEL) as ActionRestriction[]).map(key => RESTRICTION_LABEL[key] + "：" + restrictionText(key)).join("。");
  return EFFECT[statusId];
}

const CLEANSE = { seal: "封类异常", poison: "毒", attribute: "属性类异常", alcohol: "酒类异常" } as const;

/** What a battle item does, with real numbers at this quality and target level. */
export function battleItemText(itemId: string, quality: number | undefined, level: number): string {
  const effect = getInventoryItem(itemId).combatEffect;
  if (!effect) return "";
  if (effect.kind === "hidden-weapon") return "暗器，对一名敌人造成" + effect.baseDamage + "点固定伤害";
  if (effect.kind === "wine") {
    return ["只由使用者自己喝，愤怒+" + itemAmount(effect.rage, quality),
      effect.defenseDown && "双防降低" + itemAmount(effect.defenseDown, quality) + "直到战斗结束",
      effect.frenzy && "随后疯狂2到3回合，只能随机普通攻击，可能打己方，受到伤害提高20%", "喝后有酒抗，连喝愤怒递减"].filter(Boolean).join("，");
  }
  const amount = (value: Parameters<typeof itemAmount>[0]) => itemAmount(value, quality, level);
  return [effect.revive ? "只对倒地人物有效，复活" : "只对存活目标有效",
    effect.hp && "回气血" + amount(effect.hp), effect.injury && "治伤势" + amount(effect.injury), effect.mp && "回魔法" + amount(effect.mp),
    effect.cleanse && "解" + CLEANSE[effect.cleanse] + "（" + [...new Set([...medicineCleanseStatusIds(effect.cleanse)].map(id => LABELS[id] ?? id))].join("、") + "）",
    effect.cleanse === "seal" && "之后2回合抗封率提高15%。目标没有封类异常时，下回合会昏眩，不能行动",
    effect.cleanse === "poison" && "之后1回合抗毒", effect.cleanse === "attribute" && "附加乾坤2回合",
  ].filter(Boolean).join("，");
}

/** Everything the raw snapshot leaves unexplained, for AI players on the formal interface. */
export function battleGuide(snapshot: BattleView) {
  const { state } = snapshot;
  const units = Object.values(state.units);
  const own = units.filter(unit => unit.side === snapshot.playerSide);
  const visible = (status: StatusInstance) => snapshot.statusPolarities?.[status.statusId] !== "internal";
  const items = own.flatMap(unit => (unit.combatItemSlots ?? []).flatMap(slot => slot
    ? [[slot.itemId + ":" + (slot.quality ?? 0), battleItemText(slot.itemId, slot.quality, unit.level ?? 0)] as const] : []));
  return {
    seals: Object.fromEntries((Object.keys(RESTRICTION_LABEL) as ActionRestriction[]).map(key => [key, RESTRICTION_LABEL[key] + "，" + restrictionText(key)])),
    units: Object.fromEntries(units.filter(unit => unit.statuses.some(visible)).map(unit => [unit.id, {
      ...(actionLimits(unit, state) ? { limits: actionLimits(unit, state) } : {}),
      statuses: unit.statuses.filter(visible).map(status => ({ statusId: status.statusId, label: LABELS[status.statusId] ?? status.statusId, effect: statusEffectText(status) })),
    }])),
    abilities: Object.fromEntries([...new Set(own.flatMap(unit => "abilityIds" in unit ? unit.abilityIds ?? [] : []))]
      .map(id => [id, sealedByText(getAbility(id))])),
    items: Object.fromEntries(items),
  };
}
