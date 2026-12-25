import { expect, test } from "vitest";
import { routeStepsWith, type Cell, type MapGrid } from "wego-engine/world/grid";
import { flightStart, groundWalkStart, landingCell, settleWalk, walkProgress, type TimedWalk, type WalkClaim } from "wego-engine/world/movement";
import { settledPool, ENERGY_FULL_RECOVERY_MS } from "wego-engine/rules/world/life-skills";
import { ascend, levelUp, tribulate } from "wego-engine/rules/world/realm";
import { checkWildEncounter, rollCapture, rollWildEncounter } from "wego-engine/rules/world/wild-encounter-roll";
import { defeatPenalty, encounterVictoryReward, respawnPoint } from "wego-engine/rules/world/battle-aftermath";
import { battleExperienceReward } from "wego-engine/rules/world/experience-curve";

/** A 5 x 3 yard with one blocked cell at (2, 0). */
const YARD: MapGrid = { id: "yard", name: "yard", moveSpeed: 100, columns: 5, rows: 3, spawn: [0, 1], portals: [], walkable: "110111111111111" };

/** A random source that returns the given values in order and counts the draws. */
function draws(...values: number[]) {
  const source = () => { const value = values[source.count++]; if (value === undefined) throw new Error("too many draws"); return value; };
  source.count = 0;
  return source;
}

test("a timed walk settles on the step being crossed and keeps the rest of the route", () => {
  const walk = { from: [0, 1] as const, route: [[3, 1], [3, 2]] as const, startedAtMs: 1_000 };
  const steps = routeStepsWith(walk.from, walk.route, () => 300);
  expect(settleWalk(walk, steps, 500)).toEqual({ cell: [0, 1], atMs: 1_000 });
  expect(settleWalk(walk, steps, 1_150)).toEqual({ cell: [2, 1], atMs: 1_200 });
  expect(walkProgress(walk, steps, 1_150)).toEqual({ cell: [1, 1], route: [[3, 1], [3, 2]] });
  expect(walkProgress(walk, steps, 1_350)).toEqual({ cell: [3, 1], route: [[3, 2]] });
  expect(settleWalk(walk, steps, 9_000)).toEqual({ cell: [3, 2], atMs: 9_000 });
});

/** A 12 x 3 field, open but for (5, 0); every straight cell-to-cell segment takes 100 ms per cell along the longer axis. */
const FIELD: MapGrid = { id: "field", name: "field", moveSpeed: 100, columns: 12, rows: 3, spawn: [0, 1], portals: [], walkable: "111110111111".concat("1".repeat(24)) };
const perCell = (from: Cell, to: Cell) => 100 * Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
const straight = () => true;

/** A claim about the walk from (0, 1) to (10, 1) that started at 0 ms, checked at `nowMs` with 300 ms tolerance. */
function claimOn(claimedFrom: Cell | undefined, nowMs: number, leadMs = 0, walk: TimedWalk = { from: [0, 1], route: [[10, 1]], startedAtMs: 0 }): WalkClaim {
  return { walk, steps: routeStepsWith(walk.from, walk.route, perCell), leadMs, claimedFrom, nowMs, toleranceMs: 300, segmentDurationMs: perCell };
}

test("a claim on the walk is taken within the tolerance ahead or behind, and refused beyond it", () => {
  // At 450 ms the server crosses into (5, 1); the step before (6, 1) is legally reached at 500 ms.
  expect(groundWalkStart(FIELD, [[10, 1]], claimOn([6, 1], 450), straight)).toEqual({ start: { cell: [6, 1], atMs: 450 }, leadMs: 150 });
  expect(groundWalkStart(FIELD, [[10, 1]], claimOn([7, 1], 450), straight)).toEqual({ start: { cell: [7, 1], atMs: 450 }, leadMs: 250 });
  // (9, 1) needs (8, 1) by 800 ms, past 450 + 300: the walk continues from the step being crossed, keeping no lead.
  expect(groundWalkStart(FIELD, [[10, 1]], claimOn([9, 1], 450), straight)).toEqual({ start: { cell: [5, 1], atMs: 500 }, leadMs: 0 });
  // Behind: the walker left (2, 1) at 300 ms, 150 ms ago; it left (0, 1) at 100 ms, 350 ms ago.
  expect(groundWalkStart(FIELD, [[10, 1]], claimOn([2, 1], 450), straight).start).toEqual({ cell: [2, 1], atMs: 450 });
  expect(groundWalkStart(FIELD, [[1, 2]], claimOn([0, 1], 450), straight).start).toEqual({ cell: [5, 1], atMs: 500 });
  // The final cell has no limit behind: the walker stands there.
  expect(groundWalkStart(FIELD, [[10, 2]], claimOn([10, 1], 9_000), straight)).toEqual({ start: { cell: [10, 1], atMs: 9_000 }, leadMs: 0 });
  expect(() => groundWalkStart(FIELD, [[5, 0]], claimOn(undefined, 99), straight)).toThrow("目标格不可行走");
  expect(landingCell(FIELD, [5, 0])).toEqual([4, 0]);
});

