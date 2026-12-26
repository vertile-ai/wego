import { expect, test } from "vitest";
import {
  birthBlessingHeal, featherRevivalHp, necklaceRevivalHp, reviveHpAtSkillLevel, skillLevelForCharacterLevel,
} from "wego-engine/rules/skill-level";
import { getAbility } from "wego-engine/rules/abilities";
import { Battle } from "wego-engine/rules/battle";
import { resolveRound } from "wego-engine/rules/resolve-round";
import { applyDamage } from "wego-engine/rules/round/damage";
import { applyEffect } from "wego-engine/rules/round/effects";
import { applyHeal } from "wego-engine/rules/round/healing";
import { createEventCollector } from "wego-engine/rules/round/shared";
import { DEFAULT_COMBAT_RULES as rules } from "wego-engine/rules/rules";
import { createFiveVFiveScenario } from "wego-engine/rules/scenario";

const hero = "ours-physical-a", enemy = "enemy-physical", mage = "enemy-magic-a", pet = "ours-summon-a", enemyPet = "enemy-summon-b";
const ember = "sect_mowang_shan_eruption_ember_lance";

/** No roll succeeds unless the check is listed. */
function setup(patch: (units: any, state: any) => void = () => {}, rolls: Record<string, number> = {}) {
  const state = structuredClone(createFiveVFiveScenario("balanced", "pvp").initialState) as any;
  for (const unit of Object.values<any>(state.units)) Object.assign(unit, { skillIds: unit.kind === "summon" ? [] : unit.skillIds, traits: [] });
  patch(state.units, state);
  const battle = Battle.fromState(state);
  const log = createEventCollector(battle);
  const random = ((check: any) => rolls[check.checkId] ?? 9_999) as any;
  const events = (type: string) => log.events.filter((event: any) => event.type === type) as any[];
  const damage = (request: any) => applyDamage(battle, log, { actionId: "a", ...request }, random, rules);
  return { state, battle, log, random, events, damage };
}
const round = (state: any, actorId: string, abilityId: string, targetIds: string[] = []) =>
  resolveRound(state, [{ actorId, abilityId, targetIds }] as any, { random: () => 5_000 } as any);
const learn = (unit: any, abilityId: string) => {
  const ability = getAbility(abilityId as any);
  Object.assign(unit, { level: 159, sectId: ability.sectId, pathId: ability.pathId, rage: 150, abilityIds: [...unit.abilityIds ?? [], abilityId],
    skillEnergy: { [abilityId]: 10 } });
};

test("spell reversal returns the caster's own spell, whatever the holder's magic attack", () => {
  const reflected = [100, 3_000].map(magicAttack => {
    const { damage, events } = setup(units => {
      units[hero].baseStats.magicAttack = magicAttack;
      units[hero].statuses = [{ statusId: "mirrorFlower", sourceId: hero, remainingRounds: 2, reflectBps: 10_000 }];
    });
    damage({ sourceId: mage, targetId: hero, damageKind: "magic", basePower: 300, abilityId: ember });
    return events("DamageApplied").map(event => [event.targetId, event.amount]);
  });
  expect(reflected[0]).toEqual(reflected[1]);
  expect(reflected[0]![0]![0]).toBe(mage);
  expect(reflected[0]![0]![1]).toBeGreaterThan(500);
});

test("healing raises the injury cap before it restores HP", () => {
  const { battle, log, random } = setup(units => Object.assign(units[hero], { hp: 500, injury: units[hero].baseStats.maxHp - 500 }));
  applyHeal(battle, log, "a", hero, battle.getUnit(hero), 400, rules, 0, random, 800);
  expect(battle.getUnit(hero).hp).toBe(900);
});

test("both Putuo paths' lotus guard reduces fixed damage and poison", () => {
  for (const path of ["spring_rain", "compassion"]) for (const damageKind of ["direct", "poison"]) {
    const { damage, events } = setup(units => { units[hero].statuses = [{ statusId: "damageReduction", sourceId: hero,
      remainingRounds: 2, amountBps: 8_000, sourceSkillId: `sect_nanhai_putuo_${path}_lotus_guard` }]; });
    damage({ sourceId: enemy, targetId: hero, damageKind, basePower: 500 });
    expect(events("DamageApplied")[0].amount).toBe(100);
  }
});

test("a formation cannot raise nether slash or thorn ward above the stated cap", () => {
  const slash = setup(units => { units[hero].teamModifiers = { damageDealtBps: 5_000 };
    units[enemy].baseStats.maxHp = units[enemy].hp = 20_000; });
  const ability = getAbility("rage_nether_slash" as any);
  applyEffect(slash.battle, slash.log, "a", hero, ability.effect!, [slash.battle.getUnit(enemy)], slash.random, rules, ability);
  expect(slash.events("DamageApplied")[0].amount).toBe(slash.battle.getUnit(hero).level * 15);

  const reflect = (sourceId: string) => {
    const thorn = setup(units => { units[hero].teamModifiers = { damageDealtBps: 5_000 };
      units[hero].baseStats.maxHp = units[hero].hp = 20_000;
      units[hero].statuses = [{ statusId: "thornWard", sourceId: hero, remainingRounds: 4, reflectBps: 5_000, maximumPerAttackerLevel: 8 }]; });
    thorn.damage({ sourceId, targetId: hero, damageKind: "physical", basePower: 5_000, alwaysHits: true });
    return thorn.events("DamageApplied").filter(event => event.trigger === "thorn-ward").map(event => event.amount / thorn.battle.getUnit(sourceId as any).level);
  };
  expect(reflect(enemy)).toEqual([8]);
  expect(reflect("ours-physical-b")).toEqual([]);
});

