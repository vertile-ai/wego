import { expect, test } from "vitest";
import { Battle } from "wego-engine/rules/battle";
import { deriveBuildStats, heroBaseStatsForLevel, type EquipmentDefinition } from "wego-engine/rules/build";
import { withDivineWeaponPassives } from "wego-engine/rules/hero-panel";
import {
  DIVINE_REDEEM_COST, DIVINE_WEAPON_MAX_RANK, DIVINE_WEAPONS, divineRankBps, divineFightPoints, divineRankQuality, divineTemperCost,
  divineWeaponDefinition, divineWeaponPanelContribution, divineWeaponPassiveIds, divineWeaponRuntime, divineWeaponTraits,
} from "wego-engine/rules/divine-weapons";
import { buildEncounterEnemyUnits } from "wego-engine/rules/encounters";
import { getEquipmentPassive } from "wego-engine/rules/equipment-passives";
import { setMonsterAppearance } from "wego-engine/rules/npc-units";
import { applyDamage } from "wego-engine/rules/round/damage";
import { createEventCollector } from "wego-engine/rules/round/shared";
import { DEFAULT_COMBAT_RULES as rules } from "wego-engine/rules/rules";
import { createFiveVFiveScenario } from "wego-engine/rules/scenario";

// Divine weapon values are WEGO project settings; expectations below are worked out from that table by hand.

const hero = "ours-physical-a", mage = "ours-magic", enemy = "enemy-physical";

/** No chance roll succeeds; the given divine weapon is worn by both of our heroes used here. */
function hitOnce(divineWeaponId: string | undefined, request: Record<string, unknown>, patch: (units: any) => void = () => {}) {
  const state = structuredClone(createFiveVFiveScenario("balanced", "pvp").initialState) as any;
  for (const unit of Object.values<any>(state.units)) Object.assign(unit, { skillIds: unit.kind === "summon" ? [] : unit.skillIds, traits: [] });
  for (const id of [hero, mage]) {
    state.units[id].equipmentPassiveIds = withDivineWeaponPassives([], divineWeaponId);
    delete state.units[id].baseStats.healingReceivedBps;
    state.units[id].hp = 1;
  }
  patch(state.units);
  const battle = Battle.fromState(state);
  const log = createEventCollector(battle);
  applyDamage(battle, log, { actionId: "a", targetId: enemy, alwaysHits: true, ...request } as any, (() => 9_999) as any, rules);
  const events = log.events as any[];
  const damage = events.find(event => event.type === "DamageApplied" && event.targetId === enemy);
  const heal = events.find(event => event.type === "HealApplied" && event.targetId === request.sourceId);
  return { damage, heal };
}

test("drain: the hero heals 8% of the HP its physical damage removes; a skill's own drain replaces it", () => {
  const plain = hitOnce(undefined, { sourceId: hero, damageKind: "physical", basePower: 300 });
  expect(plain.heal).toBeUndefined();

  const drained = hitOnce("yinsha", { sourceId: hero, damageKind: "physical", basePower: 300 });
  const removed = drained.damage.hpBefore - drained.damage.hpAfter;
  expect(removed).toBeGreaterThan(0);
  // recovery = floor(HP removed x 800 / 10000)
  expect(drained.heal).toMatchObject({ amount: Math.floor(removed * 800 / 10_000), healSource: "lifesteal" });

  // A skill that carries its own 20% drain heals floor(HP removed x 2000 / 10000), with no 8% on top.
  const skill = hitOnce("yinsha", { sourceId: hero, damageKind: "physical", basePower: 300, sourceHealBps: 2_000 });
  const skillRemoved = skill.damage.hpBefore - skill.damage.hpAfter;
  expect(skill.heal.amount).toBe(Math.floor(skillRemoved * 2_000 / 10_000));

  // Spells never drain.
  expect(hitOnce("yinsha", { sourceId: mage, damageKind: "magic", basePower: 300 }).heal).toBeUndefined();
});

