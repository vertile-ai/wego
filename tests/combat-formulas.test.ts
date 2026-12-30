import { describe, expect, test } from "vitest";
import { createEventCollector } from "wego-engine/rules/round/shared";
import { applyDamage } from "wego-engine/rules/round/damage";
import { Battle } from "wego-engine/rules/battle";
import { HERO_BASE_PHYSICAL_CRITICAL_CHANCE_BPS } from "wego-engine/rules/build";
import { applyFormationStats, formationRestraintBps, getFormation } from "wego-engine/rules/formations";
import { PVE_PRESETS, pveRoleStats } from "wego-engine/rules/pve-tier-curves";
import { resolveRound } from "wego-engine/rules/resolve-round";
import { createFiveVFiveScenario } from "wego-engine/rules/scenario";
import {
  applyResultVariance, calculateDamage, calculateDodgeChanceBps, calculateHealing, calculatePhysicalDodgeChanceBps,
  calculateSealChance, DEFAULT_COMBAT_RULES as rules, fixedDamageSkillTerm,
} from "wego-engine/rules/rules";

/** Expected values are worked out by hand from the documented formulas, never copied from a run. */

const attacker = "enemy-physical", defender = "ours-physical-a", sealer = "ours-seal";
const bindingLight = "sect_qixing_fangcun_talisman_guard_binding_light";

function scenario(patch: (units: any) => void = () => {}) {
  const state = structuredClone(createFiveVFiveScenario("balanced", "pvp").initialState) as any;
  // Hit over dodge of 2 keeps the dodge chance (5.22%) clear of its floor, so added percentage points show in full.
  state.units[attacker].baseStats.physicalHit = 2_000;
  state.units[defender].baseStats.physicalDodge = 1_000;
  patch(state.units);
  return state;
}

/** One normal attack: 1500 attack against 740 defense is 760 before modifiers. Variance is held at 100%. */
function hit(patch: (units: any) => void = () => {}, rolls: Record<string, number> = {}) {
  const battle = Battle.fromState(scenario(patch));
  const log = createEventCollector(battle);
  const random = ((check: any) => ({ "damage-variance": 5_000, ...rolls })[check.checkId as string] ?? 9_999) as any;
  applyDamage(battle, log, { actionId: "a", sourceId: attacker, targetId: defender, damageKind: "physical", basePower: 0,
    abilityId: "basicAttack" } as any, random, rules);
  const events = log.events as any[];
  return {
    amount: events.find(event => event.type === "DamageApplied")?.amount as number | undefined,
    evaded: events.some(event => event.type === "DamageEvaded"),
    dodgeChance: events.find(event => event.checkId === "physical-evasion").probabilityBps as number,
  };
}