test("fully prevented damage is not restored by variance or cultivation", () => {
  const { damage, events } = setup(units => {
    units[enemy].cultivation = { attack: 20, defense: 0, magicResistance: 0 };
    units[hero].statuses = [{ statusId: "damageReduction", sourceId: hero, remainingRounds: 1, amountBps: 10_000, sourceSkillId: "defend" }];
  });
  damage({ sourceId: enemy, targetId: hero, damageKind: "physical", basePower: 300, alwaysHits: true });
  expect(events("DamageApplied").map(event => event.amount)).toEqual([0]);
});

test("fortified defense needs the defend command", () => {
  const taken = (sourceSkillId: string, passive: boolean) => {
    const { damage, events } = setup(units => {
      if (passive) units[hero].equipmentPassiveIds = ["guarded_stance"];
      units[hero].statuses = [{ statusId: "damageReduction", sourceId: hero, remainingRounds: 1, amountBps: 2_000, sourceSkillId }];
    });
    damage({ sourceId: enemy, targetId: hero, damageKind: "physical", basePower: 300, alwaysHits: true });
    return events("DamageApplied")[0].amount;
  };
  expect(taken("rage_spell_ward", true)).toBe(taken("rage_spell_ward", false));
  expect(taken("defend", true)).toBeLessThan(taken("defend", false));
});

test("distant strike follows single-target attacks only", () => {
  const strikes = (abilityId: string) => {
    const { damage, events } = setup(units => { units[pet].skillIds = ["advanced-distant-strike"]; }, { "summon.distant-strike": 0 });
    damage({ sourceId: pet, targetId: enemyPet, damageKind: "physical", basePower: 0, abilityId, targetCount: 1, alwaysHits: true });
    return events("DamageApplied").filter(event => event.trigger === "distant-strike").length;
  };
  expect(strikes("basicAttack")).toBe(1);
  expect(strikes("summon_sword_qi_burst")).toBe(0);
});

test("ghosts are immune to burning heart, wave fear and thunder calamity", () => {
  for (const [abilityId, check] of [["summon_blazing_heart", "summon.blazing-heart"], ["summon_rain_ward", "summon.rain-ward"],
    ["summon_thunder_shadows", "summon.thunder-shadows"]] as const) {
    const applied = (skillIds: string[]) => {
      const { damage, events } = setup(units => {
        units[pet].attributePoints = { strength: 0, constitution: 0, endurance: 0, agility: 0, magic: 500 };
        units[pet].baseStats.summonMagicPoints = 500;
        units[pet].baseStats.magicAttack = 1_500;
        units[enemyPet].skillIds = skillIds;
      }, { [check]: 0 });
      damage({ sourceId: pet, targetId: enemyPet, damageKind: "magic", basePower: 300, abilityId, targetCount: 1 });
      return [events("StatusApplied").length, events("StatusBlocked").length];
    };
    expect(applied([])).toEqual([1, 0]);
    expect(applied(["advanced-ghost"])).toEqual([0, 1]);
  }
});

test("a group spell with one target left uses the group dragon rune bonus", () => {
  const dealt = (bonus: object) => {
    const { damage, events } = setup(units => Object.assign(units[mage].baseStats, bonus));
    damage({ sourceId: mage, targetId: hero, damageKind: "magic", basePower: 300, targetCount: 1,
      abilityId: "sect_mowang_shan_eruption_flying_sand" });
    return events("DamageApplied")[0].amount;
  };
  expect(dealt({ dragonSingleMagicBonusBps: 5_000 })).toBe(dealt({}));
  expect(dealt({ dragonGroupMagicBonusBps: 5_000 })).toBeGreaterThan(dealt({}));
});

test("a feared unit defends instead of fleeing", () => {
  const { state } = setup(units => { units["ours-seal"].statuses = [{ statusId: "feared", sourceId: enemy, remainingRounds: 2 }]; });
  const { events } = round(state, "ours-seal", "flee");
  expect(events.some(event => event.type === "FleeResolved")).toBe(false);
  expect(events).toContainEqual(expect.objectContaining({ type: "ActionStarted", abilityId: "defend" }));
});

