import { describe, expect, test } from "vitest";
import { getAbility } from "wego-engine/rules/abilities";
import { Battle } from "wego-engine/rules/battle";
import { FORMATION_MORALE_MAX } from "wego-engine/rules/formations";
import { planMonsterOrders } from "wego-engine/rules/monster-ai";
import { validateOrders } from "wego-engine/rules/order-validation";
import { resolveRound } from "wego-engine/rules/resolve-round";
import { createFiveVFiveScenario } from "wego-engine/rules/scenario";

// Whole rounds through the resolver: what a command does, and what monsters do that players do not.
// Expected amounts come from the skill descriptions. By default every chance check fails (roll 9,999).
const hero = "ours-physical-a", ally = "ours-support", pet = "ours-summon-a", enemy = "enemy-physical", mage = "enemy-magic-a", enemyPet = "enemy-summon-b";
type Order = [actorId: string, abilityId: string, targetId?: string, extra?: object];

function scenario(patch: (units: any, state: any) => void = () => {}, mode: "pvp" | "pve" = "pvp") {
  const state = structuredClone(createFiveVFiveScenario("balanced", mode).initialState) as any;
  for (const unit of Object.values<any>(state.units)) Object.assign(unit, { traits: [], ...(unit.kind === "summon" ? { skillIds: [] } : {}) });
  patch(state.units, state);
  return state;
}
function play(state: any, orders: Order[], rolls: Record<string, number> = {}) {
  const before = state.round;
  const result = resolveRound(state, orders.map(([actorId, abilityId, targetId, extra]) => ({ actorId, abilityId, targetIds: targetId ? [targetId] : [], ...extra })) as any,
    { random: ((check: any) => rolls[check.checkId] ?? 9_999) } as any);
  const events = (type: string, match: object = {}) => result.events.filter((event: any) => event.type === type && event.round === before
    && Object.entries(match).every(([key, value]) => event[key] === value)) as any[];
  return { state: result.nextState as any, units: result.nextState.units as any, events };
}
const teach = (unit: any, abilityId: string) => {
  const ability = getAbility(abilityId as any);
  Object.assign(unit, { rage: 150, abilityIds: [...unit.abilityIds ?? [], abilityId], skillEnergy: { [abilityId]: 10 },
    ...(ability.sectId ? { sectId: ability.sectId, pathId: ability.pathId } : {}) });
};
const sturdy = (unit: any) => { unit.baseStats.maxHp = unit.hp = 50_000; };

test("attack, defense and speed divine skills last until the battle ends", () => {
  for (const [skill, holder, statusId] of [
    ["incite", ally, "attackUp"], ["guard", ally, "defenseUp"], ["haste", ally, "speedUp"],
    ["ceasefire", enemy, "attackDown"], ["armor_break", enemy, "defenseDown"], ["slow", enemy, "speedDown"],
  ] as const) {
    for (const group of [false, true]) {
      const abilityId = `rage_${group ? "group_" : ""}${skill}`;
      const initial = structuredClone(createFiveVFiveScenario("balanced", "pvp").initialState);
      const caster = initial.units[hero]!;
      if (caster.kind !== "hero") throw new Error("Expected a hero");
      caster.abilityIds = [...caster.abilityIds ?? [], abilityId];
      caster.equipmentRageAbilityIds = [abilityId];
      caster.combatItemSlots = [{ itemId: "snake_gall_wine", quantity: 1, quality: 10 }];
      let { state } = play(initial, [[hero, "useItem", hero, { itemSlot: 0 }]]);
      ({ state } = play(state, [[hero, abilityId, group ? undefined : holder]]));
      for (let round = 0; round < 100; round += 1) ({ state } = play(state, []));
      expect(state.units[holder].statuses, abilityId).toContainEqual(expect.objectContaining({ statusId, sourceSkillId: abilityId }));
      expect(getAbility(abilityId).description).toContain("持续到战斗结束");
    }
  }
});

