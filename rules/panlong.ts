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
 * Segment of the monster tier curve taken by a star level: chapter boss floors take the segment end, the first floor of a chapter 60% of the end, floors within a chapter rise evenly, and chapters do not rise from one another.
 * Segment ends for stars 1 to 6 spread evenly from tier 16 to 99 (star-6 chapter boss floors match Zhenmo tier 99); stars 7 to 9 still end at tier 99 and add difficulty through extra mechanics.
 */
const PANLONG_FIRST_STAR_TOP_TIER = 16;
const PANLONG_TOP_TIER_STAR = 6;
const PANLONG_CHAPTER_FIRST_FLOOR_SHARE = 0.6;

export const PANLONG_STAR_REWARD_MULTIPLIERS = [1, 1.25, 1.5, 1.8, 2.1, 2.5, 3, 3.6, 4.5] as const;
/** Dragon soul packs given on chapter boss floors by star level, rising per star from 1 to 9 and faster at high stars; normal floors always give 1 small dragon soul pack. */
export const PANLONG_BOSS_SOUL_PACKS = [1, 2, 3, 4, 5, 6, 8, 11, 15] as const;

/** How a floor mechanic is written: a tower mechanic, a skill book, or self-heal of "all followers". */
type MechanicName =
  | "自愈" | "自愈（全体随从）" | "高级法术暴击（塔专用）" | "蓄锐" | "好战" | "物理免疫" | "法术免疫"
  | "更夫持续解封" | "更夫沉睡" | "虔诚神佑" | "军卒遗志" | "血汗" | "流血打击" | "捕快标记" | "高级必杀" | "凝神"
  | "刺客隐身" | "富豪反间" | "酒鬼沉睡" | "酒鬼增伤" | "高级神迹（塔专用）" | "飞贼报复" | "护卫挡刀"
  | "高级神佑复生" | "傀儡主人" | "傀儡" | "死士自爆" | "驱兽铃";

/** Which seat a mechanic hangs on: the boss, the first follower, all followers, or all summon-type units. */
const MECHANICS: Record<MechanicName, { seat: "boss" | "minion1" | "minion3" | "minions" | "summons"; id?: TowerMechanicId; skillId?: string }> = {
  "自愈": { seat: "boss", id: "self-heal" },
  "自愈（全体随从）": { seat: "minions", id: "self-heal" },
  "高级法术暴击（塔专用）": { seat: "boss", id: "spell-critical" },
  "蓄锐": { seat: "boss", id: "even-round-burst" },
  "好战": { seat: "boss", id: "warlike" },
  "物理免疫": { seat: "boss", id: "physical-immune" },
  "法术免疫": { seat: "boss", id: "magic-immune" },
  "更夫持续解封": { seat: "minion1", id: "watchman-cleanse" },
  "更夫沉睡": { seat: "boss", id: "watchman-sleep" },
  "虔诚神佑": { seat: "boss", id: "devout-revive" },
  "军卒遗志": { seat: "minions", id: "soldier-ramp" },
  "血汗": { seat: "boss", id: "blood-sweat" },
  "流血打击": { seat: "boss", id: "bleeding-strike" },
  "捕快标记": { seat: "boss", id: "catcher-mark" },
  "高级必杀": { seat: "boss", skillId: "advanced-critical" },
  "凝神": { seat: "boss", skillId: "composure" },
  "刺客隐身": { seat: "boss", id: "assassin-stealth" },
  "富豪反间": { seat: "minion1", id: "rich-counterplot" },
  "酒鬼沉睡": { seat: "boss", id: "drunk-sleep" },
  "酒鬼增伤": { seat: "boss", id: "drunk-ramp" },
  "高级神迹（塔专用）": { seat: "boss", id: "miracle-cleanse" },
  "飞贼报复": { seat: "boss", id: "thief-reprisal" },
  "护卫挡刀": { seat: "minion1", id: "guard-protect" },
  "高级神佑复生": { seat: "boss", skillId: "divine-blessing" },
  "傀儡主人": { seat: "minion1", id: "puppet-owner" },
  "傀儡": { seat: "summons", id: "puppet" },
  "死士自爆": { seat: "minion3", id: "dead-man" },
  "驱兽铃": { seat: "summons", id: "bell-summon-flee" },
};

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

export const PANLONG_CHAPTERS: readonly PanlongChapter[] = panlongConfig.chapters.map((ch: any): PanlongChapter => ({
  index: ch.index,
  theme: ch.theme,
  scene: ch.scene,
  preferredRole: ch.preferredRole as SectRole,
  minionLabel: ch.minionLabel,
  summonLabel: ch.summonLabel,
  minions: ch.minions.map(([sect, role]: [string, string]) => [sect as SectId, role as SectRole]) as readonly [SectId, SectRole][],
  themeMechanics: ch.themeMechanics as readonly MechanicName[],
  ...(ch.dodgeBps ? { dodgeBps: ch.dodgeBps } : {}),
  ...(ch.speedBand !== undefined ? { speedBand: ch.speedBand as PveRoleBands["speed"] } : {}),
}));

