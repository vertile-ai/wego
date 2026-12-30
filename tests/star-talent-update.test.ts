import { statusIsDispellable } from "../rules/status-classes";
import { describe, expect, test } from "vitest";
import { getAbility } from "wego-engine/rules/abilities";
import { Battle } from "wego-engine/rules/battle";
import { formations } from "wego-engine/rules/formations";
import { medicineCleanseStatusIds } from "wego-engine/rules/medicine-cleanse";
import { resolveRound } from "wego-engine/rules/resolve-round";
import { createEventCollector } from "wego-engine/rules/round/shared";
import { cleanseNonSealDebuffs } from "wego-engine/rules/round/star-burst";
import { applyUnderworldCompanionStarTalents } from "wego-engine/rules/round/star-talent-support";
import { applyStatus } from "wego-engine/rules/round/status";
import { summonUnderworldCompanions } from "wego-engine/rules/round/summoned-units";
import { DEFAULT_COMBAT_RULES as rules } from "wego-engine/rules/rules";
import { createFiveVFiveScenario } from "wego-engine/rules/scenario";
import { getStarBurst } from "wego-engine/rules/star-burst";
import { guiguComboChance, guiguDamageBonusBps, guiguDamageFlat } from "wego-engine/rules/star-talent-guigu";
import { applyLingyueInfusion, evaluateStarTalentLingyue } from "wego-engine/rules/star-talent-lingyue";
import { evaluateStarTalentMagic } from "wego-engine/rules/star-talent-magic";
import { evaluateStarTalentPhysical } from "wego-engine/rules/star-talent-physical";
import { evaluateStarTalentSeal } from "wego-engine/rules/star-talent-seal";
import { evaluateStarTalentSupport } from "wego-engine/rules/star-talent-support";
import { starTalentDefinitionsByNativeTalentId } from "wego-engine/rules/star-talents";

// The star talent text update: each changed node through the evaluator or resolver that consumes it.
// Expected numbers come from the new star talent descriptions. By default every chance check fails (roll 9,999).
const hero = "ours-physical-a", ally = "ours-support", enemy = "enemy-physical", enemyPet = "enemy-summon-b";
const SWORD_POINT = "sect_zhenyuan_wuzhuang_sword_intent_sword_point"; // chuanyun zhan
const SWORD_RAIN = "sect_zhenyuan_wuzhuang_sword_intent_sword_rain"; // tiangang jianqi
const CAREFREE_SWORD = "star_sword_intent_9216";
const TIDAL_RISING = "sect_donghai_longgong_tidal_wave_rising_tide";
const STAR_THUNDER = "sect_guigu_crossfire_star_thunder";

const pageOf = (talentId: number) => starTalentDefinitionsByNativeTalentId(talentId)[0]!.pageId;
function scenario(patch: (units: any) => void = () => {}) {
  const state = structuredClone(createFiveVFiveScenario("balanced", "pvp").initialState) as any;
  for (const unit of Object.values<any>(state.units)) Object.assign(unit, { traits: [], ...(unit.kind === "summon" ? { skillIds: [] } : {}) });
  patch(state.units);
  return state;
}
/** Teaches the ability (taking its sect and path) and learns the star talents on the page of the first one. */
function star(unit: any, abilityId: string, talentIds: number[], extra: object = {}) {
  const ability = getAbility(abilityId as any);
  Object.assign(unit, { level: 159, sectId: ability.sectId, pathId: ability.pathId, rage: 150,
    abilityIds: [...unit.abilityIds ?? [], abilityId], skillEnergy: { [abilityId]: 10 },
    starTalentIds: talentIds, starTalentPageId: pageOf(talentIds[0]!), ...extra });
  return unit;
}
const sturdy = (unit: any) => { unit.baseStats.maxHp = unit.hp = 50_000; };
const lifeBreath = (stacks: number) => [{ statusId: "lifeBreath", sourceId: hero, remainingRounds: 3, stacks }];
const lifeBreathOf = (unit: any) => unit.statuses.find((status: any) => status.statusId === "lifeBreath");

