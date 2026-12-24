import { arrangeMonsterFormation } from "./monster-formation";
import type { BattleOutcome, BattleState, SideId, UnitState } from "./types";

/**
 * Sides and stages: moving a lineup to the other side for pvp, replacing one side's units, and continuing a multi-stage battle
 * with the next stage's opponents.
 */

/** Replaces every unit of `side` with the given units and keeps the other side as it is. */
export function replaceOpponentUnits(state: BattleState, side: SideId, units: UnitState[]): void {
  for (const unit of Object.values(state.units)) {
    if (unit.side === side) {
      delete state.units[unit.id];
    }
  }
  for (const unit of units) {
    state.units[unit.id] = unit;
  }
}

/** Seats the monster side in a random formation with its effects; returns this battle's monster formation. */
export function arrangeOpponentFormation(state: BattleState, side: SideId, seed: string): string {
  const arranged = arrangeMonsterFormation(Object.values(state.units).filter(unit => unit.side === side), seed);
  replaceOpponentUnits(state, side, arranged.units);
  return arranged.formationId;
}

/**
 * The next stage of a multi-stage battle: the units of `side` are replaced by the next stage's units seated in a seeded monster
 * formation, and the battle continues. Battle type, morale and every per-battle tally belong to the same battle and stay.
 */
export function swapStageOpponents(
  battle: { state: BattleState; formations: Record<SideId, string>; outcome: BattleOutcome | null },
  side: SideId,
  stageUnits: UnitState[],
  formationSeed: string,
): void {
  const arranged = arrangeMonsterFormation(stageUnits, formationSeed);
  const units: Record<string, UnitState> = {};
  for (const unit of Object.values(battle.state.units)) {
    if (unit.side !== side) units[unit.id] = unit;
  }
  for (const unit of arranged.units) units[unit.id] = unit;
  battle.formations[side] = arranged.formationId;
  battle.state = { ...battle.state, units };
  battle.outcome = null;
}

/** Moves a unit built for one side to `side`, renaming its id and every id it refers to. */
export function remapPvpUnit(unit: UnitState, side: SideId): UnitState {
  const mapped = structuredClone(unit) as UnitState;
  mapped.id = remapPvpUnitId(unit.id, side);
  mapped.side = side;
  if (mapped.cloneSourceId !== undefined) mapped.cloneSourceId = remapPvpUnitId(mapped.cloneSourceId, side);
  if (mapped.summonOwnerId !== undefined) mapped.summonOwnerId = remapPvpUnitId(mapped.summonOwnerId, side);
  if (mapped.combatItemOwnerId !== undefined) mapped.combatItemOwnerId = remapPvpUnitId(mapped.combatItemOwnerId, side);
  mapped.statuses = mapped.statuses.map((status) => ({
    ...status,
    sourceId: remapPvpUnitId(status.sourceId, side),
  }));
  if (mapped.kind === "hero" && mapped.recalledAbilities) {
    mapped.recalledAbilities = Object.fromEntries(
      Object.entries(mapped.recalledAbilities).map(([id, ability]) => [remapPvpUnitId(id, side), ability]),
    );
  }
  if (mapped.kind === "hero" && mapped.friendships) {
    mapped.friendships = Object.fromEntries(
      Object.entries(mapped.friendships).map(([id, value]) => [remapPvpUnitId(id, side), value]),
    );
  }
  return mapped;
}

export function remapPvpUnitId(id: string, side: SideId): string {
  return id.replace(/^(?:ours|enemy)-/, `${side}-`);
}
