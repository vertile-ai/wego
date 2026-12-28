import type { FiveVFiveScenarioOptions } from "./scenario";
import { buildNpcSquad, type NpcHeroSpec, type NpcSummonSpec } from "./npc-units";
import { clampPveTier, PVE_MAX_TIER, type PveRoleBands } from "./pve-tier-curves";
import type { CompositionId } from "./compositions";
import { getSect, type SectId, type SectRole } from "./sects";
import { createSingleFloorScenario, withTowerMechanics, type TowerScenario } from "./tower";
import { DRAGON_RUNES, DRAGON_RUNE_SLOT_COLORS, type DragonRuneSlotColor } from "./dragon-tripod";
import type { TowerMechanicId, UnitState } from "./types";
import { PlayerError } from "../player-error";
import { getPanlongConfig } from "./config-loader";

const panlongConfig = getPanlongConfig();

/**
 * Panlong Zhenzhu: weekly solo tower climb, 99 floors in 10 chapters. Monster level follows the highest level among our fielded heroes,
 * and difficulty takes a segment of the monster tier curve by star level and floor, see panlongFloorTier.
 */

export const PANLONG_DISPLAY_NAME = panlongConfig.displayName;
export const PANLONG_FLOOR_COUNT = panlongConfig.floorCount;
export const PANLONG_MIN_LEVEL = panlongConfig.minLevel;
export const PANLONG_MAX_STAR = panlongConfig.maxStar;

/**
 * Segment of the monster tier curve taken by a star level (basis and values in panlong.yaml): chapter boss floors take the segment end,
 * the first floor of a chapter a share of the end, floors within a chapter rise evenly, and chapters do not rise from one another.
 */
const PANLONG_FIRST_STAR_TOP_TIER = panlongConfig.firstStarTopTier;
const PANLONG_TOP_TIER_STAR = panlongConfig.topTierStar;
const PANLONG_CHAPTER_FIRST_FLOOR_SHARE = panlongConfig.chapterFirstFloorShare;

export const PANLONG_STAR_REWARD_MULTIPLIERS: readonly number[] = panlongConfig.starRewardMultipliers;
/** Dragon soul packs given on chapter boss floors by star level; normal floors always give 1 small dragon soul pack. */
export const PANLONG_BOSS_SOUL_PACKS: readonly number[] = panlongConfig.bossSoulPacks;

/** How a floor mechanic is written: a tower mechanic, a skill book, or self-heal of "all followers" (keys of panlong.yaml `mechanics`). */
type MechanicName = string;

/** Which seat a mechanic hangs on and what it applies (panlong.yaml `mechanics`). */
const MECHANICS = panlongConfig.mechanics;

export interface PanlongChapter {
  index: number;
  theme: string;
  scene: string;
  /** The boss picks its sect path by this role; if the sect has no such role, the first path is used. */
  preferredRole: SectRole;
  /** Sect and role of the four followers; summon-type units rotate through the same list. */
  minions: readonly [SectId, SectRole][];
  minionLabel: string;
  summonLabel: string;
  /** Mechanics of the theme itself, active on every floor of the chapter. */
  themeMechanics: readonly MechanicName[];
  /** Dodge bonus for the whole enemy side (chapter 4 theme). */
  dodgeBps?: number;
  /** Speed band of the whole enemy side (chapter 8 theme, "first-strike burst"). */
  speedBand?: PveRoleBands["speed"];
}

export const PANLONG_CHAPTERS: readonly PanlongChapter[] = panlongConfig.chapters.map((ch): PanlongChapter => ({
  index: ch.index,
  theme: ch.theme,
  scene: ch.scene,
  preferredRole: ch.preferredRole,
  minionLabel: ch.minionLabel,
  summonLabel: ch.summonLabel,
  minions: ch.minions,
  themeMechanics: ch.themeMechanics,
  ...(ch.dodgeBps ? { dodgeBps: ch.dodgeBps } : {}),
  ...(ch.speedBand !== undefined ? { speedBand: ch.speedBand } : {}),
}));

type FloorRow = readonly [boss: string, sectId: SectId, mechanics: readonly MechanicName[]];

/** Chapters 1 to 9, 10 floors each; floor 10 is the chapter boss. Read from the YAML config. */
const CHAPTER_FLOORS: readonly (readonly FloorRow[])[] = panlongConfig.chapterFloors;