describe("jianyi shengsheng buxi layers", () => {
  test("entry gives 5 layers; a sword attack costs 1; a knockout adds 2 and lanyu 2 then adds 2 more and a round, capped at 7", () => {
    // 100-level page: star force 1760, lanyu 2 (9252), lanyu 3 (9253).
    let state = scenario(units => { star(units[hero], SWORD_POINT, [1760, 9252, 9253]); sturdy(units[enemy]); });
    const play = (target: string) => {
      const result = resolveRound(state, [{ actorId: hero, abilityId: SWORD_POINT, targetIds: [target] }] as any,
        { random: (() => 9_999) as any });
      const round = state.round;
      state = result.nextState as any;
      return (result.events as any[]).filter(event => event.round === round);
    };
    const first = play(enemy);
    const applied = first.filter(event => event.type === "StatusApplied" && event.statusId === "lifeBreath" && event.targetId === hero);
    expect(applied.map(event => event.stacks)).toEqual([5, 4]);
    expect(first.some(event => event.type === "DamageApplied" && event.sourceId === hero && event.targetId === enemy)).toBe(true);
    expect(lifeBreathOf(state.units[hero]).stacks).toBe(4);
    const roundsBefore = lifeBreathOf(state.units[hero]).remainingRounds;

    state.units[enemy].hp = 1;
    const second = play(enemy);
    // 4 - 1 = 3, +2 for the knockout = 5, then lanyu 2 (guaranteed by the knockout) +2 = 7 and +1 round.
    expect(second.filter(event => event.type === "StatusApplied" && event.statusId === "lifeBreath" && event.targetId === hero)
      .map(event => event.stacks)).toEqual([3, 5, 7]);
    expect(second.some(event => event.type === "ChanceRolled" && event.checkId === "star-talent.9252.life-breath" && event.success)).toBe(true);
    expect(lifeBreathOf(state.units[hero])).toMatchObject({ stacks: 7, remainingRounds: roundsBefore });
  });

  test("with star force, gaining it again from any source keeps max(held, 5) layers in one entry and the longer duration", () => {
    const gain = (held: number, heldRounds: number) => {
      const state = scenario(units => {
        star(units[hero], SWORD_POINT, [1760]);
        units[hero].statuses = [{ statusId: "lifeBreath", sourceId: hero, remainingRounds: heldRounds, stacks: held }];
      });
      const battle = Battle.fromState(state);
      const log = createEventCollector(battle);
      applyStatus(battle, log, "a", ally, battle.getUnit(hero), { kind: "status", statusId: "lifeBreath", remainingRounds: 3, stacks: 1 } as any,
        (() => 9_999) as any, rules);
      return battle.getUnit(hero).statuses.filter(status => status.statusId === "lifeBreath");
    };
    expect(gain(2, 5)).toMatchObject([{ stacks: 5, remainingRounds: 5 }]);
    expect(gain(6, 1)).toMatchObject([{ stacks: 6, remainingRounds: 3 }]);
  });

  test("each layer adds 5% to the sword attacks; zidian 2 adds 3% (5% on pets); biyou 1 ignores layers x 10% + 15%", () => {
    const actor = (talentIds: number[], stacks: number) => star(scenario().units[hero], SWORD_POINT, talentIds, { statuses: lifeBreath(stacks) });
    const evaluate = (talentIds: number[], stacks: number, abilityId: string, target = enemy) =>
      evaluateStarTalentPhysical({ actor: actor(talentIds, stacks), abilityId, target: scenario().units[target], roll: () => true });
    expect([SWORD_POINT, SWORD_RAIN, CAREFREE_SWORD, "basicAttack"].map(id => evaluate([1760], 5, id).damage.damageBonusBps))
      .toEqual([2_500, 2_500, 2_500, 0]);
    expect(evaluate([9261], 4, SWORD_RAIN, enemyPet).damage.damageBonusBps).toBe(2_000);
    expect(evaluate([9261], 4, SWORD_RAIN).damage.damageBonusBps).toBe(1_200);
    expect(evaluate([9257], 3, SWORD_POINT).damage.damageIgnoreReductionBps).toBe(4_500);
    expect(evaluate([9257], 3, SWORD_RAIN).damage.damageIgnoreReductionBps).toBe(0);
  });

  test("xiaoyao jianyi (9216): +40% and +20% per layer, 50% to ignore 30%, layers x 20% to ignore layers x 15%", () => {
    const evaluate = (stacks: number, roll: (checkId: string) => boolean) => evaluateStarTalentPhysical({
      actor: star(scenario().units[hero], SWORD_POINT, [9216], { statuses: stacks ? lifeBreath(stacks) : [] }),
      abilityId: CAREFREE_SWORD, target: scenario().units[enemy], roll });
    const both = evaluate(2, () => true);
    expect(both.damage.damageBonusBps).toBe(8_000);
    expect(both.damage.damageIgnoreReductionBps).toBe(6_000);
    expect(both.chances.map(chance => [chance.checkId, chance.chanceBps])).toEqual([
      ["star-talent.9216.own-ignore-reduction", 5_000], ["star-talent.9216.layer-ignore-reduction", 4_000]]);
    expect(evaluate(6, checkId => checkId.endsWith("layer-ignore-reduction")).chances[1]!.chanceBps).toBe(10_000);
    expect(evaluate(0, () => true).damage.damageBonusBps).toBe(0);
  });
});