test("a teleport claim is refused on the ground and in the air", () => {
  expect(groundWalkStart(FIELD, [[11, 2]], claimOn([10, 1], 1), straight).start).toEqual({ cell: [1, 1], atMs: 100 });
  expect(flightStart(FIELD, [[11, 2]], claimOn([11, 0], 1)).start).toEqual({ cell: [1, 1], atMs: 100 });
  // Beside the walk, priced from the step being crossed: (1, 1) at 100 ms, then one cell.
  expect(flightStart(FIELD, [[11, 2]], claimOn([0, 0], 1))).toEqual({ start: { cell: [0, 0], atMs: 1 }, leadMs: 199 });
});

test("a claim beside the walk is taken when walking straight to it fits the tolerance", () => {
  // Standing on (3, 1) since 0 ms, as after a take-off mid-walk; (5, 2) is two straight cells away.
  const standing: TimedWalk = { from: [3, 1], route: [], startedAtMs: 0 };
  expect(groundWalkStart(FIELD, [[8, 2]], claimOn([5, 2], 5_000, 0, standing), straight)).toEqual({ start: { cell: [5, 2], atMs: 5_000 }, leadMs: 200 });
  expect(groundWalkStart(FIELD, [[8, 2]], claimOn([7, 2], 5_000, 0, standing), straight).start).toEqual({ cell: [3, 1], atMs: 5_000 });
  // Leftover lead counts, and the ground segment must be clear.
  expect(groundWalkStart(FIELD, [[8, 2]], claimOn([5, 2], 5_000, 5_200, standing), straight).start).toEqual({ cell: [3, 1], atMs: 5_000 });
  expect(groundWalkStart(FIELD, [[8, 2]], claimOn([5, 2], 5_000, 0, standing), (_map, _from, to) => to[0] !== 5).start).toEqual({ cell: [3, 1], atMs: 5_000 });
});

test("chained small forward claims never outrun legal speed by more than the tolerance and a step", () => {
  let walk: TimedWalk = { from: [0, 1], route: [[11, 1]], startedAtMs: 0 };
  let leadMs = 0;
  for (let nowMs = 0; nowMs <= 600; nowMs += 50) {
    const steps = routeStepsWith(walk.from, walk.route, perCell);
    // Claim the furthest step the server takes.
    const claims = [walk.from, ...steps.map(step => step.cell)].reverse();
    const result = claims.map(cell => groundWalkStart(FIELD, [[11, 1]], claimOn(cell, nowMs, leadMs, walk), straight)).find(r => r.start.atMs === nowMs)!;
    walk = { from: result.start.cell, route: [[11, 1]], startedAtMs: nowMs };
    leadMs = result.leadMs;
  }
  // Legal speed reaches (6, 1) by 600 ms; tolerance and one step add four cells.
  expect(walk.from[0]).toBeLessThanOrEqual(10);
  expect(leadMs).toBeLessThanOrEqual(400);
});

test("an energy pool recovers its cap over the full recovery time and keeps the fraction", () => {
  expect(settledPool(0, 0, 100, ENERGY_FULL_RECOVERY_MS / 4)).toEqual([25, ENERGY_FULL_RECOVERY_MS / 4]);
  expect(settledPool(90, 0, 100, ENERGY_FULL_RECOVERY_MS)).toEqual([100, ENERGY_FULL_RECOVERY_MS]);
  expect(settledPool(0, 0, 100, 1_000)).toEqual([0, 0]);
});

test("level, ascension and tribulation are refused outside their realm and level", () => {
  expect(() => levelUp({ level: 0, experience: 0, realm: "mortal" })).toThrow("经验不足");
  expect(ascend({ level: 135, realm: "mortal" })).toEqual({ level: 120, realm: "ascended" });
  expect(() => ascend({ level: 135, realm: "ascended" })).toThrow("不能再飞升");
  expect(() => tribulate({ level: 150, realm: "mortal" })).toThrow("需要先飞升才能渡劫。");
  let checked = false;
  expect(tribulate({ level: 150, realm: "ascended" }, () => { checked = true; })).toEqual({ level: 150, realm: "tribulated" });
  expect(checked).toBe(true);
});