test("skill lock stops skills, not commands or rage skills", () => {
  const { battle } = setup(units => { units[hero].rage = 150;
    units[hero].statuses = [{ statusId: "skillLocked", sourceId: hero, remainingRounds: 2 }]; });
  const sectSkill = (battle.getUnit(hero).toState() as any).abilityIds.find((id: string) => id.startsWith("sect_"));
  const reason = (abilityId: string) => battle.getUnit(hero).actionSkipReason(getAbility(abilityId as any), 1);
  for (const id of ["basicAttack", "defend", "protect", "flee", "callSummon", "rage_heal_mind"]) expect(reason(id)).toBeUndefined();
  expect(reason(sectSkill)).toBe("skill-locked");
});

test("heaven drop leaves the caster fatigued as long as war march does", () => {
  const rounds = (id: string) => (getAbility(id as any).effect as any).effects.flatMap((effect: any) => effect.effects ?? [effect])
    .find((effect: any) => effect.statusId === "fatigued").remainingRounds;
  expect(rounds("sect_lingxiao_tiangong_thunder_guard_heaven_drop")).toBe(rounds("sect_tiance_breakthrough_war_march"));
});

test("heavenly thunder can be cast with fewer than four enemies left", () => {
  const ability = "sect_qixing_fangcun_curse_script_dream_dominion";
  for (const left of [1, 3, 4]) {
    const { state } = setup(units => {
      learn(units["ours-seal"], ability);
      Object.values<any>(units).filter(unit => unit.side === "enemy").slice(left).forEach(unit => Object.assign(unit, { hp: 0, condition: "exited" }));
    });
    const targets = Object.values<any>(state.units).filter(unit => unit.side === "enemy" && unit.condition === "active").map(unit => unit.id);
    const { events } = round(state, "ours-seal", ability, targets);
    const hit = new Set(events.filter(event => event.type === "DamageApplied").map((event: any) => event.targetId));
    expect([left, events.filter(event => event.type === "ActionSkipped"), hit.size]).toEqual([left, [], left]);
  }
});

test("Unstoppable lowers the caster's defense and spirit while fatigued", () => {
  const { battle } = setup();
  const unit = battle.getUnit(hero), before = unit.effectiveStats();
  unit.applyStatusInstance({ statusId: "fatigued", sourceId: hero, sourceSkillId: "sect_tiance_breakthrough_1116", remainingRounds: 2 } as any);
  expect(unit.effectiveStats().physicalDefense).toBe(Math.floor(before.physicalDefense * 0.85));
  expect(unit.effectiveStats().magicDefense).toBe(Math.floor(before.magicDefense * 0.85));
});

test("a hero's frost card rolls on total intellect points", () => {
  const { damage, events } = setup(units => Object.assign(units[hero], { level: 119, skillIds: ["advanced-frost"], attributePoints: { intellect: 734 } }));
  damage({ sourceId: hero, targetId: enemy, damageKind: "magic", basePower: 300, abilityId: ember, targetCount: 1 });
  expect(events("ChanceRolled").find(event => event.checkId === "summon.frost")?.probabilityBps).toBe(3_500);
});

test("revival curves follow the recorded levels for each source", () => {
  const levels = [99, 109, 119, 129];
  const skills = levels.map(skillLevelForCharacterLevel);
  expect([99, 119, 129].map(featherRevivalHp)).toEqual([495, 595, 645]);
  expect([...levels, 150].map(necklaceRevivalHp)).toEqual([496, 536, 576, 616, 700]);
  expect(skills.map(birthBlessingHeal)).toEqual([208, 228, 248, 268]);
  expect([109, 129, 139].map(level => reviveHpAtSkillLevel(5, level))).toEqual([595, 726, 794]);
  expect([69, ...levels].map(level => reviveHpAtSkillLevel("soul-return", level))).toEqual([158, 218, 238, 258, 278]);
  expect([109, 139].map(level => reviveHpAtSkillLevel("lingyue", level))).toEqual([480, 657]);
  expect(reviveHpAtSkillLevel("lingyue-ascended", 139)).toBe(791);
});

test("Huihun Ganlu, Suoluo Shuang and Yangshou Weijin revive by the skill-level formula, not a share of max HP", () => {
  const revived = (abilityId: string, skillLevel: number) => {
    const { battle, log, random } = setup(units => {
      Object.assign(units["enemy-support"], { level: 119, skillLevel, sectSkillLevels: undefined, starTalentIds: [] });
      Object.assign(units[enemy], { hp: 0, injury: 0, condition: "downed" });
    });
    log.emit({ type: "ActionStarted", actionId: "a", actorId: "enemy-support", abilityId, mpCost: 0, mpBefore: 0, mpAfter: 0 } as any);
    const ability = getAbility(abilityId as any);
    applyEffect(battle, log, "a", "enemy-support", ability.effect!, [battle.getUnit(enemy)], random, rules, ability);
    return battle.getUnit(enemy).hp;
  };
  const levels = [109, 119, 129, 139];
  expect(levels.map(level => revived("sect_nanhai_putuo_spring_rain_kindle_life", level))).toEqual([699, 774, 850, 928]);
  expect(levels.map(level => revived("soul_nanhai_putuo_sara-double", level))).toEqual([595, 660, 726, 794]);
  expect(levels.map(level => revived("sect_youming_difu_dominion_soul_reap", level))).toEqual([491, 546, 602, 660]);
});