describe("tongling", () => {
  const evolve = (talentId: number) => {
    const state = scenario(units => star(units[ally], "sect_youming_difu_spirit_link_spirit_call", [talentId]));
    const battle = Battle.fromState(state);
    const log = createEventCollector(battle);
    summonUnderworldCompanions(battle, log, "a", ally, (() => 0) as any, 2);
    const companion = battle.units.find(unit => unit.id.includes("-underworld-companion-") && unit.side === "ours")!;
    const before = companion.toState().baseStats;
    log.emit({ type: "DamageApplied", actionId: "b", sourceId: companion.id, targetId: enemy, damageKind: "physical",
      amount: 10, hpBefore: 100, hpAfter: 90 } as any);
    applyUnderworldCompanionStarTalents(battle, log, "b", battle.getUnit(companion.id), (() => 9_999) as any, rules);
    const after = battle.getUnit(companion.id).toState().baseStats;
    return { hp: after.maxHp / before.maxHp, attack: after.physicalAttack / before.physicalAttack };
  };

  test("biyou 2 on the 150 page (skill 9547) still evolves with +15% attack and +15% HP", () => {
    const { hp, attack } = evolve(9539);
    expect(hp).toBeCloseTo(1.15, 2);
    expect(attack).toBeCloseTo(1.15, 2);
  });

  test("biyou 2 on the 120/100/0 pages (skill 9539) evolves with +15% attack and +10% HP", () => {
    for (const talentId of [12046, 12062, 12075]) {
      const { hp, attack } = evolve(talentId);
      expect(hp).toBeCloseTo(1.10, 2);
      expect(attack).toBeCloseTo(1.15, 2);
    }
  });

  test("qingming: dark aura hits exactly 2 targets with 10 percentage points less hit chance", () => {
    const actor = star(scenario().units[ally], "sect_youming_difu_spirit_link_dark_aura", [12054]);
    const evaluation = evaluateStarTalentSupport({ actor, abilityId: "sect_youming_difu_spirit_link_dark_aura", isSelectedTarget: false });
    expect(evaluation.ability.fixedTargetCount).toBe(2);
    expect(evaluation.stats.statusApplicationChanceBonusBps).toBe(-1_000);
  });
});

describe("qianlong and nuhai", () => {
  const donghai = (talentIds: number[], input: object, abilityId = TIDAL_RISING) => evaluateStarTalentMagic({
    actor: star(scenario().units[hero], abilityId, talentIds), abilityId, friendlyDonghaiMemberCount: 1, ...input } as any);

  test("zidian 2 (100 page, 9170) ignores 15% reduction, +5% per star power trigger, at most 50%", () => {
    expect(donghai([9170], {}).damage.damageIgnoreReductionBps).toBe(1_500);
    expect(donghai([9170], { donghaiStarPowerTriggerCount: 2, starTalentTriggered: true }).damage.damageIgnoreReductionBps).toBe(3_000);
    expect(donghai([9170], { donghaiStarPowerTriggerCount: 12 }).damage.damageIgnoreReductionBps).toBe(5_000);
    expect(donghai([9170], { starTalentTriggered: true }).hooks.map(hook => hook.event)).toContain("qianlong-star-power-trigger-count");
  });

  test("biyou 2 (0 page, 9180, also skill 9165) keeps 15%, and 30% once star power triggered", () => {
    expect(donghai([9180], {}).damage.damageIgnoreReductionBps).toBe(1_500);
    expect(donghai([9180], { starTalentTriggered: true, donghaiStarPowerTriggerCount: 12 }).damage.damageIgnoreReductionBps).toBe(3_000);
  });

  test("chengguang 3: 2% spirit ignore and 4% damage per stack, each at most 30%", () => {
    for (const talentId of [9165, 9178, 11604, 11617]) {
      const evaluation = donghai([talentId], { starTalentTriggered: true, dragonAbyssStackCountThisRound: 5 });
      expect(evaluation.damage.defenseIgnoreBonusBps).toBe(1_000);
      expect(evaluation.damage.damageBonusBps).toBe(2_000);
      expect(evaluation.hooks.find(hook => hook.event === "tidal-wave-star-talent-stack")).toMatchObject({ amountBps: 400, maxStacks: 15 });
      const capped = donghai([talentId], { dragonAbyssStackCountThisRound: 15 });
      expect([capped.damage.defenseIgnoreBonusBps, capped.damage.damageBonusBps]).toEqual([3_000, 3_000]);
    }
  });

  test("nuhai lanyu 1 (0 page, 11612): level x 0.8 + 30 extra damage", () => {
    const barrage = "sect_donghai_longgong_deep_current_tidal_barrage";
    expect(donghai([11612], {}, barrage).damage.damageFlat).toBeCloseTo(159 * 0.8 + 30);
  });
});

