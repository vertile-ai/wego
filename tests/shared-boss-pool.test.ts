import { expect, test } from "vitest";
import { createSharedBossPool } from "wego-engine/rules/shared-boss-pool";

const RULES = { hpPerPlayer: 100, minPlayers: 2, participationScore: 5, reviveStepMs: 10 };

test("joining scales the remaining HP, damage is floored and capped, a dead boss takes no one new", () => {
  const pool = createSharedBossPool(RULES, "d1");
  expect(pool.engage("a", "A")?.score).toBe(5);
  expect(pool.engage("b", "B")).toBeDefined();
  expect([pool.totalHp(), pool.remainingHp()]).toEqual([200, 200]);
  expect(pool.commit("a", "A", 50.9)).toBe(50);
  expect(pool.engage("c", "C")).toBeDefined();
  expect([pool.totalHp(), pool.remainingHp()]).toEqual([300, 225]);
  expect(pool.engage("a", "A")).toBeUndefined();
  expect(pool.commit("b", "B", 1e9)).toBe(225);
  expect(pool.engage("d", "D")).toBeUndefined();
  expect(pool.participants()).toBe(3);
});

test("deaths lengthen the revive wait; a new day starts empty", () => {
  const pool = createSharedBossPool(RULES, "d1");
  let clockReads = 0;
  expect(pool.recordDeath("ghost", () => ++clockReads)).toBeUndefined();
  expect(clockReads).toBe(0);
  pool.engage("a", "A");
  pool.recordDeath("a", () => 1_000);
  expect(pool.recordDeath("a", () => 1_000)?.reviveAtMs).toBe(1_020);
  expect(pool.reviveInMs("a", 1_015)).toBe(5);
  pool.rollover("d2");
  expect([pool.dayKey(), pool.participants(), pool.remainingHp()]).toEqual(["d2", 0, 200]);
});

test("ranking keeps the join order for equal scores and reports this account's place and share", () => {
  const pool = createSharedBossPool(RULES, "d1");
  for (const id of ["a", "b", "c"]) pool.engage(id, id.toUpperCase());
  pool.commit("c", "C", 10);
  pool.commit("b", "B", 10);
  expect(pool.ranking("a", 2)).toEqual({
    myScore: 5, myRank: 3,
    ranks: [{ rank: 1, playerName: "B", score: 15, sharePercent: 5 }, { rank: 2, playerName: "C", score: 15, sharePercent: 5 }],
  });
  expect(pool.ranking("nobody", 1).myRank).toBeNull();
});