test("siphon: every magic weapon heals 4% of the HP its hero's spells remove, never from physical damage, ghosts or a skill's own drain", () => {
  const magicWeapons = DIVINE_WEAPONS.filter(weapon => weapon.role === "法术");
  expect(magicWeapons).toHaveLength(13);
  // 400 x 100% = 400 bps at rank 9, 400 x 60% = 240 at rank 1.
  for (const weapon of magicWeapons) {
    expect(divineWeaponRuntime(weapon)?.magicLifestealBps).toBe(400);
    expect(divineWeaponRuntime(weapon, 1)?.magicLifestealBps).toBe(240);
  }
  expect(divineWeaponTraits(magicWeapons[0]!, 1)[2]).toEqual({ label: "汲灵", text: "法术攻击实际扣除气血的2.4%转为自身气血" });

  const spell = { sourceId: mage, damageKind: "magic", basePower: 300 };
  expect(hitOnce(undefined, spell).heal).toBeUndefined();
  const { damage, heal } = hitOnce("xuanxiao", spell);
  const removed = damage.hpBefore - damage.hpAfter;
  expect(removed).toBeGreaterThan(0);
  expect(heal).toMatchObject({ amount: Math.floor(removed * 400 / 10_000), healSource: "lifesteal" });

  // A spell with its own 20% drain heals 20%, with no 4% on top.
  const skill = hitOnce("xuanxiao", { ...spell, sourceHealBps: 2_000 });
  expect(skill.heal.amount).toBe(Math.floor((skill.damage.hpBefore - skill.damage.hpAfter) * 2_000 / 10_000));
  expect(hitOnce("xuanxiao", { sourceId: hero, damageKind: "physical", basePower: 300 }).heal).toBeUndefined();
  // Ghost creatures cannot be drained.
  const ghost = hitOnce("xuanxiao", spell, units => { units[enemy].kind = "summon"; units[enemy].skillIds = ["ghost"]; });
  expect(ghost.damage.hpBefore).toBeGreaterThan(ghost.damage.hpAfter);
  expect(ghost.heal).toBeUndefined();
});

test("magic and element traits raise the magic damage result: 5% for every spell, another 5% for the matching element", () => {
  const stages = (divineWeaponId: string | undefined, request: Record<string, unknown>) =>
    hitOnce(divineWeaponId, { sourceId: mage, damageKind: "magic", basePower: 300, ...request }).damage.damageStages;
  const bonus = (divineWeaponId: string, request: Record<string, unknown>) =>
    stages(divineWeaponId, request).skillResultBonusBps - stages(undefined, request).skillResultBonusBps;

  // Xuanxiao (magic + thunder): an element-less spell +500, a thunder spell 500 + 500 = 1000, a fire spell +500.
  expect(bonus("xuanxiao", {})).toBe(500);
  expect(bonus("xuanxiao", { element: "thunder" })).toBe(1_000);
  expect(bonus("xuanxiao", { element: "fire" })).toBe(500);
  // Fire, water and earth: one weapon each, 500 + 500 on its own element.
  expect(bonus("fenxiao", { element: "fire" })).toBe(1_000);
  expect(bonus("canglang", { element: "water" })).toBe(1_000);
  expect(bonus("kunyuan", { element: "earth" })).toBe(1_000);
  // The bonus is a result share: skillResult = floor(cultivation stage x (10000 + bonus) / 10000).
  const thunder = stages("xuanxiao", { element: "thunder" });
  expect(thunder.skillResult).toBe(Math.floor(thunder.cultivation * (10_000 + thunder.skillResultBonusBps) / 10_000));
  // Physical damage gets nothing from them.
  const physical = (id: string | undefined) => hitOnce(id, { sourceId: hero, damageKind: "physical", basePower: 300 }).damage.damageStages;
  expect(physical("xuanxiao").skillResultBonusBps).toBe(physical(undefined).skillResultBonusBps);
});