describe("mowang", () => {
  const lance = "sect_mowang_shan_eruption_ember_lance";
  test("nuyan chengguang 2 forces crits through immunity only in fiend form, not with mowang will", () => {
    const force = (statusId: string) => evaluateStarTalentMagic({
      actor: star(scenario().units[hero], lance, [9441], { statuses: [{ statusId, sourceId: hero, remainingRounds: 3 }] }),
      abilityId: lance, ability: getAbility(lance as any), friendlyMowangPathMemberCount: 1 } as any).damage.forceCriticalAgainstImmune;
    expect(force("fiendForm")).toBe(true);
    expect(force("mowangWill")).not.toBe(true);
  });

  test("chihuo chengguang 1: applying magic poison has a 50% chance at 5 rage, once per round", () => {
    const hooks = (gained: boolean) => evaluateStarTalentMagic({ actor: star(scenario().units[hero], lance, [9495]), abilityId: lance,
      actorAppliedMagicPoison: true, poisonAppliedRageGainedThisRound: gained, roll: () => true } as any);
    const first = hooks(false);
    expect(first.chances.map(chance => chance.chanceBps)).toEqual([5_000]);
    expect(first.hooks).toMatchObject([{ event: "self-magic-poison-plus-five-rage", amount: 5 }]);
    expect(hooks(true).hooks).toEqual([]);
  });
});

test("fenglei biyou 1: ignores 50% reduction, +15 percentage points per spell surge, at most 100%", () => {
  const windCall = "sect_lingxiao_tiangong_wind_lightning_wind_call";
  const ignore = (surges: number) => evaluateStarTalentMagic({
    actor: star(scenario().units[hero], windCall, [11452], { equipmentPassiveIds: Array(surges).fill("spell_surge") }),
    abilityId: windCall, target: scenario().units[enemyPet], friendlyWindLightningPathMemberCount: 1 } as any).damage.damageIgnoreReductionBps;
  expect([0, 2, 4].map(ignore)).toEqual([5_000, 8_000, 10_000]);
});

test("zhenxie: lanyu 2 gives 3 rounds of the barrier; biyou 3 lowers the pet seal hit 10 points plus 10 per repeat", () => {
  const suppress = "sect_lingxiao_tiangong_exorcist_seal_suppress";
  const seal = (talentIds: number[], input: object) => evaluateStarTalentSeal({ actor: star(scenario().units[hero], suppress, talentIds),
    abilityId: suppress, ...input } as any);
  expect(seal([11408], { atBattleStart: true }).hooks).toMatchObject([{ event: "tiangong-battle-start-celestial-barrier", remainingRounds: 3 }]);
  const pet = scenario().units[enemyPet], person = scenario().units[enemy];
  expect(seal([11415], { target: pet, suppressStreak: 0 }).stats.sealHitPenaltyBps).toBe(1_000);
  expect(seal([11415], { target: pet, suppressStreak: 2 }).stats.sealHitPenaltyBps).toBe(3_000);
  expect(seal([11415], { target: person, suppressStreak: 2 }).stats.sealHitPenaltyBps).toBe(0);
});

