import { Battle } from "../battle";
import {
  GUIXU_ASSASSIN_CAP_BPS,
  GUIXU_ASSASSIN_STEP_BPS,
  GUIXU_DUEL_CAP_BPS,
  GUIXU_DUEL_STEP_BPS,
  GUIXU_FATAL_REVIVE_BLOCK_ROUNDS,
  GUIXU_FRENZY_PER_LOST_BPS,
  GUIXU_MUTANT_CAP_BPS,
  GUIXU_MUTANT_STATUS_ROUNDS,
  GUIXU_MUTANT_STEP_BPS,
  GUIXU_MUTATION_STEP_BPS,
} from "../guixu";
import { BASIS_POINTS } from "../rules";
import { TOWER_LIFE_LINK_ROUND } from "../tower-mechanics";
import type { BattleUnit } from "../unit";
import { type EventCollector, type RandomSource, readRoll } from "./shared";

/** Guixu affix bonus to the attacker of one damage instance between sides (basis points): duel, mutation, assassination, fierce battle, adaptation. */
export function guixuOutgoingDamageBonusBps(battle: Battle, source: BattleUnit, target: BattleUnit): number {
  if (source.side === target.side) return 0;
  let bonus = 0;
  if (source.hasGuixuAffix("juedou")) bonus += Math.min(GUIXU_DUEL_CAP_BPS, battle.round * GUIXU_DUEL_STEP_BPS);
  if (source.hasGuixuAffix("jibian")) bonus += source.guixuClearedStages * GUIXU_MUTATION_STEP_BPS;
  if (source.hasGuixuAffix("ansha")) {
    const fallen = battle.unitsOn(source.side).filter(unit => unit.id !== source.id && unit.countsAsDefeated()).length;
    bonus += Math.min(GUIXU_ASSASSIN_CAP_BPS, fallen * GUIXU_ASSASSIN_STEP_BPS);
  }
  if (source.hasGuixuAffix("jizhan") && source.baseStats.maxHp > 0) {
    const lostBps = Math.max(0, Math.min(BASIS_POINTS, Math.floor((source.baseStats.maxHp - source.hp) * BASIS_POINTS / source.baseStats.maxHp)));
    bonus += Math.floor(lostBps * GUIXU_FRENZY_PER_LOST_BPS / BASIS_POINTS);
  }
  const mutant = source.statuses.find(status => status.statusId === "guixuMutant");
  if (mutant && "remainingRounds" in mutant) {
    const rounds = Math.max(1, GUIXU_MUTANT_STATUS_ROUNDS - mutant.remainingRounds + 1);
    bonus += Math.min(GUIXU_MUTANT_CAP_BPS, rounds * GUIXU_MUTANT_STEP_BPS);
  }
  return bonus;
}

/** Guixu affix bonus to the receiver of one damage instance between sides (basis points): duel. */
export function guixuIncomingDamageBonusBps(battle: Battle, source: BattleUnit, target: BattleUnit): number {
  if (source.side === target.side || !target.hasGuixuAffix("juedou")) return 0;
  return Math.min(GUIXU_DUEL_CAP_BPS, battle.round * GUIXU_DUEL_STEP_BPS);
}

/**
 * Attunement: when taking enemy physical or magic damage, the other attuned allies share it evenly.
 * The tower life link shares the same way from its start round, so both use this one split.
 */
export function guixuLinkedAllies(battle: Battle, target: BattleUnit): BattleUnit[] {
  if (!sharesDamage(battle, target)) return [];
  return battle.unitsOn(target.side)
    .filter(unit => unit.id !== target.id && unit.isActive() && unit.isTargetable() && sharesDamage(battle, unit))
    .sort((left, right) => left.id.localeCompare(right.id));
}

function sharesDamage(battle: Battle, unit: BattleUnit): boolean {
  return unit.hasGuixuAffix("tongtiao") || unit.hasTowerMechanic("life-link") && battle.round >= TOWER_LIFE_LINK_ROUND;
}

/** Adaptation: if no mutated monster is alive at round start, one random unit on the adapting side mutates. */
export function resolveGuixuRoundStart(battle: Battle, collector: EventCollector, random: RandomSource): void {
  const actionId = `r${battle.round}-guixu-start`;
  for (const side of ["ours", "enemy"] as const) {
    const candidates = battle.unitsOn(side)
      .filter(unit => unit.isActive() && unit.hasGuixuAffix("yingbian"))
      .sort((left, right) => left.id.localeCompare(right.id));
    if (candidates.length === 0 || candidates.some(unit => unit.hasStatus("guixuMutant"))) continue;
    const roll = readRoll(random, {
      round: battle.round, actionId, sourceId: candidates[0]!.id, targetId: candidates[0]!.id, checkId: "guixu.mutant-pick",
    });
    const chosen = candidates[Math.min(candidates.length - 1, Math.floor(roll * candidates.length / BASIS_POINTS))]!;
    chosen.applyStatusInstance({ statusId: "guixuMutant", sourceId: chosen.id, remainingRounds: GUIXU_MUTANT_STATUS_ROUNDS });
    collector.emit({
      type: "StatusApplied", actionId, sourceId: chosen.id, targetId: chosen.id,
      statusId: "guixuMutant", remainingRounds: GUIXU_MUTANT_STATUS_ROUNDS,
    });
  }
}

/** Lethal: our heroes with the lethal affix receive revive-ban as soon as they fall. */
export function applyGuixuFatal(target: BattleUnit, collector: EventCollector, actionId: string): void {
  if (!target.hasGuixuAffix("zhiming") || target.hasStatus("reviveBlocked")) return;
  target.applyStatusInstance({ statusId: "reviveBlocked", sourceId: target.id, remainingRounds: GUIXU_FATAL_REVIVE_BLOCK_ROUNDS });
  collector.emit({
    type: "StatusApplied", actionId, sourceId: target.id, targetId: target.id,
    statusId: "reviveBlocked", remainingRounds: GUIXU_FATAL_REVIVE_BLOCK_ROUNDS,
  });
}