describe("damage", () => {
  test("a hit is attack plus skill term minus defense, with a 10% floor for physical damage only", () => {
    const amount = (kind: "physical" | "magic", defense: number) =>
      calculateDamage({ kind, attack: 1_000, defense, basePower: 0 }).amount;
    expect([amount("physical", 400), amount("physical", 5_000)]).toEqual([600, 100]);
    expect([amount("magic", 400), amount("magic", 5_000)]).toEqual([600, 1]);
  });

  test("each extra target takes 10% off, down to half", () => {
    expect([1, 2, 3, 4, 5, 8].map(targetCount =>
      calculateDamage({ kind: "physical", attack: 1_000, defense: 400, basePower: 0, targetCount }).amount))
      .toEqual([600, 480, 420, 360, 300, 300]);
  });

  test("skill terms grow with skill level", () => {
    // 100^2 / 100 + 2.3 x 100 + 50 = 380
    expect(calculateDamage({ kind: "magic", attack: 1_000, defense: 300, basePower: 0, skillLevel: 100,
      abilityId: "sect_mowang_shan_eruption_ember_lance" }).amount).toBe(1_080);
    // Full value 10 x 129 at skill level 129, one seventh of it at 0.
    expect([129, 0].map(skill => fixedDamageSkillTerm({ perSkillLevel: 10 }, 119, rules, skill))).toEqual([1_290, 184]);
  });

  test("the result varies evenly from 90% to 110%", () => {
    expect([0, 5_000, 9_999].map(roll => applyResultVariance(1_000, roll, 9_000, 11_000).amount)).toEqual([900, 1_000, 1_100]);
    expect([0, 5_000, 9_999].map(roll => hit(undefined, { "damage-variance": roll }).amount)).toEqual([684, 760, 836]);
  });

  test("each cultivation level of difference is 2% and 5 points, against the matching defense", () => {
    const cultivated = (attack: number, defense: number, magicDefense = 0) => hit(units => {
      units[attacker].cultivation = { attack, defense: 0, magicDefense: 0 };
      units[defender].cultivation = { attack: 0, defense, magicDefense };
    }).amount;
    expect(cultivated(10, 0)).toBe(962); // 760 x 1.2 + 50
    expect(cultivated(0, 10)).toBe(558); // 760 x 0.8 - 50
    expect(cultivated(10, 10)).toBe(760);
    expect(cultivated(0, 0, 10)).toBe(760);
  });

  test("a critical hit doubles the whole hit, flat cultivation points included", () => {
    const criticalHit = (roll: number, attack = 0) => hit(units => {
      units[attacker].baseStats.physicalCriticalChanceBps = HERO_BASE_PHYSICAL_CRITICAL_CHANCE_BPS;
      units[attacker].cultivation = { attack, defense: 0, magicDefense: 0 };
    }, { "physical-critical": roll }).amount;
    expect(criticalHit(HERO_BASE_PHYSICAL_CRITICAL_CHANCE_BPS)).toBe(760);
    expect(criticalHit(HERO_BASE_PHYSICAL_CRITICAL_CHANCE_BPS - 1)).toBe(1_520);
    expect(criticalHit(0, 10)).toBe(1_924); // (760 x 1.2 + 50) x 2
  });

  test("a countering formation deals more and a countered one deals less", () => {
    expect([formationRestraintBps("heaven", "earth"), formationRestraintBps("earth", "heaven"),
      formationRestraintBps("heaven", "heaven"), formationRestraintBps(undefined, "wind")]).toEqual([1_000, -1_000, 0, 500]);
    const between = (source: string, target: string) => hit(units => {
      units[attacker].teamModifiers = { formationId: source };
      units[defender].teamModifiers = { formationId: target };
    }).amount;
    expect([between("heaven", "earth"), between("earth", "heaven"), between("heaven", "heaven")]).toEqual([836, 684, 760]);
  });
});

test("healing adds the caster's and the target's bonuses", () => {
  const heal = (healingPowerBps: number, healingReceivedBps: number) =>
    calculateHealing({ basePower: 1_000, healingPowerBps, healingReceivedBps });
  expect([heal(0, 0), heal(1_000, -500), heal(0, -12_000)]).toEqual([1_000, 1_050, 0]);
});

describe("dodge", () => {
  test("physical dodge follows one curve of hit over dodge, then adds percentage points", () => {
    const chance = (dodge: number, hitBonus = 0, dodgeBonus = 0) => calculatePhysicalDodgeChanceBps(1_000, dodge, hitBonus, dodgeBonus);
    // Hit over dodge of 2, 1.6 and 1.25: 1 / (1 + e^2.898), 1 / (1 + e^1.218) and 1 / (1 + e^-0.252).
    expect([chance(500), chance(625), chance(800)]).toEqual([523, 2_283, 5_627]);
    expect([chance(500, 0, 2_000), chance(500, 200), chance(500, 9_000), chance(500, 0, 20_000)]).toEqual([2_523, 323, 50, 9_500]);
  });

  test("a sectless level 10 hero with every point in strength lands four in five normal attacks on a same-level monster", () => {
    // Hit: 80 strength x 2 + 30 + an average weapon's 80 = 270. Dodge: band 3 at tier 1 is 2775 at level 119, times 270 / 4594.
    const { physicalDodge } = pveRoleStats({ ...PVE_PRESETS.spell, physicalDodge: 3 }, 1, 10, "spell");
    expect(physicalDodge).toBe(163);
    expect(calculatePhysicalDodgeChanceBps(270, physicalDodge!, 0, 0)).toBe(1_892);
  });

  test("spell dodge odds double for every 20% of dodge over hit", () => {
    expect([[0, 0], [0, 2_000], [2_000, 0], [2_000, 2_000], [0, 90_000]].map(([hitBonus, dodge]) => calculateDodgeChanceBps(hitBonus!, dodge!)))
      .toEqual([500, 952, 256, 500, 3_000]);
  });

  test("a roll under the chance evades, and a dodge formation raises that chance", () => {
    const { dodgeChance } = hit();
    expect(hit(undefined, { "physical-evasion": dodgeChance - 1 })).toMatchObject({ evaded: true, amount: undefined });
    expect(hit(undefined, { "physical-evasion": dodgeChance })).toMatchObject({ evaded: false, amount: 760 });
    const snake = getFormation("snake").positions[0]!.effect;
    const formed = hit(units => { units[defender].baseStats = applyFormationStats(units[defender].baseStats, snake); });
    expect(formed.dodgeChance - dodgeChance).toBe(1_000);
  });

  test("skill dodge is spell dodge: it never helps against physical attacks, counterattacks included", () => {
    const evasion = (request: object, patch: (unit: any) => void = () => {}) => {
      const battle = Battle.fromState(scenario(units => patch(units[defender])));
      const log = createEventCollector(battle);
      applyDamage(battle, log, { actionId: "a", sourceId: attacker, targetId: defender, basePower: 0, ...request } as any,
        (() => 9_999) as any, rules);
      return (log.events as any[]).find(event => String(event.checkId).endsWith("-evasion")).probabilityBps as number;
    };
    const skillDodge = (unit: any) => { unit.teamModifiers = { skillDodgeRateBps: 1_000 }; };
    for (const request of [{ damageKind: "physical", abilityId: "basicAttack" }, { damageKind: "physical", abilityId: "rage_mountain_rend" },
      { damageKind: "physical", trigger: "counterattack" }]) expect(evasion(request, skillDodge)).toBe(evasion(request));
    // Odds 1:19 x 2^(1000 / 2000) = 0.07443, or 6.93%.
    expect([evasion({ damageKind: "magic" }), evasion({ damageKind: "magic" }, skillDodge)]).toEqual([500, 693]);
    const evasive = (unit: any) => { unit.equipmentPassiveIds = ["evasion"]; };
    expect(evasion({ damageKind: "physical" }, evasive) - evasion({ damageKind: "physical" })).toBe(300);
    // 1:19 x 2^(300 / 2000) = 0.05840, or 5.52%.
    expect(evasion({ damageKind: "magic" }, evasive)).toBe(552);
  });
});