test("chunyu: lanyu 3 reaches one more pet with lianhua dushi; chengguang 2 extends dabei zhou by 3 rounds", () => {
  const lotus = "sect_nanhai_putuo_spring_rain_rain_touch";
  const support = (talentId: number, input: object) => evaluateStarTalentSupport({
    actor: star(scenario().units[ally], lotus, [talentId]), abilityId: lotus, ...input } as any);
  expect(support(9054, { targetIsPet: true }).ability.additionalTargetCount).toBe(1);
  expect(support(9054, { targetIsPet: false }).ability.additionalTargetCount).toBe(0);
  expect(support(9056, { statusIdToApply: "greatCompassion" }).hooks)
    .toMatchObject([{ event: "putuo-great-compassion-plus-three", remainingRounds: 3 }]);
});

describe("guigu", () => {
  const guigu = (talentIds: number[], statuses: object[] = []) =>
    star(scenario().units[hero], STAR_THUNDER, talentIds, { statuses });
  const thunder = getAbility(STAR_THUNDER as any);

  test("star force: star_thunder gets 5 more points of combo chance beyond the 5% cap", () => {
    for (const talentId of [2401, 9832]) {
      const actor = guigu([talentId]);
      expect(guiguComboChance(actor, thunder, scenario().units[enemy])).toBe(700);
      actor.starTalentBattle = { guiguDefeatCount: 10 };
      expect(guiguComboChance(actor, thunder, scenario().units[enemy])).toBe(1_000);
      expect(guiguComboChance(actor, getAbility("sect_guigu_crossfire_rock_strike" as any), scenario().units[enemy])).toBe(500);
    }
  });

  test("zongheng zidian 2/3: +10% on non-heroes; with the star chart +20% on non-heroes and +10% on heroes", () => {
    for (const talentId of [9826, 9853, 9869]) {
      const plain = guigu([talentId]), chart = guigu([talentId], [{ statusId: "guiguStarChart", sourceId: hero, remainingRounds: 2 }]);
      const pet = scenario().units[enemyPet], person = scenario().units[enemy];
      expect([plain, chart].flatMap(actor => [pet, person].map(target => guiguDamageBonusBps(actor, STAR_THUNDER, target, false))))
        .toEqual([1_000, 0, 2_000, 1_000]);
    }
  });

  test("guanxing zidian 1: +10% star_thunder damage per star sign", () => {
    const actor = guigu([9811], ["guiguTanlang", "guiguQisha"].map(statusId => ({ statusId, sourceId: hero, remainingRounds: 99 })));
    expect(guiguDamageBonusBps(actor, STAR_THUNDER, scenario().units[enemy], false)).toBe(2_000);
  });

  test("zongheng lanyu 1 (0 page, 9871): level x 0.8 + 30 extra damage", () => {
    expect(guiguDamageFlat(guigu([9871]), STAR_THUNDER)).toBeCloseTo(159 * 0.8 + 30);
  });
});

test("qinghui lanyu 2 on all four pages: wulin chunxiao adds weapon attack x 4% per mark, guwu counting as 4", () => {
  const spring = "sect_lingyue_clear_radiance_wulin-spring-dawn";
  for (const talentId of [13003, 13022, 13040, 13055]) {
    const actor = star(scenario().units[ally], spring, [talentId]);
    expect(evaluateStarTalentLingyue({ actor, abilityId: spring, marks: ["a", "b", "c"], guwuActive: false }).healingWeaponAttackBps).toBe(1_200);
    expect(evaluateStarTalentLingyue({ actor, abilityId: spring, marks: [], guwuActive: true }).healingWeaponAttackBps).toBe(1_600);
  }
});

