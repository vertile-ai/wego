import type { PlayerRealm } from "./experience-curve";
import { NATIVE_WILD_SPECIES } from "../native-wild-species";
import { MHXY_WILD_SPECIES } from "../mhxy-wild-species";
import { equipmentCatalog, highestEquipmentLevelForLevel } from "../equipment-catalog";
import type { EquipmentDefinition } from "../build";
import type { SummonAptitudeRanges } from "../summon-rules";
import type { SummonSkillId } from "../summon-skill-catalog";
import { CELESTIAL_GENERAL_LEVEL, CELESTIAL_GENERAL_NATIVE_SKILLS } from "../celestial-general";

/** Monster count range (inclusive) for wild battles by number of fielded heroes, index is hero count minus one; shared by hidden encounters and the visible Fengyao and Xiangyao encounters. */
const WILD_ENEMY_COUNT_BY_PARTY: ReadonlyArray<readonly [number, number]> = [[1, 3], [3, 4], [4, 6], [6, 8], [7, 10]];

export function rollWildEnemyCount(partySize: number, random: () => number): number {
  const [minimum, maximum] = WILD_ENEMY_COUNT_BY_PARTY[Math.min(Math.max(partySize, 1), WILD_ENEMY_COUNT_BY_PARTY.length) - 1]!;
  return minimum + Math.floor(random() * (maximum - minimum + 1));
}

export interface WildSpecies {
  id: string;
  name: string;
  modelId: string;
  carryLevel: number;
  /** Carry realm: summons on an ascended tier require the player to be ascended (tribulation passed also counts); non-ascended tiers of the same carry level leave it empty. */
  requiredRealm?: PlayerRealm;
  role?: "spell";
  skillIds: readonly SummonSkillId[];
  guaranteedSkillIds?: readonly SummonSkillId[];
  variantSkillIds?: readonly SummonSkillId[];
  /** When omitted, the generic wild aptitudes apply: normal 1300, variant 1404. */
  aptitudes?: { normal: WildSpeciesAptitudes; variant: WildSpeciesAptitudes };
  aptitudeRanges?: { normal: SummonAptitudeRanges; variant?: SummonAptitudeRanges };
}

export interface WildSpeciesAptitudes {
  attack: number;
  defense: number;
  health: number;
  magic: number;
  speed: number;
}

