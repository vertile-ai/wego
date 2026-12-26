import { expect, test } from "vitest";
import { createBattleRandom } from "wego-engine/battle/battle-random";
import { createSeededUint32Source } from "wego-engine/battle/probability";
import { planPlayerDecisions } from "wego-engine/rules/player-ai";
import { determineBattleOutcome, resolveRound } from "wego-engine/rules/resolve-round";
import { createFiveVFiveScenario } from "wego-engine/rules/scenario";
import { breedSummons, calculateSummonBreedingPreview, type SummonBreedingParent } from "wego-engine/rules/summon-breeding";
import { summonGrowthTiers } from "wego-engine/rules/summon-growth";
import { feedSummonYuanxiao, washSummon } from "wego-engine/rules/summon-progression";
import { calculateSummonPanel, summonAttributesAtLevel, summonFreeAttributePointsAtLevel } from "wego-engine/rules/summon-rules";
import type { UnitState } from "wego-engine/rules/types";

const aptitudes = { attack: 1200, defense: 1200, health: 1400, magic: 1500, speed: 1380 };

test("a level 104 magic summon has the documented panel", () => {
  const magic = summonFreeAttributePointsAtLevel(104);
  const attributePoints = summonAttributesAtLevel(104, { strength: 0, constitution: 0, endurance: 0, agility: 0, magic });
  expect(calculateSummonPanel({ level: 104, growth: 1.245, aptitudes, attributePoints }))
    .toMatchObject({ hp: 1929, mp: 2556, attack: 647, defense: 476, spirit: 770, speed: 282 });
});

test("breeding matches its preview, and the same seed gives the same offspring", () => {
  const parent = (id: string, skillIds: string[]): SummonBreedingParent => ({
    id, speciesId: id, speciesName: id, level: 30, innateSkillIds: [`${id}-1`, `${id}-2`], skillIds, aptitudes, growth: 1.2,
  });
  const parents = [parent("a", ["s1", "s2", "s3", "s4", "s5"]), parent("b", ["s6", "s7"])] as const;
  const branch = calculateSummonBreedingPreview(parents).branches[0]!;
  // Two innate skills plus nine candidates at 40% each.
  expect(branch.maximumSkillCount).toBe(11);
  expect(branch.expectedSkillCount).toBeCloseTo(5.6);
  const bred = breedSummons(parents, createSeededUint32Source(7));
  expect(breedSummons(parents, createSeededUint32Source(7))).toEqual(bred);
  expect(bred.offspring.skillIds).toEqual(expect.arrayContaining(bred.branch.innateSkillIds));
  for (const [key, range] of Object.entries(bred.branch.aptitudeRanges!)) {
    const value = bred.offspring.aptitudes![key as keyof typeof aptitudes]!;
    expect(value).toBeGreaterThanOrEqual(range.minimum);
    expect(value).toBeLessThanOrEqual(range.maximum);
  }
});

test("washing keeps innate skills and picks a tier; feeding stops at its cap", () => {
  const source = createSeededUint32Source(11);
  const growthTiers = summonGrowthTiers(105);
  const washed = washSummon({ innateSkillIds: ["i"], skillIds: ["a", "b"], aptitudes, growthTiers }, source);
  expect(washed.skillIds).toContain("i");
  expect(growthTiers).toContain(washed.growth);
  expect(feedSummonYuanxiao({ aptitude: "attack", currentAptitude: 1549, usedCount: 0 }, source).nextAptitude).toBe(1550);
  expect(() => feedSummonYuanxiao({ aptitude: "attack", currentAptitude: 1550, usedCount: 0 }, source)).toThrow();
});

test("a five-on-five battle plays to its end, and the same seed gives the same events", () => {
  const play = (seed: string) => {
    let state = createFiveVFiveScenario("balanced", "pve").initialState;
    const events = [];
    while (!determineBattleOutcome(state) && state.round <= 60) {
      const orders = [...planPlayerDecisions(state, "ours"), ...planPlayerDecisions(state, "enemy")].map(({ order }) => order);
      const result = resolveRound(state, orders, { random: createBattleRandom(`${seed}:${state.round}`) });
      events.push(...result.events);
      state = result.nextState;
    }
    return { events, outcome: determineBattleOutcome(state), rounds: state.round };
  };
  const first = play("readme");
  expect(first.outcome).not.toBeNull();
  expect(play("readme")).toEqual(first);
  expect(play("another").events).not.toEqual(first.events);
});

test("with items off, the player AI does not drink, feed its owner or heal after a revive", () => {
  const usesItem = (mode: "pve" | "pvp", allowItems: boolean, change: (units: Record<string, UnitState>) => void) => {
    const { initialState } = createFiveVFiveScenario("balanced", mode);
    const state = structuredClone(initialState);
    change(state.units);
    return planPlayerDecisions(state, "ours", { allowItems }).some(({ order }) => order.abilityId === "useItem");
  };
  const wine = (units: Record<string, UnitState>) => {
    const support = units["ours-support"]!;
    if (support.kind === "hero") support.abilityIds = [...support.abilityIds ?? [], "rage_incite"];
  };
  const woundedOwner = (units: Record<string, UnitState>) => { units["ours-physical-a"]!.hp = 500; };
  const downed = (units: Record<string, UnitState>) => { Object.assign(units["ours-magic"]!, { hp: 0, condition: "downed" }); };
  for (const [mode, change] of [["pve", wine], ["pve", woundedOwner], ["pvp", downed]] as const) {
    expect(usesItem(mode, true, change)).toBe(true);
    expect(usesItem(mode, false, change)).toBe(false);
  }
});