describe("tianmo", () => {
  const silentKill = "sect_tianmo_li_shadow_strike_silent_kill";

  test("yingfu chengguang 1: mianli cangzhen drains 20 more rage", () => {
    const drained = (talentIds: number[]) => {
      const state = scenario(units => {
        star(units[hero], "sect_tianmo_li_swift_seal_shadow_bind", [8855]);
        units[hero].starTalentIds = talentIds;
        Object.assign(units[hero], { abilityIds: [...units[hero].abilityIds, "rage_rage_needle"], rage: 150 });
        units[enemy].rage = 150;
      });
      const result = resolveRound(state, [{ actorId: hero, abilityId: "rage_rage_needle", targetIds: [enemy] }] as any, { random: (() => 9_999) as any });
      return 150 - (result.nextState as any).units[enemy].rage;
    };
    expect(drained([8855]) - drained([])).toBe(20);
  });

  test("anxi biyou 1: a rage skill grants anxi for 3 rounds, ignoring 3% defense plus 3% per armor penetration", () => {
    const state = scenario(units => {
      star(units[hero], silentKill, [8897], { equipmentPassiveIds: ["armor_penetration", "armor_penetration"] });
      Object.assign(units[hero], { abilityIds: [...units[hero].abilityIds, "rage_rage_needle"], rage: 150 });
    });
    const result = resolveRound(state, [{ actorId: hero, abilityId: "rage_rage_needle", targetIds: [enemy] }] as any, { random: (() => 9_999) as any });
    const assault = (result.nextState as any).units[hero].statuses.find((status: any) => status.statusId === "shadowAssault");
    expect(assault).toMatchObject({ defenseIgnoreBps: 900 });
    expect(assault.remainingRounds).toBeGreaterThanOrEqual(2);
    expect(evaluateStarTalentPhysical({ actor: { ...(result.nextState as any).units[hero] }, abilityId: "basicAttack",
      target: scenario().units[enemy] }).damage.defenseIgnoreBonusBps).toBe(900);
  });

  test("anxi zidian 1: every 5 plant poisons give 5 rounds of poison erosion, which adds 30% to gangqie", () => {
    const state = scenario(units => star(units[hero], silentKill, [11300]));
    const battle = Battle.fromState(state);
    const log = createEventCollector(battle);
    const enemies = battle.units.filter(unit => unit.side === "enemy").slice(0, 5);
    enemies.forEach((target, index) => {
      expect(battle.getUnit(hero).hasStatus("poisonErosion")).toBe(false);
      applyStatus(battle, log, `p${index}`, hero, target, { kind: "status", statusId: "poison", poisonKind: "plant", remainingRounds: 3 } as any,
        (() => 0) as any, rules);
    });
    const erosion = battle.getUnit(hero).statuses.find(status => status.statusId === "poisonErosion");
    expect(erosion?.remainingRounds).toBe(5);
    const evaluate = (statuses: object[]) => evaluateStarTalentPhysical({ actor: { ...battle.getUnit(hero).toState(), statuses } as any,
      abilityId: silentKill, target: scenario().units[enemy] }).damage.damageBonusBps;
    expect(evaluate([erosion!]) - evaluate([])).toBe(3_000);
  });

  test("anxi zidian 1: gangqie consumes the held poison erosion but keeps one granted by its own plant poisons", () => {
    const run = (count: number, held: object[]) => {
      const state = scenario(units => {
        // 1435 star force applies plant poison from stealth; 8899 makes it certain.
        star(units[hero], silentKill, [1435, 8899, 11300]);
        units[hero].statuses = [{ statusId: "stealthed", sourceId: hero, remainingRounds: 3 }, ...held];
        units[hero].starTalentBattle = { tianmoPlantPoisonCount: count };
        for (const unit of Object.values(units) as any[]) if (unit.side === "enemy") Object.assign(unit, { hp: 90_000, baseStats: { ...unit.baseStats, maxHp: 90_000 } });
      });
      const result = resolveRound(state, [{ actorId: hero, abilityId: silentKill, targetIds: [enemy] }] as any, { random: (() => 5_000) as any });
      const unit = (result.nextState as any).units[hero];
      return { count: unit.starTalentBattle.tianmoPlantPoisonCount, held: unit.statuses.some((status: any) => status.statusId === "poisonErosion") };
    };
    const granted = run(4, []);
    expect(granted.count).toBeGreaterThanOrEqual(5);
    expect(granted.held).toBe(true);
    const consumed = run(0, [{ statusId: "poisonErosion", sourceId: hero, remainingRounds: 5 }]);
    expect(consumed.count).toBeLessThan(5);
    expect(consumed.held).toBe(false);
  });
});