/** Monster species are grouped into bay, forest, mountain road, demon realm and graveyard. */
export const WILD_SPECIES: Record<string, WildSpecies> = {
  "immortal-dragon-cub": {
    id: "immortal-dragon-cub", name: "仙龙幼崽", modelId: "ImmortalDragonCub", carryLevel: 65, role: "spell",
    skillIds: ["advanced-flight", "advanced-night-combat", "blaze", "magic-critical", "spell-fluctuation"],
    guaranteedSkillIds: ["advanced-flight", "advanced-night-combat"], variantSkillIds: [],
    // Top-tier level-65 spell pet: all five aptitudes above the same-tier Ruishou, magic cap 1600; variant uses the same ratios as Ruishou (lower bound x 1.06, upper/lower ratio 1.2264).
    aptitudeRanges: {
      normal: { attack: [1180, 1498], defense: [1220, 1549], health: [1180, 1498], magic: [1260, 1600], speed: [1180, 1498] },
      variant: { attack: [1251, 1534], defense: [1293, 1586], health: [1251, 1534], magic: [1336, 1638], speed: [1251, 1534] },
    },
  },
  // Public material from the Fantasy Westward Journey official site; conversion rules in mhxy-wild-species.ts.
  "sea-turtle": {"id":"sea-turtle","name":"大海龟","modelId":"SeaTurtle","carryLevel":0,"skillIds":["reflection","wisdom-root","luck"],"guaranteedSkillIds":[],"aptitudeRanges":{"normal":{"attack":[960,1036],"defense":[960,1036],"health":[1038,1070],"magic":[717,745],"speed":[840,907]},"variant":{"attack":[1018,1098],"defense":[1018,1098],"health":[1100,1134],"magic":[760,790],"speed":[890,961]}}},
  // Public material from the Fantasy Westward Journey official site; conversion rules in mhxy-wild-species.ts.
  "sea-caterpillar": {"id":"sea-caterpillar","name":"海毛虫","modelId":"SeaCaterpillar","carryLevel":5,"skillIds":["poison","advanced-reflection","critical"],"guaranteedSkillIds":[],"aptitudeRanges":{"normal":{"attack":[1440,1555],"defense":[900,972],"health":[900,922],"magic":[717,745],"speed":[1320,1425]},"variant":{"attack":[1526,1648],"defense":[954,1030],"health":[954,977],"magic":[760,790],"speed":[1399,1510]}}},
  // Public material from the Fantasy Westward Journey official site; conversion rules in mhxy-wild-species.ts.
  "giant-frog": {"id":"giant-frog","name":"巨蛙","modelId":"GiantFrog","carryLevel":0,"role":"spell","skillIds":["wisdom-root","luck","water-attack"],"guaranteedSkillIds":["water-attack"],"aptitudeRanges":{"normal":{"attack":[1080,1166],"defense":[840,907],"health":[934,959],"magic":[717,745],"speed":[1320,1425]},"variant":{"attack":[1145,1236],"defense":[890,961],"health":[990,1017],"magic":[760,790],"speed":[1399,1510]}}},
  "woodland-fox": { id: "woodland-fox", name: "狐精", modelId: "1145", carryLevel: 5, skillIds: ["perception", "agility"],
    // Native bestiary aptitudes (script module 01320 MONSTER table), normal and variant ranges.
    aptitudeRanges: { normal: { attack: [1150, 1460], defense: [1050, 1333], health: [1100, 1397], magic: [850, 1079], speed: [1200, 1524] }, variant: { attack: [1265, 1495], defense: [1155, 1365], health: [1210, 1430], magic: [935, 1105], speed: [1320, 1560] } },
  },
  "mountain-spirit": { id: "mountain-spirit", name: "山精", modelId: "1140", carryLevel: 5, skillIds: ["strength", "defense"],
    // Native bestiary aptitudes (script module 01320 MONSTER table), normal and variant ranges.
    aptitudeRanges: { normal: { attack: [1150, 1460], defense: [1000, 1270], health: [1200, 1524], magic: [1000, 1270], speed: [900, 1143] }, variant: { attack: [1265, 1495], defense: [1100, 1300], health: [1320, 1560], magic: [1100, 1300], speed: [990, 1170] } },
  },
  "wild-ghost": { id: "wild-ghost", name: "野鬼", modelId: "WildGhost", carryLevel: 25, skillIds: ["night-combat", "meditation"],
    // WEGO setting, generated from same-level native bestiary levels with uniform ratios (normal upper x 1.27, variant lower x 1.06, variant upper x 1.30).
    aptitudeRanges: {
      normal: { attack: [1100, 1397], defense: [1050, 1333], health: [1150, 1460], magic: [1000, 1270], speed: [1050, 1333] },
      variant: { attack: [1166, 1430], defense: [1113, 1365], health: [1219, 1495], magic: [1060, 1300], speed: [1113, 1365] },
    },
  },
  "wild-phoenix": { id: "wild-phoenix", name: "凤凰", modelId: "1220", carryLevel: 45, skillIds: ["flight", "regeneration"],
    // Native bestiary aptitudes (script module 01320 MONSTER table), normal and variant ranges.
    aptitudeRanges: { normal: { attack: [1000, 1270], defense: [1200, 1524], health: [1050, 1333], magic: [1100, 1397], speed: [1300, 1651] }, variant: { attack: [1060, 1300], defense: [1272, 1560], health: [1113, 1365], magic: [1166, 1430], speed: [1378, 1690] } },
  },
  "night-rakshasa": { id: "night-rakshasa", name: "罗刹女", modelId: "1285", carryLevel: 75, skillIds: ["night-combat", "agility"],
    // Native bestiary aptitudes (script module 01320 MONSTER table), normal and variant ranges.
    aptitudeRanges: { normal: { attack: [1100, 1397], defense: [1200, 1524], health: [1100, 1397], magic: [1250, 1587], speed: [1200, 1524] }, variant: { attack: [1166, 1430], defense: [1272, 1560], health: [1166, 1430], magic: [1325, 1625], speed: [1272, 1560] } },
  },
  // Public material from the Fantasy Westward Journey official site; conversion rules in mhxy-wild-species.ts.
  "vampire": {"id":"vampire","name":"吸血鬼","modelId":"Vampire","carryLevel":95,"skillIds":["sneak-attack","lifesteal"],"guaranteedSkillIds":[],"aptitudeRanges":{"normal":{"attack":[1440,1555],"defense":[1320,1425],"health":[1038,1070],"magic":[1060,1115],"speed":[1320,1425]},"variant":{"attack":[1526,1648],"defense":[1399,1510],"health":[1100,1134],"magic":[1124,1182],"speed":[1399,1510]}}},
  // Jianhun: WEGO setting following the native bestiary, ascended tier 125; aptitudes, skills and required wash skills come from table 01320 (module 01320 id 1450).
  "jianhun": { id: "jianhun", name: "剑魂", modelId: "JianHun", carryLevel: 125, requiredRealm: "ascended",
    skillIds: ["sword-qi-burst", "advanced-poison", "sturdiness", "advanced-ghost"], guaranteedSkillIds: ["advanced-ghost"],
    aptitudeRanges: {
      normal: { attack: [1250, 1587], defense: [1200, 1524], health: [1240, 1574], magic: [1150, 1460], speed: [1250, 1587] },
      variant: { attack: [1325, 1625], defense: [1272, 1560], health: [1314, 1612], magic: [1219, 1495], speed: [1325, 1625] },
    },
  },
  "celestial-general": { id: "celestial-general", name: "天将", modelId: "CelestialGeneral", carryLevel: CELESTIAL_GENERAL_LEVEL, skillIds: CELESTIAL_GENERAL_NATIVE_SKILLS },
  // White bear: heavily armored ice field tank, high HP and defense, low speed, medium attack.
  // Public material from the Fantasy Westward Journey official site; conversion rules in mhxy-wild-species.ts.
  "white-bear": {"id":"white-bear","name":"白熊","modelId":"WhiteBear","carryLevel":45,"skillIds":["advanced-counterattack","advanced-critical","strength","defense"],"guaranteedSkillIds":[],"aptitudeRanges":{"normal":{"attack":[1320,1425],"defense":[1320,1425],"health":[1230,1278],"magic":[889,930],"speed":[960,1036]},"variant":{"attack":[1399,1510],"defense":[1399,1510],"health":[1304,1355],"magic":[942,986],"speed":[1018,1098]}}},
  // Native summons of the reference game: 1045 flying thief (level 5), 1090 cat girl (level 25).
  "flying-thief": {
    id: "flying-thief", name: "飞贼", modelId: "FlyingThief", carryLevel: 5,
    skillIds: ["night-combat", "counterattack", "pursuit", "agility"],
    // Native bestiary aptitudes (script module 01320 MONSTER table), normal and variant ranges.
    aptitudeRanges: {
      normal: { attack: [1100, 1397], defense: [1050, 1333], health: [1000, 1270], magic: [750, 952], speed: [1100, 1397] },
      variant: { attack: [1210, 1430], defense: [1155, 1365], health: [1100, 1300], magic: [825, 975], speed: [1210, 1430] },
    },
  },
  "cat-woman": {
    id: "cat-woman", name: "猫女", modelId: "CatWoman", carryLevel: 25,
    skillIds: ["perception", "night-combat", "luck", "advanced-combo"],
    // Native bestiary aptitudes (script module 01320 MONSTER table), normal and variant ranges.
    aptitudeRanges: {
      normal: { attack: [1150, 1460], defense: [1000, 1270], health: [1150, 1460], magic: [850, 1079], speed: [1150, 1460] },
      variant: { attack: [1265, 1495], defense: [1100, 1300], health: [1265, 1495], magic: [935, 1105], speed: [1265, 1495] },
    },
  },
  // Native summon of the reference game: 1390 pinecone.
  "pinecone": {
    id: "pinecone", name: "松果", modelId: "Pinecone", carryLevel: 75,
    skillIds: ["advanced-nimble", "advanced-precision", "advanced-life-saving"],
    // Native bestiary aptitudes (script module 01320 MONSTER table), normal and variant ranges.
    aptitudeRanges: {
      normal: { attack: [1200, 1524], defense: [1200, 1524], health: [1100, 1397], magic: [1150, 1460], speed: [1250, 1587] },
      variant: { attack: [1272, 1560], defense: [1272, 1560], health: [1166, 1430], magic: [1219, 1495], speed: [1325, 1625] },
    },
  },
  // Native summons of the reference game: 1585 Yiling, 1590 Miaoyin, 1595 Lingmo.
  "yiling": {
    id: "yiling", name: "弈灵", modelId: "Yiling", carryLevel: 95,
    skillIds: ["nimble", "counterstrike", "advanced-perception", "double-star-flash"],
    // Native bestiary aptitudes (script module 01320 MONSTER table), normal and variant ranges.
    aptitudeRanges: {
      normal: { attack: [1230, 1562], defense: [1150, 1460], health: [1180, 1498], magic: [1050, 1333], speed: [1230, 1562] },
      variant: { attack: [1303, 1599], defense: [1219, 1495], health: [1250, 1534], magic: [1113, 1365], speed: [1303, 1599] },
    },
  },
  "miaoyin": {
    id: "miaoyin", name: "妙音", modelId: "Miaoyin", carryLevel: 105, role: "spell",
    skillIds: ["meditation", "spirit-resonance", "advanced-agility", "lingering-melody"],
    // Native bestiary aptitudes (script module 01320 MONSTER table), normal and variant ranges.
    aptitudeRanges: {
      normal: { attack: [1150, 1460], defense: [1200, 1524], health: [1150, 1460], magic: [1250, 1587], speed: [1250, 1587] },
      variant: { attack: [1219, 1495], defense: [1272, 1560], health: [1219, 1495], magic: [1325, 1625], speed: [1325, 1625] },
    },
  },
  "lingmo": {
    id: "lingmo", name: "灵墨", modelId: "Lingmo", carryLevel: 125, requiredRealm: "ascended", role: "spell",
    skillIds: ["luck", "advanced-regeneration", "ink-conservation", "advanced-shield-qi"],
    guaranteedSkillIds: ["ink-conservation"],
    // Native bestiary aptitudes (script module 01320 MONSTER table), normal and variant ranges.
    aptitudeRanges: {
      normal: { attack: [1150, 1460], defense: [1220, 1549], health: [1270, 1612], magic: [1100, 1397], speed: [1250, 1587] },
      variant: { attack: [1219, 1495], defense: [1293, 1586], health: [1346, 1651], magic: [1166, 1430], speed: [1325, 1625] },
    },
  },
  "golden-turtle": {"id": "golden-turtle", "name": "金钱龟", "modelId": "1000", "carryLevel": 0, "skillIds": ["regeneration", "bravery", "eternity", "water-attack"], "guaranteedSkillIds": ["regeneration", "bravery"], "aptitudeRanges": {"normal": {"attack": [900, 1143], "defense": [900, 1143], "health": [1000, 1270], "magic": [850, 1079], "speed": [700, 889]}, "variant": {"attack": [990, 1170], "defense": [990, 1170], "health": [1100, 1300], "magic": [935, 1105], "speed": [770, 910]}}},
  "big-ear-rabbit": {"id": "big-ear-rabbit", "name": "大耳兔", "modelId": "1005", "carryLevel": 0, "skillIds": ["agility", "counterattack", "spirit-resonance", "nimble"], "guaranteedSkillIds": [], "aptitudeRanges": {"normal": {"attack": [950, 1206], "defense": [800, 1016], "health": [900, 1143], "magic": [700, 889], "speed": [1100, 1397]}, "variant": {"attack": [1045, 1235], "defense": [880, 1040], "health": [990, 1170], "magic": [770, 910], "speed": [1210, 1430]}}},
  "wild-boar": {"id": "wild-boar", "name": "野猪", "modelId": "1010", "carryLevel": 0, "skillIds": ["thunder-weakness", "precision", "impact", "defense"], "guaranteedSkillIds": ["thunder-weakness"], "aptitudeRanges": {"normal": {"attack": [1000, 1270], "defense": [850, 1079], "health": [1000, 1270], "magic": [1000, 1270], "speed": [900, 1143]}, "variant": {"attack": [1100, 1300], "defense": [935, 1105], "health": [1100, 1300], "magic": [1100, 1300], "speed": [990, 1170]}}},
  ...NATIVE_WILD_SPECIES,
  ...MHXY_WILD_SPECIES,
};

