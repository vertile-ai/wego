import type { Battle } from "./battle";
import { FORMATION_MORALE_MAX, formationSkillText, formationSkillValues, getFormation, type FormationDefinition } from "./formations";
import { BASIS_POINTS } from "./rules";
import { isSealTypeStatusId } from "./round/status";
import { seesStealth } from "./round/targets";
import { isHidden } from "./summon-skills";
import { statusIsDispellable, statusIsNegative, statusIsPositive } from "./status-classes";
import type { RandomSource } from "./resolve-round";
import type { BattleEvent, BattleEventInput, BattleState, RoundOrders, SideId, StatusInstance } from "./types";
import type { BattleUnit } from "./unit";

interface Emitter {
  emit: (input: BattleEventInput) => BattleEvent;
}

/** Source skill id of a formation-skill status, used by the UI for name and icon. */
export function formationSkillSourceId(skillId: number): string {
  return `formation_skill_${skillId}`;
}

/** Only a team with a learned formation skill can spend morale. */
export function sideFormationSkill(battle: Battle, side: SideId): { formation: FormationDefinition; level: number } | undefined {
  const team = battle.unitsOn(side).find(unit => unit.kind === "hero" && unit.teamModifiers?.formationSkillLevel !== undefined)?.teamModifiers;
  if (!team?.formationSkillLevel) return undefined;
  const formation = getFormation(team.formationId);
  return formation.skill ? { formation, level: team.formationSkillLevel } : undefined;
}

function opposite(side: SideId): SideId {
  return side === "ours" ? "enemy" : "ours";
}

function present(unit: BattleUnit): boolean {
  return unit.isActive();
}

function removeMatching(collector: Emitter, actionId: string, sourceId: string, unit: BattleUnit, predicate: (status: StatusInstance) => boolean): void {
  for (const removed of unit.removeStatuses(predicate)) {
    collector.emit({ type: "StatusRemoved", actionId, sourceId, targetId: unit.id, statusId: removed.statusId,
      ...(removed.sourceSkillId ? { sourceSkillId: removed.sourceSkillId } : {}) });
  }
}

function apply(collector: Emitter, actionId: string, sourceId: string, unit: BattleUnit, status: StatusInstance): void {
  unit.applyStatusInstance(status);
  collector.emit({ type: "StatusApplied", actionId, sourceId, targetId: unit.id, statusId: status.statusId,
    remainingRounds: status.remainingRounds, ...(status.sourceSkillId ? { sourceSkillId: status.sourceSkillId } : {}) });
}

/** Resolve once per side before the first action. */
export function activateFormationSkills(battle: Battle, collector: Emitter, orders: RoundOrders, random: RandomSource): void {
  const used = new Set<SideId>();
  for (const order of orders) {
    if (!order.formationSkill) continue;
    const actor = battle.findUnit(order.actorId);
    if (!actor || actor.kind !== "hero" || !present(actor) || used.has(actor.side)) continue;
    const active = sideFormationSkill(battle, actor.side);
    const morale = battle.formationMorale[actor.side] ?? 0;
    if (!active || morale < FORMATION_MORALE_MAX) continue;
    used.add(actor.side);
    battle.formationMorale[actor.side] = 0;
    const skill = active.formation.skill!;
    collector.emit({ type: "FormationSkillActivated", side: actor.side, actorId: actor.id, skillId: skill.id, level: active.level, moraleBefore: morale });
    collector.emit({ type: "FormationMoraleChanged", side: actor.side, before: morale, after: 0 });
    resolveFormationSkill(battle, collector, actor, skill.id, active.level, random);
  }
}