/** Chapter 10: each floor replays the full mechanic set of the chapter N boss, switching theme with it. Read from the YAML config. */
const FINAL_CHAPTER_FLOORS: readonly (readonly [boss: string, sectId: SectId])[] = panlongConfig.finalChapterFloors;

export interface PanlongFloorDefinition {
  floor: number;
  chapter: number;
  /** Floor count of this chapter and the floor's index within it (from 1). */
  chapterFloorCount: number;
  chapterOrdinal: number;
  chapterBoss: boolean;
  boss: string;
  sectId: SectId;
  mechanics: readonly MechanicName[];
  /** Chapter the theme and follower sects come from; chapter 10 floors replay the first nine chapters. */
  themeChapter: number;
}

function materializeFloors(): PanlongFloorDefinition[] {
  const floors: PanlongFloorDefinition[] = [];
  CHAPTER_FLOORS.forEach((rows, chapterIndex) => rows.forEach(([boss, sectId, mechanics], index) => floors.push({
    floor: chapterIndex * 10 + index + 1, chapter: chapterIndex + 1, chapterFloorCount: 10, chapterOrdinal: index + 1,
    chapterBoss: index === 9, boss, sectId, mechanics, themeChapter: chapterIndex + 1,
  })));
  FINAL_CHAPTER_FLOORS.forEach(([boss, sectId], index) => {
    const replayed = CHAPTER_FLOORS[index]![9]![2];
    floors.push({
      floor: 91 + index, chapter: 10, chapterFloorCount: 9, chapterOrdinal: index + 1, chapterBoss: index === 8, boss, sectId,
      mechanics: index === 8 ? [...replayed, ...panlongConfig.finalBossExtraMechanics] : replayed,
      themeChapter: index + 1,
    });
  });
  return floors;
}

export const PANLONG_FLOORS: readonly PanlongFloorDefinition[] = Object.freeze(materializeFloors());

export function getPanlongFloor(floor: number): PanlongFloorDefinition {
  const definition = PANLONG_FLOORS[floor - 1];
  if (!definition) throw new PlayerError(`盘龙镇柱没有第 ${floor} 层。`);
  return definition;
}

/** Monster tier of a floor: star level picks the segment, and the floor's position in its chapter picks the position within the segment. */
export function panlongFloorTier(star: number, floor: number): number {
  const definition = getPanlongFloor(floor);
  const clampedStar = Math.min(PANLONG_TOP_TIER_STAR, Math.max(1, Math.floor(star)));
  const top = PANLONG_FIRST_STAR_TOP_TIER
    + (clampedStar - 1) * (PVE_MAX_TIER - PANLONG_FIRST_STAR_TOP_TIER) / (PANLONG_TOP_TIER_STAR - 1);
  const position = (definition.chapterOrdinal - 1) / (definition.chapterFloorCount - 1);
  return clampPveTier(Math.round(top * (PANLONG_CHAPTER_FIRST_FLOOR_SHARE + (1 - PANLONG_CHAPTER_FIRST_FLOOR_SHARE) * position)));
}

/** Band changes from chapter theme and chapter boss: the first-strike burst chapter sets the speed band of everyone, and chapter bosses get one HP band higher. */
function seatBands(chapter: PanlongChapter, chapterBoss = false): Partial<PveRoleBands> {
  return {
    ...(chapter.speedBand === undefined ? {} : { speed: chapter.speedBand }),
    ...(chapterBoss ? { maxHp: 1 } : {}),
  };
}

/** Dodge chapter: physical and spell dodge bonus for the whole enemy side. */
function withChapterDodge(unit: UnitState, chapter: PanlongChapter): UnitState {
  if (!chapter.dodgeBps) return unit;
  return { ...unit, baseStats: { ...unit.baseStats,
    physicalDodgeRateBps: (unit.baseStats.physicalDodgeRateBps ?? 0) + chapter.dodgeBps,
    magicDodgeRateBps: (unit.baseStats.magicDodgeRateBps ?? 0) + chapter.dodgeBps,
  } } as UnitState;
}

function bossRole(sectId: SectId, preferred: SectRole): SectRole {
  const paths = getSect(sectId)!.paths;
  return (paths.find(path => path.role === preferred) ?? paths[0]!).role;
}

/** Boss-only moves: extra abilities and a skill weight table on the `skill-table` tree (panlong.yaml `bossSkillTables`). */
const PANLONG_BOSS_SKILL_TABLES = panlongConfig.bossSkillTables;