test("nushou lanyu 1: kuangnu becomes one special status with weaker upsides, stronger downsides and no dispel", () => {
  const beastRage = "sect_wanshou_ling_rampage_beast_rage";
  const cast = (state: any) => resolveRound(state, [{ actorId: hero, abilityId: beastRage, targetIds: [enemy] }] as any, { random: (() => 5_000) as any }).nextState as any;
  const first = cast(scenario(units => {
    star(units[hero], beastRage, [9386]);
    Object.assign(units[enemy], { hp: 90_000, baseStats: { ...units[enemy].baseStats, maxHp: 90_000 } });
  }));
  // Casting again while it is held changes nothing: no second scaling and no refresh.
  for (const state of [first, cast(first)]) {
    const held = state.units[hero].statuses.filter((status: any) => status.statusId === "beastRage");
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ special: true, criticalChanceBonusBps: 950, incomingDamageBonusBps: 1_650, sealVulnerabilityBps: 1_100 });
    const attack = state.units[hero].statuses.filter((status: any) => status.statusId === "attackUp");
    expect(attack.map((status: any) => status.amount)).toEqual([285]);
    expect([...held, ...attack].some(statusIsDispellable)).toBe(false);
  }
});

test("non-player targets include character monsters in monster battles but not heroes in player battles", () => {
  const windCall = "sect_lingxiao_tiangong_wind_lightning_wind_call";
  const ignored = (isMonsterBattle: boolean, target: object = {}) => evaluateStarTalentMagic({ actor: star(scenario().units[hero], windCall, [11452]),
    abilityId: windCall, isMonsterBattle, friendlyWindLightningPathMemberCount: 1, target: { ...scenario().units[enemy], ...target } } as any).damage.damageIgnoreReductionBps;
  expect(ignored(true)).toBe(5_000);
  expect(ignored(false)).toBe(0);
  expect(ignored(false, { kind: "summon" })).toBe(5_000);
  expect(ignored(true, { playerControlled: true })).toBe(0);
});

test("fenglei biyou 1: jifenglei goes through magic immunity of character monsters, not of heroes in player battles", () => {
  const windCall = "sect_lingxiao_tiangong_wind_lightning_wind_call";
  const hit = (mode: "pve" | "pvp") => {
    const state = scenario(units => {
      star(units[hero], windCall, [11452]);
      units[enemy].statuses = [{ statusId: "magicImmune", sourceId: enemy, remainingRounds: 5 }];
    });
    state.mode = mode;
    return resolveRound(state, [{ actorId: hero, abilityId: windCall, targetIds: [enemy] }] as any, { random: (() => 5_000) as any })
      .events.some((event: any) => event.type === "DamageApplied" && event.sourceId === hero && event.targetId === enemy);
  };
  expect(hit("pve")).toBe(true);
  expect(hit("pvp")).toBe(false);
});

test("fenglei biyou 1: jifenglei on non-player targets keeps only formation restraint among percentage damage bonuses", () => {
  const windCall = "sect_lingxiao_tiangong_wind_lightning_wind_call";
  const restraining = formations.find(formation => Object.keys(formation.restrains).length > 0)!;
  const restrained = Object.keys(restraining.restrains)[0]!;
  const hit = (mode: "pve" | "pvp", talentIds: number[], patch: (source: any, target: any) => void = () => {}) => {
    const state = scenario(units => {
      star(units[hero], windCall, [11452]);
      units[hero].starTalentIds = talentIds;
      Object.assign(units[enemy], { hp: 90_000, baseStats: { ...units[enemy].baseStats, maxHp: 90_000 } });
      patch(units[hero], units[enemy]);
    });
    state.mode = mode;
    return (resolveRound(state, [{ actorId: hero, abilityId: windCall, targetIds: [enemy] }] as any, { random: (() => 9_999) as any })
      .events.find((event: any) => event.type === "DamageApplied" && event.sourceId === hero && event.targetId === enemy) as any).amount as number;
  };
  const isolate = (_: any, target: any) => { target.statuses = [{ statusId: "isolated", sourceId: hero, remainingRounds: 3 }]; };
  const tired = (source: any) => { source.statuses = [{ statusId: "rainAbundance", sourceId: hero, remainingRounds: 3 }]; };
  const teamBonus = (source: any) => { source.teamModifiers = { magicDamageBps: 1_000 }; };
  const restrain = (source: any, target: any) => { source.teamModifiers = { formationId: restraining.id }; target.teamModifiers = { formationId: restrained }; };
  const base = hit("pve", [11452]);
  for (const bonus of [isolate, teamBonus]) {
    expect(hit("pve", [11452], bonus)).toBe(base);
    expect(hit("pve", [], bonus)).toBeGreaterThan(hit("pve", []));
    // Player heroes are outside the star's scope, so bonuses still apply to them.
    expect(hit("pvp", [11452], bonus)).toBeGreaterThan(hit("pvp", [11452]));
  }
  // Qingming (11445) gives 15% against monsters.
  expect(hit("pve", [11452, 11445])).toBe(base);
  expect(hit("pve", [11445])).toBeGreaterThan(hit("pve", []));
  expect(hit("pve", [11452], tired)).toBeLessThan(base);
  expect(hit("pve", [11452], restrain)).toBeGreaterThan(base);
});

