import { describe, expect, test } from "vitest";
import { createScriptedUint32Source } from "wego-engine/battle/probability";
import { deriveBuildStats, freeAttributePointsAtLevel, heroBaseStatsForLevel, type EquipmentDefinition } from "wego-engine/rules/build";
import { equipmentGemModifiers, gemCap, inlayLevelOneGems, type EquipmentGem, type GemKind } from "wego-engine/rules/equipment-gems";
import { forgeEquipment, laterPassiveChanceBps, type EquipmentForgeRequest } from "wego-engine/rules/forge";
import { heroCombatStats } from "wego-engine/rules/hero-panel";
import { sectPassiveStats } from "wego-engine/rules/sect-passives";
import { persistentSetAttributePoints } from "wego-engine/rules/sets";
import { summonGrowthTiers } from "wego-engine/rules/summon-growth";
import { feedSummonYuanxiao, washSummon } from "wego-engine/rules/summon-progression";
import { calculateSummonPanel, summonAttributesAtLevel } from "wego-engine/rules/summon-rules";
import { transformationStatModifiers } from "wego-engine/rules/transformation-cards";
import {
  cultivationExperienceAfterPills, cultivationExperienceForNextLevel, cultivationMaximumLevelForPlayerLevel,
  cultivationProgressFromExperience, totalCultivationExperience,
} from "wego-engine/rules/world/cultivation";
import { characterExperienceForNextLevel } from "wego-engine/rules/world/experience-curve";

/** Expected values are worked out by hand from the documented formulas, never copied from a run. */

const ranks = (kind: GemKind, count: number): EquipmentGem[] => Array.from({ length: count }, (_, index) => ({ kind, rank: index + 1 }));

describe("character", () => {
  test("stat sets add attribute points by hero level and piece count", () => {
    const points = (level: number) => ([3, 4, 5] as const).map(pieces => persistentSetAttributePoints(level, pieces));
    // Level 120, five pieces: floor(120 / 15) + floor(28.8) = 36.
    expect([points(100), points(120)]).toEqual([[16, 23, 30], [19, 28, 36]]);
  });

  test("stat set points go in before body strengthening", () => {
    const maxHp = (setId?: string) => heroCombatStats({
      level: 120, role: "physical", equipment: [], attributePoints: {}, supportSkills: { body_strengthening: 100 },
      sectSkillLevels: [], starTalentResonanceStats: {}, now: 0,
      ...(setId === undefined ? {} : { setLoadout: { setId, pieceCount: 5 } }),
    }).maxHp;
    // 140 vitality is 700 HP, doubled to 1400; 36 more points are 180 HP, doubled to 360.
    expect([maxHp(), maxHp("azure_dragon"), maxHp("black_tortoise")]).toEqual([1_400, 1_760, 1_400]);
  });

  test("HP percentages add together on base HP, and a card's HP percentage counts base HP only", () => {
    const armor = { id: "a", slot: "armor", requiredLevel: 100, statModifiers: {}, passiveIds: ["vitality"] } as EquipmentDefinition;
    const stats = heroCombatStats({
      level: 120, role: "physical", equipment: [armor], attributePoints: {}, supportSkills: { body_strengthening: 100 },
      sectSkillLevels: [], starTalentResonanceStats: {}, now: 0,
    });
    // 700 base HP; body strengthening 100% plus the "strong" passive 5% is 205%, not 2 x 1.05.
    expect(stats).toMatchObject({ baseMaxHp: 700, maxHp: 1_435 });
    // A 15% card adds 15% of 700.
    expect(transformationStatModifiers({ statModifiers: {}, statPercentBps: { maxHp: 1_500 } }, stats).maxHp).toBe(105);
  });

  const panel = (equipment: EquipmentDefinition[] = []) => deriveBuildStats({
    level: 100, baseStats: heroBaseStatsForLevel(100), attributePoints: { strength: 500 }, equipment,
  });

  test("a level 100 character with all points in strength has the documented panel", () => {
    expect(freeAttributePointsAtLevel(100)).toBe(500);
    // 120 in every attribute from birth and levels, plus 500 strength.
    expect(panel()).toMatchObject({ maxHp: 600, maxMp: 800, physicalAttack: 464, physicalDefense: 180, magicAttack: 356,
      magicDefense: 356, speed: 170, physicalHit: 1_270, physicalDodge: 130 });
  });

  test("sect skills add 20 hit and 20 dodge per level in every sect", () => {
    for (const sect of ["wuming_gu", "qixing_fangcun"]) {
      expect(sectPassiveStats(sect, Array(7).fill(129))).toMatchObject({ physicalHit: 2_580, physicalDodge: 2_580 });
    }
  });

  test("weapon attack and its gems count once, and a quarter of them goes to spell attack", () => {
    const weapon = { id: "w", slot: "weapon", requiredLevel: 100, statModifiers: { physicalAttack: 400 }, gems: ranks("sun", 2) } as EquipmentDefinition;
    expect(panel([weapon])).toMatchObject({ physicalAttack: 880, magicAttack: 460, maxHp: 600 });
  });

  test("the next level costs 1.6 L^2 (3L + 10) / 6.5, at least 50", () => {
    expect([0, 119, 159].map(characterExperienceForNextLevel)).toEqual([50, 1_279_283, 0]);
  });
});