test("the wild encounter checks draw only on a chance map past protection and cooldown", () => {
  const gate = { nowMs: 100_000, enteredMapAtMs: 0, entryProtectionMs: 5_000, spatial: true, chance: 1, chanceBonusBps: 0, lastEncounterEndedAtMs: null, cooldownMs: 25_000, repelled: false };
  const spatial = draws();
  expect(checkWildEncounter(gate, spatial)).toBeUndefined();
  expect(spatial.count).toBe(0);
  const chance = draws(0.5);
  expect(checkWildEncounter({ ...gate, spatial: false, chance: 0.4 }, chance)).toEqual({ status: "none" });
  expect(chance.count).toBe(1);
  expect(checkWildEncounter({ ...gate, lastEncounterEndedAtMs: 90_000 }, draws())).toEqual({ status: "cooldown", remainingSeconds: 15 });
  expect(checkWildEncounter({ ...gate, nowMs: 4_000 }, draws())).toEqual({ status: "none" });
});

test("a wild encounter rolls level, form, enemy count and each escort in a fixed order", () => {
  const definition = { mapId: "bay", minLevel: 0, maxLevel: 10, speciesIds: ["sea-turtle", "giant-frog", "jianhun"] };
  const rules = { capturableSpeciesIds: new Set<string>(), mapCapturable: false, wildFormSpeciesIds: new Set(["jianhun"]), babyChance: 0.1, escortExcludedIds: new Set<string>() };
  const rolled: string[] = [];
  const summon = (speciesId: string, isVariant: boolean, form: string, level: number) => { rolled.push(`${speciesId}/${form}/${level}`); return speciesId; };
  // Level (2), enemy count (1), one escort: species (1) and level (2).
  const random = draws(0.5, 0.5, 0.5, 0.99, 0.5, 0.5);
  const roll = rollWildEncounter({ definition, speciesId: "sea-turtle", hiddenForm: "baby", isVariant: false, partySize: 1 }, rules, random, summon);
  expect(random.count).toBe(6);
  expect(roll).toMatchObject({ captureForm: "baby", startingLevel: 0, enemyCount: 2, target: "sea-turtle", escorts: ["jianhun"] });
  expect(rolled).toEqual(["sea-turtle/baby/0", "jianhun/wild/10"]);
  // A wild-form species off a chance map draws its baby chance after the level.
  const wild = rollWildEncounter({ definition, speciesId: "jianhun", isVariant: false, partySize: 1 }, { ...rules, mapCapturable: true }, draws(0.5, 0.5, 0.5, 0), summon);
  expect(wild).toMatchObject({ captureForm: "wild", startingLevel: 10, enemyCount: 1, escorts: [] });
  expect(() => rollWildEncounter({ definition, speciesId: "sea-turtle", isVariant: false, partySize: 1 }, rules, draws(0.5, 0.5), summon))
    .toThrow("野外暗雷只由隐藏怪物或捕捉目标触发。");
});

test("a capture is tried once per round, more likely at low HP", () => {
  const rules = { baseChance: 0.3, lowHpBonus: 0.6 };
  const attempt = { battleId: "b", round: 2 };
  expect(rollCapture({ hp: 50, maxHp: 100 }, attempt, null, rules, () => 0.59)).toEqual({ success: true, chance: 0.6, hpPercent: 50 });
  expect(() => rollCapture({ hp: 50, maxHp: 100 }, attempt, { battleId: "b", round: 2 }, rules, () => 0)).toThrow("本回合已经尝试过捕捉");
});

test("a defeat costs shares of silver and experience above the penalty-free level", () => {
  const rules = { penaltyFreeMaxLevel: 30, silverShare: 0.1, experienceShare: 0.1 };
  expect(defeatPenalty({ level: 30, silver: 999, experience: 999 }, rules)).toBeNull();
  expect(defeatPenalty({ level: 31, silver: 999, experience: 55 }, rules)).toEqual({ silverLost: 99, experienceLost: 5 });
  const tiers = [{ fromLevel: 0, point: "town" }, { fromLevel: 31, point: "underworld" }];
  expect([respawnPoint(30, tiers), respawnPoint(31, tiers)]).toEqual(["town", "underworld"]);
});

test("an encounter reward multiplies experience and fixed silver, and pays silver as a share of experience", () => {
  const base = battleExperienceReward(50);
  const { reward, silver, experienceSilver } = encounterVictoryReward({ silver: 7, silverExperienceShareBps: 2_500 }, 50, 3);
  expect(reward).toEqual({ playerExperience: base.playerExperience * 3, summonExperience: base.summonExperience * 3 });
  expect(silver).toBe(21);
  expect(experienceSilver).toBe(Math.floor(base.playerExperience * 3 / 4));
  expect(encounterVictoryReward(undefined, 50, 1)).toEqual({ reward: base });
});