function resolveFormationSkill(battle: Battle, collector: Emitter, actor: BattleUnit, skillId: number, level: number, random: RandomSource): void {
  const actionId = `r${battle.round}-formation-${actor.side}`;
  const sourceSkillId = formationSkillSourceId(skillId);
  const values = formationSkillValues(level);
  // Knocked-out units do not receive formation skills. Stealthed units (either side) can receive one only if the caster has detection; the caster itself is exempt.
  const sees = seesStealth(actor);
  const allies = battle.unitsOn(actor.side).filter(unit => present(unit) && (unit === actor || sees || !isHidden(unit)));
  const enemies = battle.unitsOn(opposite(actor.side)).filter(unit => present(unit) && (sees || !isHidden(unit)));
  const buff = (unit: BattleUnit, fields: Partial<Extract<StatusInstance, { statusId: "formationSkill" }>>) => {
    apply(collector, actionId, actor.id, unit, { statusId: "formationSkill", sourceId: actor.id, remainingRounds: 1,
      skillId, sourceSkillId, special: true, ...fields });
  };
  const debuff = (unit: BattleUnit, status: StatusInstance) => apply(collector, actionId, actor.id, unit, { ...status, sourceSkillId, special: true });
  switch (skillId) {
    case 610:
      for (const enemy of enemies) debuff(enemy, { statusId: "transformationRevealed", sourceId: actor.id, remainingRounds: 2 });
      for (const ally of allies) {
        if (ally.hasStatus("formationColdCamp")) continue;
        removeMatching(collector, actionId, actor.id, ally, status => statusIsNegative(status) && statusIsDispellable(status));
        buff(ally, { damageDealtBps: values.damageBonusBps });
      }
      break;
    case 611:
      for (const ally of allies) buff(ally, { speedGapCapBps: values.speedGapCapBps });
      break;
    case 612: {
      for (const enemy of enemies) {
        removeMatching(collector, actionId, actor.id, enemy, status => statusIsPositive(status) && statusIsDispellable(status));
        debuff(enemy, { statusId: "formationColdCamp", sourceId: actor.id, remainingRounds: 1 });
      }
      for (const ally of allies) buff(ally, { damageDealtBps: values.damageBonusBps });
      const candidates = [...enemies];
      for (let picked = 0; picked < 4 && candidates.length > 0; picked += 1) {
        const pickRoll = random({ round: battle.round, actionId, sourceId: actor.id, targetId: actor.id, checkId: "formation.freeze-target" });
        const target = candidates.splice(Math.floor(pickRoll * candidates.length / BASIS_POINTS), 1)[0]!;
        const roll = random({ round: battle.round, actionId, sourceId: actor.id, targetId: target.id, checkId: "formation.freeze" });
        const success = roll < values.freezeChanceBps;
        collector.emit({ type: "ChanceRolled", actionId, sourceId: actor.id, targetId: target.id, checkId: "formation.freeze",
          probabilityBps: values.freezeChanceBps, rollBps: roll, success });
        if (success) debuff(target, { statusId: "formationFrozen", sourceId: actor.id, remainingRounds: 1 });
      }
      break;
    }
    case 613:
      for (const enemy of enemies) {
        debuff(enemy, { statusId: "formationEclipse", sourceId: actor.id, remainingRounds: 1 });
      }
      for (const ally of allies) buff(ally, { damageDealtBps: values.damageBonusBps });
      break;
    case 614:
      for (const ally of allies) {
        buff(ally, { damageTakenBps: -values.dragonReductionBps });
        apply(collector, actionId, actor.id, ally, { statusId: "shield", sourceId: actor.id, remainingRounds: 2,
          amount: ally.level * 5, sourceSkillId, special: true });
      }
      break;
    case 615:
      for (const ally of allies) buff(ally, { damageDealtBps: values.damageBonusBps, damageToLowestHealBps: 3_500 });
      break;
    case 616:
      for (const ally of allies) buff(ally, { damageDealtBps: values.damageBonusBps, actionSpeedBps: 15_000 });
      break;
    case 617:
      for (const ally of allies) buff(ally, { lethalGuard: true, firstDamageRecovery: true });
      break;
    case 618:
      for (const ally of allies) buff(ally, { damageDealtBps: values.damageBonusBps, seesStealth: true });
      break;
    case 619:
      for (const ally of allies) {
        if (ally.hasStatus("formationColdCamp")) continue;
        removeMatching(collector, actionId, actor.id, ally, status => isSealTypeStatusId(status.statusId));
        buff(ally, { remainingRounds: 2, statModifiers: { sealResistanceBps: values.sealResistanceBps } });
      }
      break;
  }
}

/**
 * Morale accumulated at round end: damage taken and dealt by the side, scaled by the target's max HP, plus knockouts counted
 * separately, plus a per-round base value.
 * Damage taken weighs more than damage dealt, so the side taking more hits fills morale faster.
 */
export const MORALE_BASE_PER_ROUND = 8;
export const MORALE_PER_MAX_HP_TAKEN = 20;
export const MORALE_PER_MAX_HP_DEALT = 6;
export const MORALE_PER_DOWNED = 4;

export function accumulateFormationMorale(battle: Battle, collector: Emitter, events: readonly BattleEvent[]): void {
  const gains: Record<SideId, number> = { ours: 0, enemy: 0 };
  for (const event of events) {
    if (event.type !== "DamageApplied") continue;
    const target = battle.findUnit(event.targetId);
    const source = battle.findUnit(event.sourceId);
    if (!target || !source || source.side === target.side) continue;
    const lost = Math.max(0, event.hpBefore - event.hpAfter);
    const ratio = lost / Math.max(1, target.baseStats.maxHp);
    gains[target.side] += ratio * MORALE_PER_MAX_HP_TAKEN;
    const hitHero = target.kind === "hero" && lost > 0;
    gains[source.side] += Math.max(hitHero ? 1 : 0, ratio * MORALE_PER_MAX_HP_DEALT);
    if (hitHero && event.hpAfter === 0) gains[source.side] += MORALE_PER_DOWNED;
  }
  for (const side of ["ours", "enemy"] as const) {
    if (!sideFormationSkill(battle, side) || !battle.unitsOn(side).some(present)) continue;
    const before = battle.formationMorale[side] ?? 0;
    const after = Math.min(FORMATION_MORALE_MAX, before + Math.floor(MORALE_BASE_PER_ROUND + gains[side]));
    if (after === before) continue;
    battle.formationMorale[side] = after;
    collector.emit({ type: "FormationMoraleChanged", side, before, after });
  }
}

/** One side's formation skill and morale in the battle snapshot; null when there is no formation skill. */
export function formationSkillOverview(state: BattleState, side: SideId) {
  const team = Object.values(state.units).find(unit => unit.side === side && unit.kind === "hero"
    && unit.teamModifiers?.formationSkillLevel !== undefined)?.teamModifiers;
  if (!team?.formationSkillLevel) return null;
  const formation = getFormation(team.formationId);
  if (!formation.skill) return null;
  const morale = state.formationMorale?.[side] ?? 0;
  return {
    formationId: formation.id, formationLabel: formation.label, skillId: formation.skill.id, name: formation.skill.name,
    level: team.formationSkillLevel, morale, max: FORMATION_MORALE_MAX, ready: morale >= FORMATION_MORALE_MAX,
    description: formationSkillText(formation, team.formationSkillLevel),
  };
}