test("panel traits fold into the hero panel; speed and HP percentages add to the equipment ones on the same base", () => {
  const boots: EquipmentDefinition = { id: "test-boots", slot: "boots", requiredLevel: 0, statModifiers: {}, passiveIds: ["swiftness"] };
  const armor: EquipmentDefinition = { id: "test-armor", slot: "armor", requiredLevel: 0, statModifiers: {}, passiveIds: ["vitality"] };
  const panel = (divineWeaponId?: string, equipment: EquipmentDefinition[] = []) =>
    deriveBuildStats({ level: 100, baseStats: heroBaseStatsForLevel(100), attributePoints: {}, equipment, divineWeaponId }) as any;
  // Level 100 with no free points: each of the five attributes is 20 + 100 = 120 points.
  // speed = 120 x (0.1 + 0.1 + 0.1 + 0.7) = 120; max HP = 120 x 5 = 600.
  const bare = panel();
  expect([bare.speed, bare.maxHp]).toEqual([120, 600]);

  // Guanhong (speed + seal): floor(120 x 1.03) = 123; seal hit 0 + 300.
  expect(panel("guanhong")).toMatchObject({ speed: 123, sealHitBps: 300 });
  // With swiftness boots the percentages add: floor(120 x (1 + 0.03 + 0.03)) = 127.
  expect(panel("guanhong", [boots]).speed).toBe(127);
  // Fuyue (seal + resist): seal resistance 0 + 400.
  expect(panel("fuyue")).toMatchObject({ sealHitBps: 300, sealResistanceBps: 400 });
  // Jinghong (speed + dodge): physical and magic dodge rate 0 + 300 each.
  expect(panel("jinghong")).toMatchObject({ speed: 123, physicalDodgeRateBps: 300, magicDodgeRateBps: 300 });
  // Zhanyue (pierce + crit): defense ignore 0 + 400; physical crit 500 built in + 400 = 900.
  expect(panel("zhanyue")).toMatchObject({ physicalDefenseIgnoreBps: 400, physicalCriticalChanceBps: 900 });
  // Liefeng (crit + frenzy): berserk chance 500 built in + 500 = 1000.
  expect(panel("liefeng")).toMatchObject({ physicalCriticalChanceBps: 900, berserkChanceBps: 1_000 });
  // Pojun (pierce + hit): physical hit rate zero point 10000 + 400 = 10400.
  expect(panel("pojun")).toMatchObject({ physicalDefenseIgnoreBps: 400, physicalHitRateBps: 10_400 });
  // Canglong (heal + ward): healing power 0 + 600, healing received 0 + 600.
  expect(panel("canglong")).toMatchObject({ healingPowerBps: 600, healingReceivedBps: 600 });
  // Fusang (heal + life): max HP floor(600 x 1.04) = 624; with vitality armor floor(600 x (1 + 0.04 + 0.05)) = 654.
  expect(panel("fusang")).toMatchObject({ healingPowerBps: 600, maxHp: 624 });
  expect(panel("fusang", [armor]).maxHp).toBe(654);
});

test("ranks: strength 60% at rank 1 up 5% a rank, temper and redeem costs, tale points and quality follow the project table", () => {
  expect(Array.from({ length: DIVINE_WEAPON_MAX_RANK }, (_, index) => divineRankBps(index + 1))).toEqual([6_000, 6_500, 7_000, 7_500, 8_000, 8_500, 9_000, 9_500, 10_000]);
  const costs = Array.from({ length: DIVINE_WEAPON_MAX_RANK }, (_, index) => divineTemperCost(index + 1));
  expect(costs).toEqual([200, 300, 500, 600, 700, 900, 1_000, 1_200, undefined]);
  // Rank 1 to rank 9 is 5400 points; with the 600 redeem, 6000.
  expect(costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0) + DIVINE_REDEEM_COST).toBe(6_000);
  expect([1, 2, 3, 4, 5, 6].map(star => divineFightPoints(star, false))).toEqual([20, 32, 50, 80, 125, 200]);
  expect([1, 2, 3, 4, 5, 6].map(star => divineFightPoints(star, true))).toEqual([40, 64, 100, 160, 250, 400]);
  expect([1, 3, 4, 6, 7, 9].map(divineRankQuality)).toEqual(["精良", "精良", "史诗", "史诗", "传说", "传说"]);
});

