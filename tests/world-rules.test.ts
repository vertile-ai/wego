import { expect, test } from "vitest";
import { routeStepsWith, type MapGrid } from "wego-engine/world/grid";
import { groundWalkStart, landingCell, settleWalk, walkProgress } from "wego-engine/world/movement";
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

test("a ground walk takes the claimed start only when the ground connects it", () => {
  const settled = { cell: [0, 1] as const, atMs: 10 };
  const straight = () => true;
  expect(groundWalkStart(YARD, [[4, 1]], settled, [1, 1], 99, straight)).toEqual({ cell: [1, 1], atMs: 99 });
  expect(groundWalkStart(YARD, [[4, 1]], settled, [2, 0], 99, straight)).toBe(settled);
  expect(() => groundWalkStart(YARD, [[2, 0]], settled, undefined, 99, straight)).toThrow("目标格不可行走");
  expect(landingCell(YARD, [2, 0])).toEqual([1, 0]);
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