describe("defend and protect", () => {
  test("defending halves physical damage for the whole round, even from a faster attacker, and leaves spells alone", () => {
    const taken = (defends: boolean) => {
      const state = scenario(units => { sturdy(units[hero]); units[hero].baseStats.speed = 1; units[hero].rage = 0; });
      const { events, units } = play(state, [[enemy, "basicAttack", hero], [mage, "sect_mowang_shan_eruption_ember_lance", hero],
        ...(defends ? [[hero, "defend"] as Order] : [])]);
      const hit = (sourceId: string) => events("DamageApplied", { sourceId, targetId: hero })[0].amount;
      return { physical: hit(enemy), magic: hit(mage), order: events("ActionStarted").map(event => event.actorId), rage: units[hero].rage };
    };
    const open = taken(false), guarded = taken(true);
    expect(open.physical).toBeGreaterThan(100);
    expect(Math.abs(guarded.physical - open.physical / 2)).toBeLessThanOrEqual(1);
    expect(guarded.magic).toBe(open.magic);
    expect(guarded.order[0]).toBe(hero);
    expect(guarded.rage).toBeGreaterThan(0);
  });

  test("block value comes off each physical hit after the crit, by half while defending, and ignores spells", () => {
    const taken = (block: number, critical: boolean, defends = false) => {
      const state = scenario(units => {
        sturdy(units[hero]);
        units[hero].baseStats.physicalBlock = block;
        units[enemy].baseStats.physicalCriticalChanceBps = critical ? 10_000 : 0;
      });
      const { events } = play(state, [[enemy, "basicAttack", hero], [mage, "sect_mowang_shan_eruption_ember_lance", hero],
        ...(defends ? [[hero, "defend"] as Order] : [])]);
      return [enemy, mage].map(sourceId => events("DamageApplied", { sourceId, targetId: hero })[0].amount as number);
    };
    const lost = (block: number, critical: boolean, defends?: boolean) => {
      const plain = taken(0, critical, defends), blocked = taken(block, critical, defends);
      return plain.map((amount, index) => amount - blocked[index]);
    };
    expect(lost(50, false)).toEqual([50, 0]);
    expect(lost(50, true)).toEqual([50, 0]);
    expect(lost(50, false, true)).toEqual([25, 0]);
    expect(taken(100_000, false)[0]).toBe(1);
  });

  test("a protector takes 80% of the hit, once per command, and nothing when the attack is dodged", () => {
    const state = scenario(units => { sturdy(units[hero]); sturdy(units[ally]); });
    const attack: Order = [enemy, "basicAttack", ally];
    const full = play(state, [attack]).events("DamageApplied", { targetId: ally })[0].amount;
    const shared = play(state, [[hero, "protect", ally], attack]);
    const share = Math.floor(full * 0.8);
    expect(shared.events("DamageApplied", { trigger: "protect" }).map(event => [event.targetId, event.amount])).toEqual([[hero, share]]);
    expect(shared.events("DamageApplied", { targetId: ally })[0].amount).toBe(full - share);
    expect(shared.events("ChanceRolled", { checkId: "auto-protect" })).toEqual([]);

    const dodged = play(state, [[hero, "protect", ally], attack], { "physical-evasion": 0 });
    expect(dodged.events("TargetRedirected")).toEqual([]);
    expect(dodged.events("DamageApplied")).toEqual([]);

    const twice = play(state, [[hero, "protect", ally], attack, ["enemy-seal", "basicAttack", ally]]);
    expect(twice.events("DamageApplied", { trigger: "protect" })).toHaveLength(1);
  });

  test("friends step in by themselves more often the closer they are and the more HP the target has lost", () => {
    const chance = (friendship: number, hpShare: number) => {
      const state = scenario(units => {
        sturdy(units[hero]); sturdy(units[ally]);
        units[ally].hp = 50_000 * hpShare;
        units[ally].friendships = { [hero]: friendship };
      });
      const { events } = play(state, [[enemy, "basicAttack", ally]], { "auto-protect": 0 });
      const hit = events("DamageApplied", { targetId: ally })[0].amount + (events("DamageApplied", { trigger: "auto-protect" })[0]?.amount ?? 0);
      return { bps: events("ChanceRolled", { checkId: "auto-protect" })[0]?.probabilityBps, hit,
        protector: events("DamageApplied", { trigger: "auto-protect" })[0]?.targetId };
    };
    const { bps, hit, protector } = chance(10_000, 0.5);
    expect(protector).toBe(hero);
    // 40% at friendship 10,000, times the share of HP missing after the unprotected hit.
    expect(bps).toBe(Math.floor(4_000 * (10_000 - Math.floor((25_000 - hit) * 10_000 / 50_000)) / 10_000));
    expect(chance(1_000, 0.5).bps).toBeLessThan(bps);
    expect(chance(10_000, 1).bps).toBeLessThan(bps);
    expect(chance(0, 0.5).bps).toBeUndefined();
  });

  test("a basic attack on a friend deals a tenth", () => {
    const hit = play(scenario(), [[hero, "basicAttack", ally]]).events("DamageApplied", { sourceId: hero, targetId: ally })[0];
    const normal = Math.floor((hit.attackerPower - hit.defenderGuard) * 1.1); // Top variance roll: +10%.
    expect(hit.amount).toBe(Math.floor(normal / 10));
  });
});