describe("gems", () => {
  const value = (kind: GemKind, count: number, passives: string[] = []) => equipmentGemModifiers(ranks(kind, count), 100, passives)[0];

  test("every rank adds its value, and ranks past twelve add more", () => {
    expect(value("sun", 3)).toEqual({ physicalAttack: 24 });
    expect(value("mystery", 2)).toEqual({ maxMp: 200 });
    expect(value("sun", 14)).toEqual({ physicalAttack: 136 }); // 12 x 8, then 2 x 8 and 3 x 8
    expect(value("sun", 10, ["gem_growth"])).toEqual({ physicalAttack: 96 });
    expect(value("black", 10, ["gem_growth"])).toEqual({ speed: 80 });
  });

  test("the cap follows equipment level", () => {
    expect([gemCap(0), gemCap(100), gemCap(150), gemCap(100, ["socket_craft"])]).toEqual([1, 11, 12, 13]);
  });

  test("level-one gems fill ranks of 1, 2, 4 and 6, and nothing past the cap is spent", () => {
    const filled = inlayLevelOneGems({ slot: "weapon", requiredLevel: 100 }, "sun", 10);
    expect(filled).toEqual({ gems: ranks("sun", 3), gemProgress: { kind: "sun", count: 3 }, spent: 10 });
    expect(inlayLevelOneGems({ slot: "weapon", requiredLevel: 10 }, "sun", 10)).toEqual({ gems: ranks("sun", 2), spent: 3 });
    expect(() => inlayLevelOneGems({ slot: "boots", requiredLevel: 100 }, "sun", 1)).toThrow();
  });
});

describe("forging", () => {
  const request = (patch: Partial<EquipmentForgeRequest> = {}): EquipmentForgeRequest => ({
    baseEquipment: { id: "w", slot: "weapon", requiredLevel: 100, statModifiers: {} } as EquipmentDefinition,
    profile: { rageAbilityChanceBps: 1_000, firstPassiveChanceBps: 2_000, secondPassiveChanceBps: 500, thirdPassiveChanceBps: 400,
      laterPassiveDecayBps: 5_000, affixChanceBps: 0 },
    passivePool: [{ value: "a", weight: 1 }, { value: "b", weight: 3 }, { value: "c", weight: 1 }], passiveConflicts: { b: ["c"] },
    rageAbilityPool: [{ value: "r", weight: 1 }], affixGradePool: [], affixPool: [], ...patch,
  });
  const forge = (rolls: number[], patch?: Partial<EquipmentForgeRequest>) => {
    const { passiveIds, rageAbilityId } = forgeEquipment(request(patch), createScriptedUint32Source(rolls)).equipment;
    return { passiveIds, rageAbilityId };
  };

  test("each extra is won below its chance and lost at it", () => {
    expect(forge([1_000, 2_000, 0])).toEqual({ passiveIds: [], rageAbilityId: undefined });
    expect(forge([999, 0, 1_999, 0, 500, 0])).toEqual({ passiveIds: ["a"], rageAbilityId: "r" });
  });

  test("weights pick the passive, and a conflicting one is no longer offered", () => {
    // "b" owns rolls 1 to 3 of 5; after it only "a" is left, then the pool is empty.
    expect(forge([9_999, 0, 3, 0, 0, 0]).passiveIds).toEqual(["b", "a"]);
  });

  test("a passive charm guarantees one, and later passives halve in chance", () => {
    expect(forge([9_999, 0, 9_999, 0], { charm: "passive" }).passiveIds).toEqual(["a"]);
    expect([3, 4, 5].map(number => laterPassiveChanceBps(request().profile, number))).toEqual([400, 200, 100]);
  });
});

