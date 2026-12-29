import catalog from "./data/battle-formations.json";
import type { BaseStats } from "./types";

export const DEFAULT_FORMATION_ID = "normal";
/** Native activation condition: a formation needs 5 units to activate; with fewer than five it acts as the normal formation. */
export const FORMATION_REQUIRED_HEROES = 5;
/** Native morale panel: the formation skill icon lights up when morale reaches 250. */
export const FORMATION_MORALE_MAX = 250;
/** Native formation skill manual: formation skills can be raised to level 6 at most. */
export const FORMATION_SKILL_MAX_LEVEL = 6;

/**
 * A single slot or pet effect from native 03187 `LINEUPEFFECTDATA`; all percentages are in basis points.
 * Range fields roll within the range on each damage instance; "physical/magic" fields apply only to physical and
 * magic damage.
 */
export interface FormationEffect {
  damageDealtBps?: number;
  damageDealtRangeBps?: [number, number];
  physicalMagicDamageBps?: number;
  physicalDamageBps?: number;
  magicDamageBps?: number;
  fixedDamageBps?: number;
  physicalDamageTakenBps?: number;
  physicalMagicFlatDamage?: number;
  magicDamageRangeBps?: [number, number];
  damageTakenBps?: number;
  damageTakenRangeBps?: [number, number];
  physicalMagicDamageTakenBps?: number;
  physicalMagicFlatDamageTaken?: number;
  criticalDamageTakenReductionBps?: number;
  healingReceivedBps?: number;
  speedBps?: number;
  /** Shifts the whole entry speed variance range. */
  speedRollShiftBps?: number;
  physicalDodgeRateBps?: number;
  magicDodgeRateBps?: number;
  /** Skill dodge: the reference game's newer name for spell dodge; physical skills use physical dodge only. */
  skillDodgeRateBps?: number;
  sealResistanceBps?: number;
}

export interface FormationDefinition {
  id: string;
  label: string;
  type: string;
  source: string;
  /** Slots 1 to 5 by battle position; unrelated to the leader. */
  positions: Array<{ text: string; effect: FormationEffect }>;
  /** Pet bonus: applies to all fielded summons. */
  pet: { text: string; effect: FormationEffect };
  /** Native formation skill IDs 610-617; 618 and 619 of the eagle-roar and thunder formations are WEGO designs with no native description. */
  skill?: { id: number; name: string; nativeDescription?: string };
  /** Countered formations and the counter amount. */
  restrains: Record<string, number>;
}

export const formations = catalog as unknown as FormationDefinition[];

export function getFormation(id: string): FormationDefinition {
  const formation = formations.find(entry => entry.id === id);
  if (!formation) throw new Error("请选择有效的阵法。");
  return formation;
}

/** Damage modifier of the attacker's formation against the defender's: positive when countering, negative when countered. */
export function formationRestraintBps(attackerId: string | undefined, defenderId: string | undefined): number {
  const attacker = getFormation(attackerId ?? DEFAULT_FORMATION_ID);
  const defender = getFormation(defenderId ?? DEFAULT_FORMATION_ID);
  return (attacker.restrains[defender.id] ?? 0) - (defender.restrains[attacker.id] ?? 0);
}

function percent(bps: number): string {
  return `${bps / 100}%`;
}

export function formationRestraintLists(formation: FormationDefinition) {
  const restrains = Object.entries(formation.restrains).map(([id, bps]) => ({ id, label: getFormation(id).label, bps }));
  const restrainedBy = formations
    .filter(other => other.restrains[formation.id] !== undefined)
    .map(other => ({ id: other.id, label: other.label, bps: other.restrains[formation.id]! }));
  return { restrains, restrainedBy };
}

/** Formation skill values by level; the native data only gives effect text, so the values are WEGO settings. */
export interface FormationSkillValues {
  /** Damage bonus of tianfan difu, hanfeng xiying, zhetian biri, menghu tianyi, zhiniao aoxiang and yingji changkong. */
  damageBonusBps: number;
  /** Maximum damage swing against a faster opponent. */
  speedGapCapBps: number;
  /** Damage reduction of qianlong wuyong. */
  dragonReductionBps: number;
  /** Freeze chance of hanfeng xiying. */
  freezeChanceBps: number;
  /** Seal resistance bonus of leiting wanjun. */
  sealResistanceBps: number;
}

export function formationSkillValues(level: number): FormationSkillValues {
  const step = Math.max(1, Math.min(FORMATION_SKILL_MAX_LEVEL, Math.floor(level))) - 1;
  return {
    damageBonusBps: 500 + step * 200,
    speedGapCapBps: 800 + step * 200,
    dragonReductionBps: 1000 + step * 200,
    freezeChanceBps: 1500 + step * 300,
    sealResistanceBps: 1000 + step * 300,
  };
}