describe("skills", () => {
  test("after Sky Hunt the caster is fatigued: it may protect but not attack", () => {
    const hunt = "sect_wanshou_ling_cleave_sky_hunt";
    let state = scenario(units => { teach(units[hero], "sect_wanshou_ling_cleave_predator_roar"); teach(units[hero], hunt); sturdy(units[enemy]); sturdy(units[hero]); });
    // Without beast form the first cast transforms the caster instead.
    for (let cast = 0; cast < 3 && !state.units[hero].statuses.some((status: any) => status.statusId === "fatigued"); cast++) {
      state = play(state, [[hero, hunt, enemy]]).state;
    }
    expect(state.units[hero].statuses).toContainEqual(expect.objectContaining({ statusId: "fatigued" }));
    expect(play(state, [[hero, "protect", ally]]).events("ActionStarted", { actorId: hero, abilityId: "protect" })).toHaveLength(1);
    expect(play(state, [[hero, "basicAttack", enemy]]).events("ActionSkipped", { actorId: hero, reason: "fatigued" })).toHaveLength(1);
  });

  test("signature summon skills leave their marks, and the purple gourd works once after Sword Mountains", () => {
    const cast = (abilityId: string) => play(scenario(units => { teach(units[pet], abilityId); units[pet].mp = 5_000; units[pet].baseStats.maxMp = 5_000;
      sturdy(units[enemyPet]); units[pet].abilityIds.push("summon_purple_gourd"); }), [[pet, abilityId, enemyPet]]);
    const swords = cast("summon_sword_mountains");
    expect(swords.events("StatusApplied", { targetId: pet })).toContainEqual(expect.objectContaining({ statusId: "purpleGourd" }));
    const gourd = play(swords.state, [[pet, "summon_purple_gourd", enemyPet]]);
    expect(gourd.events("DamageApplied", { sourceId: pet, targetId: enemyPet })).toHaveLength(1);
    expect(gourd.units[pet].statuses.some((status: any) => status.statusId === "purpleGourd")).toBe(false);
    expect(play(gourd.state, [[pet, "summon_purple_gourd", enemyPet]]).events("DamageApplied", { sourceId: pet })).toEqual([]);

    expect(cast("summon_stone_shatter").events("StatusApplied", { targetId: pet })).toContainEqual(expect.objectContaining({ statusId: "rockSoul" }));
    expect(cast("summon_moonlight_judgment").events("StatusApplied", { targetId: enemyPet })).toContainEqual(expect.objectContaining({ statusId: "defenseDown" }));
    expect(cast("summon_meteor_arrows").events("DamageApplied", { sourceId: pet, targetId: enemyPet }).length).toBeGreaterThan(1);
  });

  test("Corpse Blast needs a ghost corpse, keeps it while the caster is sealed, then uses it up", () => {
    const blast = "sect_youming_difu_spirit_link_corpse_blast";
    const order = [{ actorId: hero, abilityId: blast, targetIds: [pet] }] as any;
    const living = scenario(units => teach(units[hero], blast));
    expect(() => validateOrders(living, "ours", order)).toThrow();

    const ghost = scenario(units => { teach(units[hero], blast); Object.assign(units[pet], { hp: 0, condition: "ghost", skillIds: ["ghost"], reviveRoundsRemaining: 5 }); });
    expect(() => validateOrders(ghost, "ours", order)).not.toThrow();
    const sealed = structuredClone(ghost);
    sealed.units[hero].statuses = [{ statusId: "sealed", sourceId: enemy, remainingRounds: 2 }];
    const blocked = play(sealed, [[hero, blast, pet]]);
    expect(blocked.events("ActionSkipped", { actorId: hero, reason: "sealed" })).toHaveLength(1);
    expect(blocked.units[pet].condition).toBe("ghost");
    expect(blocked.units[hero].mp).toBe(sealed.units[hero].mp);

    const exploded = play(ghost, [[hero, blast, pet]]);
    expect(exploded.units[pet].condition).toBe("exited");
    const hits = exploded.events("DamageApplied", { sourceId: hero });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every(event => event.amount > 0 && event.targetId.startsWith("enemy-"))).toBe(true);
  });

  test("Bull Surge moves 30 rage to the caster and burns the target at round end", () => {
    const surge = "soul_mowang_shan_bull-surge";
    const { events, units } = play(scenario(all => { teach(all[hero], surge); all[hero].rage = 0; all[enemy].rage = 100; sturdy(all[enemy]); }), [[hero, surge, enemy]]);
    expect(events("RageDrained", { targetId: enemy }).map(event => event.amount)).toEqual([30]);
    expect(events("RageGained", { targetId: hero })[0]).toMatchObject({ rageBefore: 0, rageAfter: 30 });
    expect(units[enemy].statuses).toContainEqual(expect.objectContaining({ statusId: "rageSuppressed" }));
    const cast = events("ActionStarted", { actorId: hero })[0].actionId;
    expect(events("DamageApplied", { targetId: enemy }).some(event => event.actionId !== cast && event.amount > 0)).toBe(true);
  });
});