type FloorRow = readonly [boss: string, sectId: SectId, mechanics: readonly MechanicName[]];

/** Chapters 1 to 9, 10 floors each; floor 10 is the chapter boss. Read from the YAML config. */
const CHAPTER_FLOORS: readonly (readonly FloorRow[])[] = panlongConfig.chapterFloors.map(chapter =>
  chapter.map(([boss, sect, mechanics]: [string, string, readonly string[]]) =>
    [boss, sect as SectId, mechanics as readonly MechanicName[]] as FloorRow
  )
);

/** Chapter 10: each floor replays the full mechanic set of the chapter N boss, switching theme with it. Read from the YAML config. */
const FINAL_CHAPTER_FLOORS: readonly [boss: string, sectId: SectId][] = panlongConfig.finalChapterFloors.map(
  ([boss, sect]: [string, string]) => [boss, sect as SectId]
);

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
      mechanics: index === 8 ? [...replayed, "物理免疫", "高级神迹（塔专用）"] : replayed,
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

/**
 * Boss-only moves: extra skills and a skill weight table on the `skill-table` dedicated tree; each round a move is drawn by weight, and if it cannot be used, it is redrawn from the rest.
 * Luohou Mojiang: often casts Tianxia Wushuang, and also transforms and uses flying strike; flying strike drawn while untransformed is changed by the resolver to Beast God Possession.
 */
const PANLONG_BOSS_SKILL_TABLES: Readonly<Record<string, { abilityIds: readonly string[]; skillWeights: Readonly<Record<string, number>> }>> = {
  罗睺魔将: { abilityIds: ["panlong_tianxia_wushuang"], skillWeights: { 天下无双: 50, 飞击: 30, 兽神附体: 20 } },
};

/**
 * Boss appearance takes a native model by name (appearance only; name, sect and mechanics unchanged): a name with a same-named native model uses it directly,
 * others pick a similar model by type, with bosses of the same kind sharing one; chapter bosses wear summon skins, models in skins.json.
 * Ids starting with "htz-" are native 3D hero bodies; the rest are native summon or non-player character bodies.
 */
const PANLONG_BOSS_MODELS: Readonly<Record<string, string>> = {
  鲛人歌姬: "1510", 蚌仙: "1355", 夜叉术士: "1360", 鼍龙: "1225", 青鸾: "1525", 九头虫: "1035",
  巨鳌: "1000", 龟丞相: "1115", 鲛皇: "1350", 泾河龙王: "1670-101",
  血海修罗: "1205", 罗刹女: "1285", 刑天: "htz-2083", 旱魃: "1320", 计都魔将: "1784", 罗睺魔将: "htz-2073",
  夜罗刹: "1535", 蚩尤战魂: "1560-102", 魔礼青: "2011", 阿修罗王: "1205-101",
  白狐妖姬: "1520", 花妖: "1310", 蜘蛛精: "htz-2085", 黄风怪: "1570", 树精老祖: "htz-1710", 白骨夫人: "1380",
  玉面狐: "1145", 金角: "1615", 银角: "1620", 九尾天狐: "1520-101",
  守岛仙鹤: "1783", 白鹿仙童: "1430", 麻姑: "1370", 嫦娥: "1375-102", 玉兔: "1375", 福星: "3019",
  禄星: "3008", 寿星: "htz-2066", 东华帝君: "htz-2077", 南极仙翁: "1430-101",
  赤脚大仙: "2060", 铁拐李: "1600", 汉钟离: "2058", 张果老: "htz-2066", 何仙姑: "1445", 蓝采和: "htz-6008",
  韩湘子: "1675", 曹国舅: "htz-2074", 镇元大仙: "htz-2079", 吕洞宾: "1590-101",
  勾魂使者: "1160", 白无常: "1190", 黑无常: "1190", 牛头: "1195", 马面: "1200", 孟婆: "2041",
  判官: "1140", 钟馗: "1450", 九幽魔祖: "1784", 森罗鬼王: "1510-101",
  巨灵神: "1788", 千里眼: "2010", 顺风耳: "2014", 增长天王: "2011", 广目天王: "4010", 多闻天王: "1745",
  持国天王: "3025", 哪吒: "4005", 托塔天王: "3027", 二郎显圣真君: "3027-101",
  角木蛟: "1225", 亢金龙: "htz-1680", 奎木狼: "1530", 昴日星官: "1405", 雷公: "1415", 电母: "1690",
  风伯: "1570", 雨师: "1565", 北斗星君: "1791", 紫微大帝: "3101-102",
  穷奇: "1625", 梼杌: "1720", 饕餮: "1400", 混沌: "1030", 九婴: "1135", 相柳: "4008",
  毕方: "1330", 夔牛: "3022", 鲲鹏: "3101", 应龙: "3101-101",
  赵公明: "3023", 魔家四将: "2011", 申公豹: "1789", 云霄娘娘: "htz-2081", 无当圣母: "htz-2086",
  金灵圣母: "1310-101", 多宝道人: "htz-2077", 龟灵圣母: "1115", 盘龙: "1685",
};