describe("seal", () => {
  test("the base chance scales with the level gap, then hit and resistance are added", () => {
    const chance = (gap: number, sealHitBps = 0, sealResistanceBps = 0) =>
      calculateSealChance({ baseChanceBps: 5_000, skillLevel: 100 + gap, targetLevel: 100, sealHitBps, sealResistanceBps });
    expect([10, 0, -10, -20].map(gap => chance(gap))).toEqual([6_000, 5_000, 3_250, 0]);
    expect([chance(0, 800), chance(0, 800, 300), chance(0, 9_000), chance(0, 0, 9_000)]).toEqual([5_800, 5_500, 9_000, 0]);
  });

  test("in battle, resistance and magic cultivation lower the chance and the roll decides", () => {
    const cast = (patch: (unit: any) => void = () => {}, roll = 5_000) => {
      const state = scenario(units => patch(units[attacker]));
      const { events } = resolveRound(state, [{ actorId: sealer, abilityId: bindingLight, targetIds: [attacker] }] as any,
        { random: ((check: any) => check.checkId === "seal-hit" ? roll : 9_999) as any });
      const check = (events as any[]).find(event => event.type === "ChanceRolled" && event.checkId === "seal-hit");
      return { chance: check.probabilityBps as number,
        sealed: (events as any[]).some(event => event.type === "StatusApplied" && event.targetId === attacker) };
    };
    const { chance } = cast();
    expect(cast(unit => { unit.baseStats.sealResistanceBps = 1_500; }).chance).toBe(chance - 1_500);
    expect(cast(unit => { unit.cultivation = { attack: 0, defense: 0, magicDefense: 5 }; }).chance).toBe(chance - 1_000);
    expect([cast(undefined, chance - 1).sealed, cast(undefined, chance).sealed]).toEqual([true, false]);
  });
});

test("faster units act first, whatever order the commands arrive in", () => {
  const state = scenario();
  const actors = ["ours-physical-b", "enemy-support", sealer, "enemy-physical", "enemy-seal", "ours-support"];
  const orders = actors.map(actorId => ({ actorId, abilityId: "basicAttack",
    targetIds: [actorId.startsWith("ours") ? "enemy-magic-a" : defender] }));
  const { events } = resolveRound(state, orders as any, { random: (() => 5_000) as any });
  const started = (events as any[]).filter(event => event.type === "ActionStarted").map(event => event.actorId);
  // Speeds 120, 118, 115, 112, 100, 92.
  expect(started).toEqual([sealer, "enemy-seal", "ours-support", "enemy-support", "ours-physical-b", "enemy-physical"]);
});