test("ranks scale every trait value to whole bps: text, panel, runtime and one passive per weapon and rank", () => {
  const yinsha = divineWeaponDefinition("yinsha")!;
  // Drain 800 x 60% = 480 (4.8%), x 75% = 600 (6%), x 100% = 800 (8%).
  expect(divineWeaponTraits(yinsha, 1)[0]).toEqual({ label: "饮血", text: "物理攻击实际扣除气血的4.8%转为自身气血" });
  expect(divineWeaponTraits(yinsha, 4)[0]!.text).toContain("6%");
  expect(divineWeaponTraits(yinsha)[0]!.text).toContain("8%");
  expect(divineWeaponRuntime(yinsha, 1)).toEqual({ physicalLifestealBps: 480 });
  // The fire trait was renamed 炽焰 (the nascent spirit already has a 焚天).
  expect(divineWeaponTraits(divineWeaponDefinition("fenxiao")!, 2)[1]).toEqual({ label: "炽焰", text: "火系法术伤害再提高3.25%" });
  // Guanhong rank 2: speed 300 x 65% = 195 bps, seal hit 195.
  expect(divineWeaponPanelContribution("guanhong", 2)).toEqual({ stats: { sealHitBps: 195 }, multipliersBps: { speed: 195 } });
  for (const weapon of DIVINE_WEAPONS) {
    for (let rank = 1; rank <= DIVINE_WEAPON_MAX_RANK; rank += 1) {
      const panel = divineWeaponPanelContribution(weapon.id, rank);
      for (const value of [...Object.values(panel.stats), ...Object.values(panel.multipliersBps)]) expect(Number.isInteger(value)).toBe(true);
      const ids = divineWeaponPassiveIds(weapon.id, rank);
      if (!ids.length) continue;
      expect(ids).toEqual([`divine_${weapon.id}_${rank}`]);
      expect(getEquipmentPassive(ids[0]!)?.runtime).toBeTruthy();
    }
  }
  // Without a rank the engine uses rank 9.
  expect(divineWeaponPassiveIds("yinsha")).toEqual(["divine_yinsha_9"]);
  expect(getEquipmentPassive("divine_yinsha_1")!.runtime).toEqual({ divinePhysicalLifestealBps: 480 });
});

test("rank 1 drain heals 4.8% of the HP removed in battle", () => {
  const state = structuredClone(createFiveVFiveScenario("balanced", "pvp").initialState) as any;
  for (const unit of Object.values<any>(state.units)) Object.assign(unit, { skillIds: unit.kind === "summon" ? [] : unit.skillIds, traits: [] });
  state.units[hero].equipmentPassiveIds = withDivineWeaponPassives([], "yinsha", 1);
  delete state.units[hero].baseStats.healingReceivedBps;
  state.units[hero].hp = 1;
  const battle = Battle.fromState(state);
  const log = createEventCollector(battle);
  applyDamage(battle, log, { actionId: "a", targetId: enemy, alwaysHits: true, sourceId: hero, damageKind: "physical", basePower: 300 } as any, (() => 9_999) as any, rules);
  const events = log.events as any[];
  const damage = events.find(event => event.type === "DamageApplied" && event.targetId === enemy);
  const heal = events.find(event => event.type === "HealApplied" && event.targetId === hero);
  expect(heal.amount).toBe(Math.floor((damage.hpBefore - damage.hpAfter) * 480 / 10_000));
});

test("a story leader can hold a named weapon look; followers keep theirs and the leader drops the light-weapon flag", () => {
  setMonsterAppearance(() => ({ nativeWeaponAppearanceId: "host-light", nativeAdorned: true }));
  try {
    const units = buildEncounterEnemyUnits({ level: 100, tier: 30, label: "器灵", modelIds: ["htz-0121", "1040"], leaderWeaponAppearanceId: "wego-divine-guanhong" }) as any[];
    const heroes = units.filter(unit => unit.kind === "hero");
    const leader = heroes.find(unit => unit.isBoss);
    expect(leader).toMatchObject({ nativeWeaponAppearanceId: "wego-divine-guanhong" });
    expect(leader.nativeAdorned).toBeUndefined();
    expect(heroes.filter(unit => unit !== leader).every(unit => unit.nativeWeaponAppearanceId === "host-light" && unit.nativeAdorned)).toBe(true);
  } finally {
    setMonsterAppearance(() => ({}));
  }
});