describe("absorption", () => {
  test("a summon absorbs a hit of its own element as healing and is hurt by the others", () => {
    const struck = (skill: string) => play(scenario(units => {
      teach(units[pet], "summon_blaze");
      units[pet].mp = units[pet].baseStats.maxMp = 5_000;
      sturdy(units[enemyPet]);
      Object.assign(units[enemyPet], { hp: 25_000, skillIds: [skill] });
    }), [[pet, "summon_blaze", enemyPet]]);
    const fire = struck("mhxy-super-fire-absorption"), water = struck("mhxy-super-water-absorption");
    expect(fire.events("DamageAbsorbed", { targetId: enemyPet })[0]).toMatchObject({ element: "fire" });
    expect(fire.units[enemyPet].hp).toBeGreaterThan(25_000);
    expect(water.events("DamageAbsorbed")).toEqual([]);
    expect(water.units[enemyPet].hp).toBeLessThan(25_000);
  });
});

describe("target choice", () => {
  test("Thunder Swift hits the three fastest enemies whichever one is named, and drops a hidden one", () => {
    const targets = (hidden?: string) => {
      const state = scenario(units => {
        teach(units[pet], "summon_thunder_swift");
        units[pet].mp = units[pet].baseStats.maxMp = 1_000;
        const foes = Object.values<any>(units).filter(unit => unit.side === "enemy" && unit.kind !== "system").sort((a, b) => a.id.localeCompare(b.id));
        foes.forEach((unit, index) => { unit.baseStats.speed = 100 + index; });
        if (hidden) units[hidden].statuses.push({ id: "hidden", statusId: "stealthed", sourceId: hidden, remainingRounds: 3 });
      });
      const foes = Object.values<any>(state.units).filter(unit => unit.side === "enemy" && unit.kind !== "system");
      const { events } = play(state, [[pet, "summon_thunder_swift", hidden ?? enemy], ...foes.map(unit => [unit.id, "defend"] as Order)]);
      return { chosen: events("TargetsSelected", { actorId: pet })[0]?.targetIds.slice().sort(),
        fastest: foes.filter(unit => unit.id !== hidden).sort((a, b) => b.baseStats.speed - a.baseStats.speed).slice(0, 3).map(unit => unit.id).sort() };
    };
    const open = targets(), hidden = targets(enemyPet);
    expect(open.chosen).toEqual(open.fastest);
    expect(hidden.chosen).toEqual(hidden.fastest);
  });
});

