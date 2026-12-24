import { expect, test } from "vitest";
import { createBattleRandom } from "wego-engine/battle/battle-random";
import { resolveQuestRules, settleQuestRound } from "wego-engine/rules/battle-outcome";
import { resolveRound } from "wego-engine/rules/resolve-round";
import { createFiveVFiveScenario } from "wego-engine/rules/scenario";
import type { BattleState } from "wego-engine/rules/types";
import { settleSharedBossRound, syncSharedBossHp, type SharedHpBossProgress } from "wego-engine/rules/world-boss-battle";

const SIDES = { playerSide: "ours", opponentSide: "enemy" } as const;

function enemies(state: BattleState) {
  return Object.values(state.units).filter((unit) => unit.side === "enemy");
}

test("a shared-HP boss follows the pool each round and commits the HP it lost", () => {
  const state = createFiveVFiveScenario("balanced", "pve").initialState;
  const bossId = enemies(state)[0]!.id;
  let poolHp = 50_000;
  const committed: number[] = [];
  const pool = {
    remainingHp: () => poolHp,
    totalHp: () => 60_000,
    commit: (lost: number) => { committed.push(lost); poolHp = Math.max(0, poolHp - lost); return lost; },
  };
  const progress: SharedHpBossProgress = { bossId, dealt: 0, totalHp: 0, remainingHp: 0, maxRounds: 1 };

  const before = syncSharedBossHp(progress, state, pool);
  expect(before).toBe(50_000);
  expect(state.units[bossId]).toMatchObject({ hp: 50_000, baseStats: { maxHp: 60_000 } });

  const result = resolveRound(state, [{ actorId: "ours-physical-a", abilityId: "basicAttack", targetIds: [bossId] }],
    { random: createBattleRandom("shared-hp-boss") });
  const lost = before - result.nextState.units[bossId]!.hp;
  expect(lost).toBeGreaterThan(0);
  const outcome = settleSharedBossRound(progress, result.nextState, before, result.outcome, SIDES, pool);
  expect(committed).toEqual([lost]);
  expect(progress).toMatchObject({ dealt: lost, remainingHp: 50_000 - lost, totalHp: 60_000 });
  expect(result.nextState.units[bossId]!.hp).toBe(50_000 - lost);
  // The boss survived the only allowed round, so the battle ends at the round limit.
  expect(outcome).toEqual({ winner: "enemy", defeatedSides: [], reason: "round-limit" });
});

test("story rules map seats to unit ids and end the battle when the target seat falls", () => {
  const state = createFiveVFiveScenario("balanced", "pve").initialState;
  const units = enemies(state);
  const rules = resolveQuestRules({ winWhenDefeatedSeat: 1, actingSeats: [0, 2], surviveRounds: 5 }, units)!;
  expect(rules).toEqual({ surviveRounds: 5, winWhenDefeatedId: units[1]!.id, actingIds: [units[0]!.id, units[2]!.id] });

  expect(settleQuestRound(rules, SIDES, state, null)).toBeNull();
  const fallen = { ...state, units: { ...state.units, [units[1]!.id]: { ...units[1]!, hp: 0, condition: "downed" as const } } };
  expect(settleQuestRound(rules, SIDES, fallen, null)).toEqual({ winner: "ours", defeatedSides: ["enemy"], reason: "complete-defeat" });
});