export interface WildMapDefinition {
  mapId: string;
  minLevel: number;
  maxLevel: number;
  speciesIds: readonly string[];
}


/**
 * Individual level of a wild form: based on the scene level range, narrowed by carry level to [carry level - 10, carry level];
 * when the carry level is far below the scene minimum, the whole scene range is used. Two uniform draws in the range are averaged, so middle levels are more common.
 */
export function rollWildLevel(definition: Pick<WildMapDefinition, "minLevel" | "maxLevel">, carryLevel: number, random: () => number): number {
  const narrowed = carryLevel >= definition.minLevel;
  const high = narrowed ? Math.min(definition.maxLevel, carryLevel) : definition.maxLevel;
  const low = narrowed ? Math.min(high, Math.max(definition.minLevel, carryLevel - 10)) : definition.minLevel;
  return low + Math.min(high - low, Math.floor((random() + random()) / 2 * (high - low + 1)));
}


/** Chance of dropping Sheyao incense or Dongming grass (one of the two) after a hidden encounter win; no silver drops. */
export const WILD_INCENSE_DROP_CHANCE = 1 / 15;
/** Tier-2 medicine drops only from hidden encounters: one independent roll per win, dropping one at random. */
export const WILD_SECOND_TIER_DROP_CHANCE = 0.05;