describe("summons", () => {
  test("a level 100 strength summon has the documented panel", () => {
    const attributePoints = summonAttributesAtLevel(100, { strength: 550, constitution: 0, endurance: 0, agility: 0, magic: 0 });
    const aptitudes = { attack: 1_000, defense: 1_000, health: 1_000, magic: 1_000, speed: 1_000 };
    expect(calculateSummonPanel({ level: 100, growth: 1.2, aptitudes, attributePoints }))
      .toEqual({ hp: 1_509, mp: 2_460, attack: 1_204, defense: 402, spirit: 499, speed: 193, hit: 3_750, dodge: 2_320 });
  });

  const wash = (rolls: { aptitude?: number; growth?: number; count?: number }) => washSummon({
    innateSkillIds: ["i1", "i2"], skillIds: ["a", "b", "c"], aptitudes: { attack: 1_200, defense: 1_200, speed: 1_200 },
    growthTiers: summonGrowthTiers(105),
  }, createScriptedUint32Source([...Array(3).fill(rolls.aptitude ?? 0), rolls.growth ?? 0, rolls.count ?? 0,
    // Zeros pick the first skill left; the last roll misses the 5% variant chance.
    ...Array(rolls.count === undefined || rolls.count < 8 ? 0 : rolls.count < 12 ? 1 : rolls.count < 14 ? 2 : 3).fill(0), 500]));

  test("washing gives each growth tier of the level band an equal share", () => {
    expect([0, 1, 2, 3, 4].map(growth => wash({ growth }).growth)).toEqual([1.215, 1.227, 1.24, 1.252, 1.264]);
  });

  test("washing keeps aptitudes within 120 and weighs skill counts 8, 4, 2 and 1", () => {
    expect([0, 240].map(aptitude => wash({ aptitude }).aptitudes.attack)).toEqual([1_080, 1_320]);
    const counts = Array.from({ length: 15 }, (_, count) => wash({ count }).skillIds.length);
    expect([2, 3, 4, 5].map(size => counts.filter(count => count === size).length)).toEqual([8, 4, 2, 1]);
    expect(wash({ count: 14 })).toMatchObject({ skillIds: ["i1", "i2", "a", "b", "c"], isVariant: false });
  });

  test("feeding gains less as the aptitude rises", () => {
    const gain = (currentAptitude: number, roll: number) =>
      feedSummonYuanxiao({ aptitude: "attack", currentAptitude, usedCount: 0 }, createScriptedUint32Source([roll])).increase;
    expect([gain(1_099, 0), gain(1_099, 35), gain(1_200, 0), gain(1_300, 0), gain(1_399, 0), gain(1_400, 0)]).toEqual([5, 40, 25, 18, 8, 5]);
  });
});

describe("cultivation", () => {
  test("levels cost 150, 210, 290, 390 and 37200 in total for twenty", () => {
    expect([0, 1, 2, 3].map(cultivationExperienceForNextLevel)).toEqual([150, 210, 290, 390]);
    expect(totalCultivationExperience(cultivationExperienceForNextLevel, 20)).toBe(37_200);
    expect(cultivationProgressFromExperience(400, cultivationExperienceForNextLevel)).toMatchObject({ level: 2, experienceIntoLevel: 40 });
  });

  test("the cap rises every five levels from 20, and pills stop at it", () => {
    expect([20, 24, 25, 100, 159, 200].map(cultivationMaximumLevelForPlayerLevel)).toEqual([0, 0, 1, 16, 27, 30]);
    const use = (pills: number) => cultivationExperienceAfterPills(0, pills, 3, cultivationExperienceForNextLevel);
    expect([use(4), use(5)]).toEqual([600, 650]); // three levels need 650
    expect(() => use(6)).toThrow();
  });
});