/** Boss appearance by name, appearance only (panlong.yaml `bossModels`). */
const PANLONG_BOSS_MODELS = panlongConfig.bossModels;

type PanlongModelPools = Readonly<Partial<Record<SectRole, readonly string[]>>>;

/** Native models of follower and summon-type seats per chapter, index is chapter number - 1 (panlong.yaml). */
const PANLONG_MINION_MODELS: readonly PanlongModelPools[] = panlongConfig.minionModels;
const PANLONG_SUMMON_MODELS: readonly PanlongModelPools[] = panlongConfig.summonModels;

function panlongSeatModel(pools: PanlongModelPools, role: SectRole, floor: number, seat: number): string {
  const pool = pools[role] ?? Object.values(pools)[0]!;
  return pool[(floor + seat) % pool.length]!;
}

/** All mechanics active on a floor: the floor table, chapter theme and star-level extras. */
export function panlongFloorMechanics(floor: number, star: number): MechanicName[] {
  const definition = getPanlongFloor(floor);
  const chapter = PANLONG_CHAPTERS[definition.themeChapter - 1]!;
  const mechanics = [...new Set<MechanicName>([...definition.mechanics, ...chapter.themeMechanics])];
  // Star 7 adds one advanced mechanic of this chapter per floor and star 9 one more; they are taken in order from the chapter boss floor's mechanics, skipping ones already present.
  const advanced = star >= 9 ? 2 : star >= 7 ? 1 : 0;
  const pool = getPanlongFloor(definition.chapter === 10 ? 99 : definition.chapter * 10).mechanics;
  for (const name of pool.filter(name => !mechanics.includes(name)).slice(0, advanced)) mechanics.push(name);
  if (mechanics.includes("傀儡主人") && !mechanics.includes("傀儡")) mechanics.push("傀儡");
  return mechanics;
}

export function buildPanlongEnemyUnits(floor: number, star: number, level: number, side: UnitState["side"] = "enemy"): UnitState[] {
  const definition = getPanlongFloor(floor);
  const chapter = PANLONG_CHAPTERS[definition.themeChapter - 1]!;
  const role = bossRole(definition.sectId, chapter.preferredRole);
  const heroes: NpcHeroSpec[] = [
    { role: "boss", label: definition.boss, sectId: definition.sectId, combatRole: role, modelId: PANLONG_BOSS_MODELS[definition.boss]!,
      bands: seatBands(chapter, definition.chapterBoss) },
    ...chapter.minions.map(([sectId, minionRole], index): NpcHeroSpec => ({
      role: minionRole === "control" ? "seal" : minionRole === "support" ? "support" : "output",
      label: chapter.minionLabel, sectId, combatRole: minionRole, modelId: panlongSeatModel(PANLONG_MINION_MODELS[chapter.index - 1]!, minionRole, floor, index),
      bands: seatBands(chapter),
    })),
  ];
  const summons: NpcSummonSpec[] = Array.from({ length: 5 }, (_, index) => {
    const [sectId, summonRole] = chapter.minions[index % chapter.minions.length]!;
    const modelId = panlongSeatModel(PANLONG_SUMMON_MODELS[chapter.index - 1]!, summonRole, floor, index);
    return {
      key: `g${index + 1}`, label: chapter.summonLabel, modelId, role: summonRole, sectId,
      bands: seatBands(chapter),
    };
  });
  const units = buildNpcSquad(
    { idPrefix: `panlong-f${floor}`, side, level, tier: panlongFloorTier(star, floor) },
    { heroes, summons },
  );

  const mechanicsBySeat: TowerMechanicId[][] = units.map(() => []);
  const skillsBySeat: string[][] = units.map(() => []);
  const heroCount = heroes.length;
  const place = (seats: number[], mechanic: { id?: TowerMechanicId; skillId?: string }) => {
    for (const seat of seats) {
      if (mechanic.id && !mechanicsBySeat[seat]!.includes(mechanic.id)) mechanicsBySeat[seat]!.push(mechanic.id);
      if (mechanic.skillId && !skillsBySeat[seat]!.includes(mechanic.skillId)) skillsBySeat[seat]!.push(mechanic.skillId);
    }
  };
  const minionSeats = [1, 2, 3, 4];
  const summonSeats = units.map((_, index) => index).filter(index => index >= heroCount);
  const mechanics = panlongFloorMechanics(floor, star);
  const bothImmunities = mechanics.includes("物理免疫") && mechanics.includes("法术免疫");
  for (const name of mechanics) {
    const mechanic = MECHANICS[name];
    // Two immunities on the same floor go on different followers, so the boss is never immune to both damage types.
    if (bothImmunities && (name === "物理免疫" || name === "法术免疫")) {
      place([name === "物理免疫" ? 1 : 2], mechanic);
      continue;
    }
    place(mechanic.seat === "boss" ? [0] : mechanic.seat === "minion1" ? [1] : mechanic.seat === "minion3" ? [3]
      : mechanic.seat === "minions" ? minionSeats : summonSeats, mechanic);
  }
  if (star >= 7) place(units.map((_, index) => index), { skillId: "composure" });
  if (star >= 8) {
    place([0], { skillId: "divine-blessing" });
    for (const seat of minionSeats) {
      place([seat], chapter.minions[seat - 1]![1] === "spell" ? { id: "spell-critical" } : { skillId: "advanced-critical" });
    }
  }
  if (star >= 9) place([0], { id: "miracle-cleanse" });
  const bossSkillTable = PANLONG_BOSS_SKILL_TABLES[definition.boss];

  return units.map((unit, index) => {
    const withStats = {
      ...withChapterDodge(unit, chapter),
      skillIds: [...(unit.skillIds ?? []), ...skillsBySeat[index]!],
      ...(index === 0 && bossSkillTable ? {
        abilityIds: [...(unit.abilityIds ?? []), ...bossSkillTable.abilityIds],
        aiProfile: { tree: "skill-table" as const, skillWeights: bossSkillTable.skillWeights },
      } : {}),
    } as UnitState;
    return withTowerMechanics(withStats, mechanicsBySeat[index]!);
  });
}