test("cangfeng lanyu 2: knocking out a character monster with hengsao tianxia avoids fatigue, a player hero does not", () => {
  const warMarch = "sect_tiance_hidden_edge_war_march";
  const fatigued = (mode: "pve" | "pvp") => {
    const state = scenario(units => {
      star(units[hero], warMarch, [8595]);
      units[enemy].hp = 1;
    });
    state.mode = mode;
    return (resolveRound(state, [{ actorId: hero, abilityId: warMarch, targetIds: [enemy] }] as any, { random: (() => 5_000) as any })
      .nextState as any).units[hero].statuses.some((status: any) => status.statusId === "fatigued");
  };
  expect(fatigued("pve")).toBe(false);
  expect(fatigued("pvp")).toBe(true);
});

test("nushou chengguang 1: feiji adds level x 1 attack instead of a guaranteed berserk", () => {
  const evaluation = evaluateStarTalentPhysical({ actor: star(scenario().units[hero], "sect_wanshou_ling_rampage_sky_hunt", [9389]),
    abilityId: "sect_wanshou_ling_rampage_sky_hunt" });
  expect(evaluation.damage.attackPowerBonusFlat).toBe(159);
  expect("guaranteedBerserk" in evaluation.damage).toBe(false);
});

test("pojun star burst ignores 20% defense; xuanhu star burst leaves digestion and the snake gall wine penalty", () => {
  const burst = (sectId: string, pathId: string, talentId: number) =>
    getStarBurst({ kind: "hero", sectId, pathId, starTalentIds: [talentId], starTalentPageId: pageOf(talentId) })?.description;
  expect(burst("tiance", "breakthrough", 7153)).toContain("忽视目标20%防御");
  expect(burst("wuliang", "recovery", 7253)).toContain("不包含蛇胆酒负面效果");
  const battle = Battle.fromState(scenario(units => {
    units[ally].statuses = ["wineDefenseDown", "medicineDigestion", "attackDown"].map(statusId =>
      ({ statusId, sourceId: enemy, remainingRounds: 3, amountBps: 1_000 }));
  }));
  cleanseNonSealDebuffs(createEventCollector(battle), "a", ally, battle.getUnit(ally));
  expect(battle.getUnit(ally).statuses.map(status => status.statusId).sort()).toEqual(["medicineDigestion", "wineDefenseDown"]);
});

test("qiankun pill also removes taunt", () => {
  expect(medicineCleanseStatusIds("attribute").has("taunted")).toBe(true);
  const state = scenario(units => {
    units[hero].combatItemSlots = [{ itemId: "qiankun_pill", quantity: 1, quality: 50 }];
    units[hero].statuses = [{ statusId: "taunted", sourceId: enemy, remainingRounds: 3 }];
  });
  const result = resolveRound(state, [{ actorId: hero, abilityId: "useItem", targetIds: [hero], itemSlot: 0 }] as any,
    { random: (() => 9_999) as any });
  expect((result.nextState as any).units[hero].statuses.some((status: any) => status.statusId === "taunted")).toBe(false);
  expect((result.events as any[]).some(event => event.type === "StatusRemoved" && event.statusId === "taunted" && event.targetId === hero)).toBe(true);
});

test("Liuguang infusion spends one mark on every star talent page", () => {
  for (const starPower of [13100, 13137]) {
    const actor = { ...scenario().units[ally], sectId: "lingyue", pathId: "flowing_light", starTalentIds: [starPower], starTalentPageId: pageOf(starPower) };
    const marks = { marks: ["moon", "flower"], consumedMarksThisBattle: 0, consumedMarksThisRound: 0, infusionUses: 0 };
    expect(applyLingyueInfusion(marks, actor, { roundNumber: 2 })).toMatchObject({ success: true, consumedMarks: ["moon"] });
    expect(marks.marks).toEqual(["flower"]);
  }
});