describe("character traits and treasures", () => {
  const cast = (skill: string, characterId?: string) => play(scenario(units => {
    teach(units[hero], skill);
    Object.assign(units[hero], { characterId, characterTier: 5 });
    sturdy(units[enemy]);
  }), [[hero, skill, enemy]]);
  const rageSpent = ({ events }: ReturnType<typeof play>) => {
    const started = events("ActionStarted", { actorId: hero })[0];
    return started.rageBefore - started.rageAfter;
  };

  test("Wuhou at tier five drains 40% with Life Wound, up to 30 per level, for a quarter less rage", () => {
    const drained = (result: ReturnType<typeof play>) => result.events("DamageApplied", { targetId: enemy })[0].amount;
    const plain = cast("rage_life_wound"), wuhou = cast("rage_life_wound", "htz-2086");
    const { level } = plain.units[hero];
    expect(drained(plain)).toBe(Math.min(10_000, level * 15));
    expect(drained(wuhou)).toBe(Math.min(20_000, level * 30));
    expect([rageSpent(plain), rageSpent(wuhou)]).toEqual([40, 30]);
  });

  test("Dizang at tier five doubles Group Ceasefire for a quarter less rage", () => {
    const lowered = (result: ReturnType<typeof play>) => result.units[enemy].statuses.find((status: any) => status.statusId === "attackDown").amount;
    const plain = cast("rage_group_ceasefire"), dizang = cast("rage_group_ceasefire", "htz-2084");
    expect(lowered(plain)).toBe(Math.floor(plain.units[enemy].level * 0.75));
    expect(lowered(dizang)).toBe(Math.floor(plain.units[enemy].level * 1.5));
    expect([rageSpent(plain), rageSpent(dizang)]).toEqual([80, 60]);
  });

  test("the Nine Dragons cover follows a spell with passive magic damage", () => {
    const spell = "sect_mowang_shan_eruption_ember_lance";
    const follow = (ranks?: Record<number, number>) => play(scenario(units => {
      sturdy(units[enemy]);
      teach(units[hero], spell);
      if (ranks) units[hero].starTalentBattle = { ...units[hero].starTalentBattle, treasureRanks: ranks };
    }), [[hero, spell, enemy]], { "sect-status": 0 }).events("DamageApplied", { trigger: "treasure-follow-up" });
    expect(follow()).toEqual([]);
    expect(follow({ 22001: 5 })).toEqual([expect.objectContaining({ targetId: enemy, damageKind: "magic", damageOrigin: "passive" })]);
  });
});

