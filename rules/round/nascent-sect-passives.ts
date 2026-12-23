import type { Battle } from "../battle";
import { isGhostCreature, pointsRatioBps } from "../summon-skills";
import { BASIS_POINTS } from "../rules";
import type { BattleTime, SummonSkillCheckId } from "../types";
import type { BattleUnit } from "../unit";
import { getAbility } from "../abilities";
import type { DamageRequest, EventCollector, RandomSource } from "./shared";
import { rollSummonChance } from "./summon-skill-effects";

/**
 * Innate sect passives of a nascent spirit after it joins a sect; the text comes from `signatureDescription` in the child sect catalog.
 * Active when the unit has the passive id `sect-<sect id>`. Where the text only gives a floor and a cap, the chance is linear in the share of strength or magic points out of a full build (WEGO setting).
 */
export function hasNascentSect(unit: Pick<BattleUnit, "hasSummonSkill">, sectId: string): boolean {
  return unit.hasSummonSkill(`sect-${sectId}`);
}

/** Text: "at least 5%, at most 30%, affected by points". */
function pointsChanceBps(points: number | undefined, level: number): number {
  return 500 + Math.floor(2_500 * pointsRatioBps(points, level) / BASIS_POINTS);
}

function isPrimaryPhysical(request: DamageRequest): boolean {
  return request.damageKind === "physical" && request.trigger === undefined && request.actionId !== undefined;
}

function roll(battle: Battle, collector: EventCollector, random: RandomSource, request: DamageRequest,
  source: BattleUnit, target: BattleUnit, checkId: SummonSkillCheckId, chanceBps: number): boolean {
  return rollSummonChance(battle, collector, random, request.actionId, source.id, target.id, checkId, chanceBps, request.hitIndex);
}

/** Tiance: normal attacks or physical spells have a chance to temporarily add level x 1 attack. */
export function nascentSectAttackBonus(battle: Battle, collector: EventCollector, random: RandomSource,
  request: DamageRequest, source: BattleUnit, target: BattleUnit): number {
  if (!hasNascentSect(source, "tiance") || !isPrimaryPhysical(request) || source.side === target.side) return 0;
  const strength = source.toState().attributePoints?.strength;
  return roll(battle, collector, random, request, source, target, "nascent.sect-tiance", pointsChanceBps(strength, source.level))
    ? source.level : 0;
}

/** Tianmo Li: physical attacks have a chance to ignore 20% defense; Donghai Longgong: spells have a chance to ignore 20% spirit. */
export function nascentSectDefenseIgnoreBps(battle: Battle, collector: EventCollector, random: RandomSource,
  request: DamageRequest, source: BattleUnit, target: BattleUnit): number {
  if (source.side === target.side) return 0;
  if (hasNascentSect(source, "tianmo_li") && isPrimaryPhysical(request)) {
    const strength = source.toState().attributePoints?.strength;
    return roll(battle, collector, random, request, source, target, "nascent.sect-tianmo", pointsChanceBps(strength, source.level)) ? 2_000 : 0;
  }
  if (hasNascentSect(source, "donghai_longgong") && request.damageKind === "magic" && request.actionId !== undefined) {
    const magic = source.effectiveStats().summonMagicPoints;
    return roll(battle, collector, random, request, source, target, "nascent.sect-donghai", pointsChanceBps(magic, source.level)) ? 2_000 : 0;
  }
  return 0;
}

/**
 * Damage result bonuses and reductions: Qixing Fangcun doubles against ghosts; Lingxiao Tiangong deals +15% physical to targets that have not acted this round;
 * Zhenyuan Wuzhuang deals +25% physical to targets that have not executed an enemy-targeted order this round; Wanshou Ling scales with own lost HP, 5% to 30%;
 * Youming Difu takes 10% less spell damage and 15% less physical damage at night.
 */
export function nascentSectResultBonusBps(collector: EventCollector, request: DamageRequest,
  source: BattleUnit, target: BattleUnit, targetTime: BattleTime): number {
  if (source.side === target.side || request.damageKind !== "physical" && request.damageKind !== "magic") return 0;
  let bonus = 0;
  if (hasNascentSect(source, "qixing_fangcun") && isGhostCreature(target)) bonus += BASIS_POINTS;
  if (request.damageKind === "physical") {
    const started = collector.events.filter(event => event.type === "ActionStarted" && event.actorId === target.id);
    if (hasNascentSect(source, "lingxiao_tiangong") && started.length === 0) bonus += 1_500;
    if (hasNascentSect(source, "zhenyuan_wuzhuang")
      && !started.some(event => event.type === "ActionStarted" && getAbility(event.abilityId).targetSide === "enemy")) bonus += 2_500;
  }
  if (hasNascentSect(source, "wanshou_ling")) {
    const maxHp = Math.max(1, source.baseStats.maxHp);
    bonus += 500 + Math.floor(2_500 * (maxHp - source.hp) / maxHp);
  }
  if (hasNascentSect(target, "youming_difu")) {
    if (request.damageKind === "magic") bonus -= 1_000;
    if (request.damageKind === "physical" && targetTime.isNight) bonus -= 1_500;
  }
  return bonus;
}

/** Qixing Fangcun: HP restored by spells +20%; Lingyue Shan: item effects +10% (the extra 10% self healing received counts in the panel). */
export function nascentSectHealingReceivedBps(target: Pick<BattleUnit, "hasSummonSkill">, medicine: boolean): number {
  if (medicine) return hasNascentSect(target, "lingyue") ? 1_000 : 0;
  return hasNascentSect(target, "qixing_fangcun") ? 2_000 : 0;
}
