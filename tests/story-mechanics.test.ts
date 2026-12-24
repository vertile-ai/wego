import { expect, test } from "vitest";
import { createBattleRandom } from "wego-engine/battle/battle-random";
import { buildEncounterEnemyUnits } from "wego-engine/rules/encounters";
import { MONSTER_SQUAD_TEMPLATES, type MonsterSquadTemplateId } from "wego-engine/rules/monster-templates";
import { resolveRound } from "wego-engine/rules/resolve-round";
import { createFiveVFiveScenario } from "wego-engine/rules/scenario";
import type { BattleState, RoundOrders, TowerMechanicId, UnitId } from "wego-engine/rules/types";

const ENEMY_HEROES = ["enemy-seal", "enemy-support", "enemy-magic-a", "enemy-magic-b", "enemy-physical"];

function scenario(mechanics: Record<UnitId, TowerMechanicId[]>): BattleState {
  const state = createFiveVFiveScenario("balanced", "pve").initialState;
  for (const [id, list] of Object.entries(mechanics)) state.units[id] = { ...state.units[id]!, towerMechanics: list };
  return state;
}

function knockOut(state: BattleState, ...ids: UnitId[]): BattleState {
  const units = { ...state.units };
  for (const id of ids) units[id] = { ...units[id]!, hp: 0, condition: "exited", revivable: false };
  return { ...state, units };
}

function play(state: BattleState, orders: RoundOrders = []) {
  return resolveRound(state, orders, { random: createBattleRandom(`story-mechanics:${state.round}`) });
}

test("guardians bless the other monsters each round, and the blessing stops once every guardian is down", () => {
  const state = scenario({ "enemy-seal": ["guardian-blessing"], "enemy-support": ["guardian-blessing"] });
  const first = play(state);
  const blessed = first.events.filter((event) => event.type === "StatusApplied" && event.statusId === "divineBlessing");
  expect(blessed.map((event) => event.type === "StatusApplied" && event.targetId).sort())
    .toEqual(Object.values(state.units).filter((unit) => unit.side === "enemy" && !["enemy-seal", "enemy-support"].includes(unit.id))
      .map((unit) => unit.id).sort());
  // The blessing lasts this round only, so nothing is left once the guardians fall.
  expect(Object.values(first.nextState.units).some((unit) => unit.statuses.some((status) => status.statusId === "divineBlessing"))).toBe(false);
  const second = play(first.nextState);
  expect(second.events.some((event) => event.type === "StatusApplied" && event.statusId === "divineBlessing")).toBe(true);
  const after = play(knockOut(second.nextState, "enemy-seal", "enemy-support"));
  expect(after.events.some((event) => event.type === "StatusApplied" && event.statusId === "divineBlessing")).toBe(false);
});

test("the altar brings back at most two fallen allies a round, never grows the side, and stops when it falls", () => {
  let state = knockOut(scenario({ "enemy-seal": ["altar-summon"] }), "enemy-support", "enemy-magic-a", "enemy-magic-b");
  const opening = Object.values(state.units).filter((unit) => unit.side === "enemy").length;
  for (let round = 0; round < 6; round += 1) {
    const result = play(state);
    const summoned = result.events.filter((event) => event.type === "SummonCreated").map((event) => event.type === "SummonCreated" && event.targetId);
    expect(summoned.length).toBe(2);
    const enemies = Object.values(result.nextState.units).filter((unit) => unit.side === "enemy");
    expect(enemies.filter((unit) => unit.condition === "active").length).toBeLessThanOrEqual(opening);
    // Fallen clones are cleared the next round, so the side never holds more than one extra round of clones.
    expect(enemies.length).toBeLessThanOrEqual(opening + 2);
    for (const id of summoned) expect(result.nextState.units[id as string]).toMatchObject({ condition: "active", hp: result.nextState.units[id as string]!.baseStats.maxHp });
    state = knockOut(result.nextState, ...summoned as string[]);
  }
  const fallen = play(knockOut(state, "enemy-seal"));
  expect(fallen.events.some((event) => event.type === "SummonCreated")).toBe(false);
});

test("life-linked monsters share damage from round five on", () => {
  const state = scenario(Object.fromEntries(ENEMY_HEROES.map((id) => [id, ["life-link"]])));
  const strike: RoundOrders = [{ actorId: "ours-physical-a", abilityId: "basicAttack", targetIds: ["enemy-physical"] }];
  const hit = (round: number) => play({ ...state, round }, strike).events
    .filter((event) => event.type === "DamageApplied" && event.sourceId === "ours-physical-a")
    .map((event) => event.type === "DamageApplied" && event.targetId);
  expect(hit(4)).toEqual(["enemy-physical"]);
  expect(hit(5).sort()).toEqual([...ENEMY_HEROES].sort());
});

test("a squad template fields exactly its own seats, with no generic beasts added", () => {
  for (const [squadTemplateId, seats] of Object.entries(MONSTER_SQUAD_TEMPLATES) as Array<[MonsterSquadTemplateId, readonly unknown[]]>) {
    const units = buildEncounterEnemyUnits({ level: 119, tier: 64, label: "Boss", squadTemplateId, templateSeed: "seats" });
    expect(units.length, squadTemplateId).toBe(seats.length);
  }
});