describe("equipment sets, formations, war souls and medicine", () => {
  test("a passive set rolls only on its own sect's seals, costs no energy and adds its effect", () => {
    const seal = "sect_qixing_fangcun_curse_script_armor_break";
    const state = scenario(units => {
      teach(units[hero], seal);
      Object.assign(units[hero], { setLoadout: { setId: "native_4131", pieceCount: 5 }, setEnergy: 4 });
      sturdy(units[enemy]);
    });
    const rolls = { "set-trigger": 0 };
    expect(play(state, [[hero, "basicAttack", enemy]], rolls).events("ChanceRolled", { checkId: "set-trigger" })).toEqual([]);
    expect(play(state, [[hero, seal, enemy]]).events("SetTriggered")).toEqual([]);
    const cast = play(state, [[hero, seal, enemy]], rolls);
    const [triggered] = cast.events("SetTriggered", { sourceId: hero });
    expect(triggered).toMatchObject({ setId: "native_4131", energyCost: 0 });
    expect(triggered.energyAfter).toBe(triggered.energyBefore);
    expect(cast.events("ChanceRolled", { checkId: "set-trigger" }).map(event => event.targetId)).toEqual([enemy]);
  });

  test("a full-morale formation skill buffs the team, reveals the enemy and spends all morale", () => {
    const fire = (morale: number) => play(scenario((units, state) => {
      for (const unit of Object.values<any>(units)) if (unit.side === "ours") unit.teamModifiers = { ...unit.teamModifiers, formationId: "heaven", formationSkillLevel: 1 };
      state.formationMorale = { ours: morale, enemy: 0 };
    }), [[hero, "defend", undefined, { formationSkill: true }]]);
    expect(() => fire(FORMATION_MORALE_MAX - 1)).toThrow("士气不足");
    const fired = fire(FORMATION_MORALE_MAX);
    expect(fired.events("FormationSkillActivated")).toHaveLength(1);
    expect(fired.events("FormationMoraleChanged", { side: "ours" })[0]).toMatchObject({ before: FORMATION_MORALE_MAX, after: 0 });
    expect(fired.state.formationMorale.ours).toBeLessThan(FORMATION_MORALE_MAX);
    const reached = (statusId: string) => fired.events("StatusApplied", { statusId, sourceSkillId: "formation_skill_610" }).map(event => event.targetId).sort();
    const team = (side: string) => Object.values<any>(fired.units).filter(unit => unit.side === side && unit.kind !== "system").map(unit => unit.id).sort();
    expect(reached("formationSkill")).toEqual(team("ours"));
    expect(reached("transformationRevealed")).toEqual(team("enemy"));
  });

  test("the war soul body appears once HP falls below 30%, for ten energy", () => {
    const struck = (hp: number, energy = 10) => play(scenario(units => {
      sturdy(units[hero]);
      Object.assign(units[hero], { hp, spirit: { level: 1, trueBody: { tier: 1, attribute: "guard", amountBps: 2_000, rounds: 3 } }, skillEnergy: { war_soul_true_body: energy } });
    }), [[enemy, "basicAttack", hero]]).events("StatusApplied", { targetId: hero, statusId: "warSoulTrueBody" });
    expect(struck(50_000)).toEqual([]);
    expect(struck(15_000, 8)).toEqual([]);
    expect(struck(15_000)).toHaveLength(1);
  });

  test("a war soul body adds its strength to crit chance, crit resistance and seal hit", () => {
    const unitWith = (attribute: string) => {
      const state = scenario(units => { units[hero].statuses.push({ statusId: "warSoulTrueBody", sourceId: hero, remainingRounds: 3, attribute, amountBps: 3_700 } as any); });
      return Battle.fromState(state).getUnit(hero).effectiveStats() as any;
    };
    const plain = Battle.fromState(scenario()).getUnit(hero).effectiveStats() as any;
    const gained = (attribute: string, stat: string) => (unitWith(attribute)[stat] ?? 0) - (plain[stat] ?? 0);
    expect(gained("strength", "physicalCriticalChanceBps")).toBe(3_700);
    expect(gained("intellect", "magicCriticalChanceBps")).toBe(3_700);
    expect(gained("guard", "physicalCriticalResistanceBps")).toBe(3_700);
    expect(gained("guard", "magicCriticalResistanceBps")).toBe(3_700);
    expect(gained("agility", "sealHitBps")).toBe(3_700);
    // The guard body cuts spell crit chance (37% plus the sect's own 15%): the same roll crits without it and does not with it.
    const criticals = (guarded: boolean) => play(scenario(units => {
      sturdy(units[hero]);
      units[mage].baseStats.magicCriticalChanceBps = 3_700;
      if (guarded) units[hero].statuses.push({ statusId: "warSoulTrueBody", sourceId: hero, remainingRounds: 3, attribute: "guard", amountBps: 3_700 });
    }), [[mage, "sect_mowang_shan_eruption_ember_lance", hero]], { "spell-critical": 2_000 }).events("DamageApplied", { targetId: hero })[0].critical === true;
    expect([criticals(false), criticals(true)]).toEqual([true, false]);
  });

  test("when two heroes use a revival pill on one target, only the one that revives is spent", () => {
    const pill = { itemId: "nine_turn_revival_pill", quantity: 1, quality: 100 };
    const state = scenario(units => {
      Object.assign(units["ours-seal"], { hp: 0, rage: 0, condition: "downed" });
      for (const id of [hero, ally]) units[id].combatItemSlots = [{ ...pill }];
    });
    const fallen = "ours-seal";
    const { events, units } = play(state, [[hero, "useItem", fallen, { itemSlot: 0 }], [ally, "useItem", fallen, { itemSlot: 0 }]]);
    expect(units[fallen].condition).toBe("active");
    expect(events("HeroRevived", { targetId: fallen })).toHaveLength(1);
    expect(events("ConsumableUsed")).toHaveLength(1);
    expect([hero, ally].map(id => units[id].combatItemSlots[0]?.quantity ?? 0).sort()).toEqual([0, 1]);
  });
});

describe("Fantasy Westward Journey summons", () => {
  test("a three-star taotie evolves on a knockout, swallows its owner, and gives the owner back when it falls", () => {
    const state = scenario(units => {
      Object.assign(units[pet], { starBattle: { level: 3, nature: "vanguard" }, skillIds: ["natural-selection", "law-of-jungle"] });
      Object.assign(units[enemyPet], { hp: 1 });
    });
    const owner = state.units[pet].summonOwnerId;
    const kill = play(state, [[pet, "basicAttack", enemyPet]]);
    expect(kill.events("SummonEvolved", { targetId: pet, reason: "knockout" })).toEqual([expect.objectContaining({ stage: 1 })]);
    expect(kill.events("OwnerSwallowed", { sourceId: pet, targetId: owner })).toHaveLength(1);
    expect(kill.units[owner].untargetable).toBe(true);
    const weak = structuredClone(kill.state);
    weak.units[pet].hp = 1;
    weak.units[pet].statuses = [];
    const fall = play(weak, [[enemy, "basicAttack", pet]]);
    expect(fall.units[pet].condition).not.toBe("active");
    expect(fall.events("OwnerSwallowed", { released: true })).toEqual([expect.objectContaining({ sourceId: pet, targetId: owner })]);
    expect(fall.units[owner].untargetable ?? false).toBe(false);
  });
});