export interface PanlongScenario extends Omit<TowerScenario, "floor"> {
  floor: number;
  star: number;
  level: number;
}

export function createPanlongScenario(
  compositionId: CompositionId,
  floor: number,
  star: number,
  level: number,
  options: FiveVFiveScenarioOptions = {},
): PanlongScenario {
  return {
    ...createSingleFloorScenario(compositionId, buildPanlongEnemyUnits(floor, star, level), options),
    floor, star, level,
  };
}

export interface PanlongFloorReward {
  silver: number;
  experience: number;
  items: Array<{ itemId: string; quantity: number; quality?: number }>;
  /** Hualong Ding dragon rune ids, one rune per element. */
  runes: number[];
}

/**
 * Each floor rewards only once per week. Normal floors give 1 dragon rune, color rotating by floor number among Chiyan, Houtu and Canghai;
 * chapter boss floors give 1 of each color. The attribute is uniformly random among that color's 9 lines.
 * Boss floors drop level 1 at stars 1-3, level 2 at stars 4-6, level 3 at stars 7-9; normal floors always level 1.
 * Dragon souls come mainly from here: 1 small dragon soul pack on normal floors, dragon soul packs by star level on chapter boss floors.
 */
export function panlongFloorReward(floor: number, star: number, randomInt: (exclusiveMaximum: number) => number): PanlongFloorReward {
  const definition = getPanlongFloor(floor);
  const multiplier = PANLONG_STAR_REWARD_MULTIPLIERS[star - 1]!;
  const bossMultiplier = definition.chapterBoss ? 2 : 1;
  const colors: DragonRuneSlotColor[] = definition.chapterBoss
    ? [...DRAGON_RUNE_SLOT_COLORS]
    : [DRAGON_RUNE_SLOT_COLORS[(floor - 1) % DRAGON_RUNE_SLOT_COLORS.length]!];
  const runeLevel = definition.chapterBoss ? Math.ceil(star / 3) : 1;
  return {
    silver: Math.round((900 + 120 * floor) * multiplier * bossMultiplier),
    experience: Math.round((600 + 200 * floor) * multiplier * bossMultiplier),
    items: definition.chapterBoss
      ? [{ itemId: "jade_recovery_medicine", quantity: 1, quality: 60 + Math.floor(floor / 3) },
        { itemId: "dragon_soul_pack", quantity: PANLONG_BOSS_SOUL_PACKS[star - 1]! }]
      : [{ itemId: "small_dragon_soul_pack", quantity: 1 }],
    runes: colors.map((color) => {
      const candidates = DRAGON_RUNES.filter(rune => rune.color === color && rune.level === runeLevel);
      return candidates[randomInt(candidates.length)]!.id;
    }),
  };
}