type PanlongModelPools = Readonly<Partial<Record<SectRole, readonly string[]>>>;

/**
 * Native models of follower and summon-type seats per chapter (index is chapter number - 1): model names fit the seat names (fox guards use foxes, water soldiers use aquatic units),
 * and pools are split by seat role: spell seats use spell summons, physical seats physical summons. Each seat rotates by floor number and seat index,
 * so a floor is the same on every entry and floors in a chapter differ.
 */
const PANLONG_MINION_MODELS: readonly PanlongModelPools[] = [
  { spell: ["1115", "1130", "1120", "1100"] }, // Longyuan water soldiers: turtle chancellor and aquatic units
  { physical: ["1195", "1200", "1140", "1625"] }, // Xiuluo blood soldiers: ox-head, horse-face, evil ghost, tiger strongman
  { control: ["1145", "1270"], physical: ["3005", "3004"] }, // Qingqiu fox guards: fox spirit, nine-tailed fox; two kinds of fox soldiers
  { physical: ["1445", "1525"], spell: ["1075"], support: ["1370", "1310"] }, // Penglai immortal pages: spirit sword fairy, plume; winged fairy; Yaochi maiden, lotus fairy
  { support: ["2041", "1430"], physical: ["2060"], spell: ["1675"] }, // Sanxian Taoist pages: immortal crone, deer spirit; white-haired sword immortal; Changqin
  { support: ["1190"], physical: ["1195", "1200"], spell: ["1160"], control: ["1380"] }, // Youming ghost soldiers: Wuchang; ox-head, horse-face; wandering soul; moonlight
  { support: ["1185"], physical: ["2010", "2014"], spell: ["1415"], control: ["2011"] }, // Heavenly troops: heavenly soldier; spear and armored heavenly soldiers; thunder god; heavenly general
  { physical: ["1375", "1180"], spell: ["1170", "2058"] }, // Constellation envoys: moon rabbit, zodiac leader; zodiac maid, golden-robed star official
  { physical: ["1025", "1030", "1235"], spell: ["1225"], control: ["1035"] }, // Fierce beast minions: frost wolf, wild bear, wolverine; flood dragon; flower spider
  { physical: ["1450"], spell: ["1610"], control: ["1285"], support: ["1370"] }, // Jiejiao disciples: sword soul; puppet master; rakshasa woman; Yaochi maiden
];

const PANLONG_SUMMON_MODELS: readonly PanlongModelPools[] = [
  { spell: ["1225", "1395", "1355", "1565", "1510"] }, // Water palace spirits: flood dragon, walrus, water spirit, rain master, green wave fairy
  { physical: ["1235", "1030", "1205", "1530", "1320"] }, // Blood sea fiends: wolverine, wild bear, death knight, greedy wolf, flame war god
  { control: ["1520", "1270"], physical: ["3004", "3005"] }, // Qingqiu fox spirits: fox spirit, nine-tailed fox; two kinds of fox soldiers
  { physical: ["1405", "1330"], spell: ["1420"], support: ["1420"] }, // Penglai spirit birds: big-beak bird, fire phoenix spirit; fire plume (phoenix and golden eagle float far above their shadow in battle, not used)
  { support: ["1430", "1175"], physical: ["1085", "1385"], spell: ["1325", "1600"] }, // Cave spirit beasts: deer spirit, auspicious beast; spirit ape, pangolin; raccoon master, wine immortal red panda
  { support: ["1160"], physical: ["1535", "1450"], spell: ["1380"], control: ["1285"] }, // Ghost gate wanderers: wandering soul; shadow guard, sword soul; moonlight; rakshasa woman
  { support: ["1175"], physical: ["1185"], spell: ["1570", "1565"], control: ["1610"] }, // Heavenly beasts: auspicious beast; heavenly soldier; wind lord, rain master; puppet master
  { physical: ["1530"], spell: ["1791", "1321"] }, // Constellation beasts: greedy wolf; Yaoguang, snow dance (greedy wolf and Yaoguang are both star names)
  { physical: ["1625", "1010", "1030"], spell: ["1225"], control: ["1135"] }, // Ancient fierce beasts: tiger strongman, wild boar, wild bear; flood dragon; snake demon
  { physical: ["1235"], spell: ["1225"], control: ["1270"], support: ["1175"] }, // Pillar guardian beasts: wolverine; flood dragon; nine-tailed fox; auspicious beast
];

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
