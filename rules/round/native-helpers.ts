import type { Battle } from "../battle";
import type { StatusInstance } from "../types";
import type { BattleUnit } from "../unit";
import { statusIsPositive } from "../status-classes";
import { emitStatusRemovals, sameSkill } from "./status";
import { readRoll, type EventCollector, type RandomSource } from "./shared";

export function remove(
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  unit: BattleUnit,
  matches: (s: StatusInstance) => boolean,
  dispel = false,
) {
  const removed = unit.removeStatuses(matches);
  emitStatusRemovals(collector, actionId, actor.id, unit.id, removed, dispel ? "dispel" : undefined);
  return removed;
}

export function give(collector: EventCollector, actionId: string, unit: BattleUnit, status: StatusInstance) {
  unit.applyStatusInstance(status);
  collector.emit({
    type: "StatusApplied",
    actionId,
    sourceId: status.sourceId,
    targetId: unit.id,
    statusId: status.statusId,
    remainingRounds: status.remainingRounds,
    sourceSkillId: status.sourceSkillId,
  });
}

export function randomUnit(
  units: BattleUnit[],
  source: BattleUnit,
  battle: Battle,
  actionId: string,
  random: RandomSource,
  hitIndex: number,
) {
  if (!units.length) return;
  const roll = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId: source.id,
    targetId: source.id,
    checkId: "sect-target-count",
    hitIndex,
  });
  return units[Math.floor((units.length * roll) / 10_000)];
}

/** Applies a buff: fails without refreshing its rounds when the same buff from the same skill is already present; negative statuses are written as usual. */
export function giveBuff(collector: EventCollector, actionId: string, unit: BattleUnit, status: StatusInstance) {
  if (statusIsPositive(status) && unit.statuses.some((current) => (
    current.statusId === status.statusId && sameSkill(current.sourceSkillId, status.sourceSkillId)))) {
    collector.emit({ type: "StatusBlocked", actionId, sourceId: status.sourceId, targetId: unit.id,
      statusId: status.statusId, reason: "already-present" });
    return;
  }
  give(collector, actionId, unit, status);
}