/** Player description of a formation skill at a given level. */
export function formationSkillText(formation: FormationDefinition, level: number): string {
  if (!formation.skill) return "无阵技";
  const values = formationSkillValues(level);
  const lines: Record<number, string> = {
    610: `敌方全体进入2回合“识破”（暂时失去变身效果，乾坤丹可解）；己方全体进入1回合“天翻地覆”，造成的伤害+${percent(values.damageBonusBps)}，附加时解除自身异常状态。`,
    611: `己方全体和本回合中途出场的宠物获得1回合“以逸待劳”。面对更快的敌人，速度差越大，增伤和减伤越多，上限均为${percent(values.speedGapCapBps)}。`,
    612: `清除敌方可驱散的增益，1回合内禁止获得增益（乾坤丹可解）。己方全体获得1回合“风魂”，伤害+${percent(values.damageBonusBps)}。从敌方最多抽取4个目标，各有${percent(values.freezeChanceBps)}几率冰冻1回合，期间不能行动也不会受到攻击（灵心丸可解）。`,
    613: `敌方全体1回合内首次获得治疗时改为扣除治疗量50%的气血，之后治疗无效（乾坤丹可解）。己方全体获得1回合“战魂”，伤害+${percent(values.damageBonusBps)}。`,
    614: `己方全体1回合内受到的伤害-${percent(values.dragonReductionBps)}，同时各获得自身等级×5的护盾，持续2回合。`,
    615: `己方全体进入1回合“虎翼”，造成的伤害+${percent(values.damageBonusBps)}；当回合每次行动造成伤害的35%为己方气血最低的单位恢复气血与伤势。`,
    616: `己方全体进入1回合“翱翔”，造成的伤害+${percent(values.damageBonusBps)}，当回合出手速率提高为150%。`,
    617: `己方全体1回合内免疫异常状态和首次致命伤害。首次受到伤害时恢复最大气血的10%及等量伤势。`,
    618: `己方全体进入1回合“鹰击长空”，造成的伤害+${percent(values.damageBonusBps)}，当回合能看见并攻击隐身单位。`,
    619: `解除己方全员的封印类状态；己方全体进入2回合“雷绝”，抗封印+${percent(values.sealResistanceBps)}。`,
  };
  return lines[formation.skill.id] ?? "";
}

function effectHasValue(effect: FormationEffect): boolean {
  return Object.keys(effect).length > 0;
}

/** Full player-facing description: type, slots, pet bonus, activation condition, formation skill and counters. */
export function formationDescription(formation: FormationDefinition, skillLevel = 1): string {
  const { restrains, restrainedBy } = formationRestraintLists(formation);
  return [
    `类型：${formation.type}`,
    ...formation.positions.map((position, index) => `${index + 1}号位：${position.text}`),
    `宠物加成：${effectHasValue(formation.pet.effect) ? formation.pet.text : "无"}`,
    `启动条件：出战人物满${FORMATION_REQUIRED_HEROES}人`,
    `阵技：${formation.skill ? `${formation.skill.name}·${skillLevel}级——${formationSkillText(formation, skillLevel)}` : "无"}`,
    `克制：${restrains.length ? restrains.map(entry => `${entry.label}${percent(entry.bps)}`).join("、") : "无"}`,
    `被克：${restrainedBy.length ? restrainedBy.map(entry => `${entry.label}${percent(entry.bps)}`).join("、") : "无"}`,
    `来源：${formation.source}`,
  ].join("\n");
}

export function formationCatalog() {
  return formations.map(formation => ({
    ...formation,
    ...formationRestraintLists(formation),
    skillLevels: formation.skill
      ? Array.from({ length: FORMATION_SKILL_MAX_LEVEL }, (_, index) => formationSkillText(formation, index + 1))
      : [],
    description: formationDescription(formation),
  }));
}

/** Speed, dodge, crit-damage reduction and seal resistance fold directly into the panel; damage modifiers are read per unit by the resolver. */
export function applyFormationStats(stats: BaseStats, effect: FormationEffect, previous?: FormationEffect): BaseStats {
  // A copied panel may already contain another seat's additive bonuses.
  const add = (value: number | undefined, key: "physicalDodgeRateBps" | "magicDodgeRateBps"
    | "sealResistanceBps" | "criticalDamageTakenReductionBps") => {
    const delta = (effect[key] ?? 0) - (previous?.[key] ?? 0);
    return delta ? (value ?? 0) + delta : value;
  };
  const next: BaseStats = {
    ...stats,
    speed: Math.max(1, Math.floor(stats.speed * (10_000 + (effect.speedBps ?? 0)) / 10_000)),
  };
  const physicalDodgeRateBps = add(stats.physicalDodgeRateBps, "physicalDodgeRateBps");
  const magicDodgeRateBps = add(stats.magicDodgeRateBps, "magicDodgeRateBps");
  const sealResistanceBps = add(stats.sealResistanceBps, "sealResistanceBps");
  const dragonCriticalDamageReductionBps = add(stats.dragonCriticalDamageReductionBps, "criticalDamageTakenReductionBps");
  if (physicalDodgeRateBps !== undefined) next.physicalDodgeRateBps = physicalDodgeRateBps;
  if (magicDodgeRateBps !== undefined) next.magicDodgeRateBps = magicDodgeRateBps;
  if (sealResistanceBps !== undefined) next.sealResistanceBps = sealResistanceBps;
  if (dragonCriticalDamageReductionBps !== undefined) next.dragonCriticalDamageReductionBps = dragonCriticalDamageReductionBps;
  return next;
}