/** Returns the consumables dropped by this hidden encounter win, at most two: one Sheyao incense or Dongming grass, and one tier-2 medicine. */
export function rollWildDrops(random: () => number, medicineIds: readonly string[]): string[] {
  const drops: string[] = [];
  if (random() < WILD_INCENSE_DROP_CHANCE) drops.push(random() < 0.5 ? "demon_repelling_incense" : "dongming_herb");
  if (random() < WILD_SECOND_TIER_DROP_CHANCE) drops.push(medicineIds[Math.floor(random() * medicineIds.length)]!);
  return drops;
}

/** One independent roll per hidden encounter win, at most one; does not affect the existing consumable drops. Scene levels above the top equipment band drop the top band. */
export const WILD_RING_DROP_CHANCE = 0.05;

export function rollWildRingEquipment(sceneLevel: number, random: () => number, instanceId: () => string): EquipmentDefinition | undefined {
  if (random() >= WILD_RING_DROP_CHANCE) return undefined;
  const { requiredLevel } = highestEquipmentLevelForLevel(sceneLevel);
  const pool = equipmentCatalog.filter(entry => entry.definition.requiredLevel === requiredLevel);
  const entry = pool[Math.floor(random() * pool.length)]!;
  return { id: `${entry.definition.id}__${instanceId()}`, baseEquipmentId: entry.definition.id,
    label: entry.label, slot: entry.definition.slot, requiredLevel, source: "wild-ring", identified: false,
    enhanced: false, statModifiers: {}, passiveIds: [], gems: [] };
}
