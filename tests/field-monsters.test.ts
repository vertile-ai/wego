import { expect, test } from "vitest";
import type { MapGrid } from "wego-engine/world/grid";
import {
  checkFieldChallenge, dropAcrossBands, occupyFieldMonster, randomFieldCell, rollsTopMonster, type FieldMonsterSlot,
} from "wego-engine/rules/world/field-monsters";

/** A 10 x 10 open field with a portal at (5, 5). */
const FIELD: MapGrid = {
  id: "field", name: "field", moveSpeed: 100, columns: 10, rows: 10, spawn: [1, 1],
  portals: [{ cell: [5, 5], radii: [20, 20], targetMapId: "town", arrival: [0, 0] }], walkable: "1".repeat(100),
};

/** Returns the given values in order and counts the draws. */
function draws(...values: number[]) {
  const source = () => { const value = values[source.count++]; if (value === undefined) throw new Error("too many draws"); return value; };
  source.count = 0;
  return source;
}

test("a field cell keeps the margins and the portal clearance, two draws per try", () => {
  const margin = { left: 1, top: 1, right: 1, bottom: 1 };
  // (0, 0) is in the margin, (5, 5) is the portal, (4, 4) is one cell from it.
  const onPortal = draws(0, 0, 0.55, 0.55, 0.45, 0.45);
  expect(randomFieldCell(FIELD, { margin, portalClearance: 1 }, onPortal)).toEqual([4, 4]);
  expect(onPortal.count).toBe(6);
  const cleared = draws(0.45, 0.45, 0.15, 0.85);
  expect(randomFieldCell(FIELD, { margin, portalClearance: 3 }, cleared)).toEqual([1, 8]);
  expect(cleared.count).toBe(4);
});

test("a challenge is checked in order and the battle's end settles the monster once", () => {
  const messages = { gone: "gone", fighting: "fighting", otherMap: "other map", tooFar: "too far" };
  const monster: FieldMonsterSlot = { id: "m", mapId: "field", cell: [5, 5], status: "idle", battleId: null };
  expect(() => checkFieldChallenge(undefined, { mapId: "field", cell: [5, 5] }, 3, messages)).toThrow("gone");
  expect(() => checkFieldChallenge(monster, { mapId: "town", cell: [5, 5] }, 3, messages)).toThrow("other map");
  expect(() => checkFieldChallenge(monster, { mapId: "field", cell: [8, 8] }, 3, messages)).toThrow("too far");
  expect(checkFieldChallenge(monster, { mapId: "field", cell: [7, 7] }, 3, messages)).toBe(monster);

  let listener: (snapshot: { phase: string }) => void = () => {};
  let stopped = 0;
  const settled: string[] = [];
  occupyFieldMonster(monster, "b1", (_id, next) => { listener = next; return () => { stopped += 1; }; }, (snapshot) => settled.push(snapshot.phase));
  expect(monster).toMatchObject({ status: "fighting", battleId: "b1" });
  expect(() => checkFieldChallenge(monster, { mapId: "field", cell: [5, 5] }, 3, messages)).toThrow("fighting");
  listener({ phase: "planning" });
  listener({ phase: "finished" });
  monster.battleId = "b2";
  listener({ phase: "finished" });
  expect([settled, stopped]).toEqual([["finished"], 1]);
});

test("a drop picks maps per band and places each map's monsters before the next draw", () => {
  const order: string[] = [];
  const random = () => { order.push("draw"); return 0; };
  const picked = dropAcrossBands([["a", "b"], ["c"]], 2, { min: 3, max: 4 }, random, (mapId, count) => order.push(`${mapId}x${count}`));
  expect(picked).toEqual(["a", "b", "c"]);
  expect(order).toEqual(["draw", "draw", "ax3", "draw", "draw", "bx3", "draw", "draw", "cx3"]);
});

test("the top-star roll draws only when the win qualifies", () => {
  const base = { won: true, star: 5, maxStar: 5, topAlive: false, chance: 0.2 };
  const none = draws();
  expect(rollsTopMonster({ ...base, star: 4 }, none) || rollsTopMonster({ ...base, topAlive: true }, none)).toBe(false);
  expect(none.count).toBe(0);
  expect(rollsTopMonster(base, draws(0.1))).toBe(true);
});
