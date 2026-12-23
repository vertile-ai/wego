import { createFiveVFiveScenario, type FiveVFiveScenarioOptions } from "./scenario";
import { SummonUnit } from "./unit";
import type { BaseStats, BattleState, SummonUnitState, UnitState } from "./types";
import type { CompositionId } from "./compositions";
import type { WildEncounter, WildEncounterEnemy } from "./wild-encounters";

export interface WildEncounterScenario {
  compositionId: CompositionId;
  /** Kept as a stable value for the existing snapshot field; wild monsters do not use a hero composition. */
  enemyCompositionId: CompositionId;
  initialState: BattleState;
  maximumRounds: number;
  wildEncounter: WildEncounter;
}

/**
 * Wild battles reuse the player's validated five-hero, five-summon lineup and replace only the
 * enemy side with summons, so wild monsters never pose as hero units with a sect and formation.
 */
export function createWildEncounterScenario(
  compositionId: CompositionId,
  encounter: WildEncounter,
  options: FiveVFiveScenarioOptions = {},
): WildEncounterScenario {
  const base = createFiveVFiveScenario(compositionId, "pve", options);
  const units: Record<string, UnitState> = {};
  for (const unit of Object.values(base.initialState.units)) {
    if (unit.side !== "enemy") {
      units[unit.id] = unit;
    }
  }
  for (const enemy of encounter.enemies) {
    const unit = buildWildEnemy(enemy);
    units[unit.id] = unit;
  }

  return {
    compositionId: base.compositionId,
    enemyCompositionId: base.enemyCompositionId,
    initialState: { mode: "pve", ordinaryPvePlayerSide: "ours", round: 1, units },
    maximumRounds: 20,
    wildEncounter: structuredClone(encounter),
  };
}

function buildWildEnemy(enemy: WildEncounterEnemy): SummonUnitState {
  const power = 0.65 + enemy.battleLevel * 0.012;
  const baseStats: BaseStats = {
    maxHp: Math.round(280 * power),
    maxMp: 0,
    physicalAttack: Math.round(82 * power),
    physicalDefense: Math.round(58 * power),
    magicAttack: enemy.role === "magic" ? Math.round(84 * power) : 0,
    magicDefense: Math.round(54 * power),
    speed: Math.round(72 + enemy.battleLevel * 0.55),
  };
  const label = `${enemy.name}${enemy.isVariant ? "·变异" : enemy.isRare ? "·稀有" : ""}`;
  return new SummonUnit({
    id: enemy.id,
    label,
    side: "enemy",
    kind: "summon",
    condition: "active",
    baseStats,
    hp: baseStats.maxHp,
    mp: 0,
    rage: 0,
    statuses: [],
    traits: [],
    ghostReviveHp: Math.max(1, Math.floor(baseStats.maxHp * 0.25)),
    modelId: enemy.modelId,
  }, "pve").toState();
}