describe("monsters", () => {
  test("never gain rage from being hit and never spend MP", () => {
    const spell = "sect_mowang_shan_eruption_ember_lance";
    const state = scenario(units => { for (const id of [enemy, mage]) { sturdy(units[id]); units[id].mpLocked = true; } }, "pve");
    const { events, units } = play(state, [[hero, "basicAttack", enemy], [mage, spell, hero]]);
    expect(events("DamageApplied", { targetId: enemy })[0].amount).toBeGreaterThan(0);
    expect(events("RageGained", { targetId: enemy })).toEqual([]);
    const cast = events("ActionStarted", { actorId: mage, abilityId: spell })[0];
    expect(cast.mpAfter).toBe(cast.mpBefore);
    expect(units[mage].mp).toBe(units[mage].baseStats.maxMp);
  });

  test("a commoner clones itself once a round into free normal cells only, and fallen clones leave next round", () => {
    const commoner = "enemy-support";
    const onField = (units: any) => Object.values<any>(units).filter(unit => unit.side === "enemy" && unit.condition === "active");
    let state = scenario(units => {
      units[commoner].towerMechanics = ["commoner-clone"];
      for (const id of ["enemy-seal", mage, "enemy-magic-b"]) Object.assign(units[id], { hp: 0, condition: "exited", revivable: false });
    }, "pve");
    const opening = onField(state.units).length;
    expect(opening).toBeLessThan(10);
    const counts: number[] = [];
    for (let round = 0; round < 6; round++) { state = play(state, []).state; counts.push(onField(state.units).length); }
    expect(counts).toEqual(counts.map((_, index) => Math.min(10, opening + index + 1)));

    const clones = Object.values<any>(state.units).filter(unit => unit.cloneSourceId);
    expect(clones.every(unit => unit.cloneSourceId === commoner && !unit.towerMechanics?.includes("commoner-clone"))).toBe(true);
    for (const unit of clones) Object.assign(state.units[unit.id], { hp: 0, condition: "exited", revivable: false });
    const next = play(state, []);
    for (const unit of clones) expect(next.units[unit.id]).toBeUndefined();
  });

  test("a star boss shouts when its last ally falls, stays guarded until the warned ultimate, then loses the guard", () => {
    const boss = "enemy-physical", fallen = ["enemy-seal", "enemy-support", mage, "enemy-magic-b"];
    const state = scenario(units => {
      sturdy(units[boss]);
      Object.assign(units[boss], { isBoss: true, aiProfile: { bossScript: "yijie-shen" }, abilityIds: [...units[boss].abilityIds, "star_dixing_guiwei"] });
      for (const id of fallen) Object.assign(units[id], { hp: 0, condition: "exited" });
    }, "pve");
    const attack = { actorId: hero, abilityId: "basicAttack", targetIds: [boss] };
    // Commands for both sides: the monster planner decides when to shout and what to cast.
    const step = (from: any) => {
      const orders = [attack, ...planMonsterOrders(from, "enemy", 1).filter(order => order.actorId === boss)];
      const result = resolveRound(from, orders as any, { random: () => 9_999 } as any);
      return { state: result.nextState as any, events: result.events as any[], guarded: result.events
        .filter((event: any) => event.type === "DamageApplied" && event.targetId === boss && event.sourceId === hero)
        .map((event: any) => Boolean(event.reductionSources?.some((entry: any) => entry.source === "首领守护"))) };
    };
    const first = step(state);
    expect(first.events).toContainEqual(expect.objectContaining({ type: "BossShouted", unitId: boss, phaseId: "guiwei", abilityId: "star_dixing_guiwei" }));
    expect(first.guarded).toEqual([true]);
    const second = step(first.state);
    expect(second.events).toContainEqual(expect.objectContaining({ type: "ActionStarted", actorId: boss, abilityId: "star_dixing_guiwei" }));
    for (const id of fallen) expect(second.state.units[id]).toMatchObject({ condition: "active", hp: Math.floor(state.units[id].baseStats.maxHp / 2) });
    expect(step(second.state).guarded).toEqual([false]);
  });
});
