import { pveTierForStep } from "./pve-tier-curves";
import { createFiveVFiveScenario, type FiveVFiveScenarioOptions } from "./scenario";
import { buildNpcSquad, type NpcHeroSpec, type NpcSummonSpec } from "./npc-units";
import { BALANCE_REFERENCE_LEVEL } from "./world/experience-curve";
import type { CompositionId } from "./compositions";
import { getSectPath, type SectId } from "./sects";
import { getAbility } from "./abilities";
import type { BattleState, SummonTrait, TowerMechanicId, UnitState } from "./types";
import { getTowerConfig } from "./config-loader";

/**
 * Mingta underground palace: a 150-floor solo tower climb.
 *
 * The difference from zhenmo weidao is deliberate: zhenmo is an endurance run of six waves in one
 * battle with no recovery in between, while the palace is a daily floor run of one battle per floor
 * with a full reset before each floor. So both share the system character table and the same
 * resolution core, but keep separate progress, attempt, and reward rules.
 */

const _config = getTowerConfig();
export const TOWER_FLOOR_COUNT = _config.floorCount;
export const TOWER_MIN_FLOOR = _config.minFloor;
/** Display name; internal ids are `tower-floor-###`. */
export const TOWER_DISPLAY_NAME = _config.displayName;
export { TOWER_MECHANIC_DETAILS } from "./tower-mechanics";
/** One boss floor every 5 floors, 30 boss floors in total. */
export const TOWER_BOSS_FLOOR_INTERVAL = _config.bossFloorInterval;
/** 15 fixed ten-floor tiers still serve as steps for level, lineup, and rewards. */
export const TOWER_TIER_INTERVAL = _config.tierInterval;
/** Daily attempts: a loss also counts, matching Fantasy Westward Journey's underground palace rule that both wins and losses give progress. */
export const TOWER_DAILY_ATTEMPTS = _config.dailyAttempts;

/** Floor 1 starts at level 30, and the top floor pushes system characters to the value baseline level 99. */
export function towerFloorLevel(floor: number): number {
  const clamped = clampTowerFloor(floor);
  const firstLevel = 30;
  const levelSpan = BALANCE_REFERENCE_LEVEL - firstLevel;
  return Math.round(firstLevel + ((clamped - TOWER_MIN_FLOOR) * levelSpan) / (TOWER_FLOOR_COUNT - TOWER_MIN_FLOOR));
}

export function clampTowerFloor(floor: number): number {
  if (!Number.isFinite(floor)) {
    return TOWER_MIN_FLOOR;
  }
  return Math.min(TOWER_FLOOR_COUNT, Math.max(TOWER_MIN_FLOOR, Math.floor(floor)));
}

export function isTowerBossFloor(floor: number): boolean {
  return clampTowerFloor(floor) % TOWER_BOSS_FLOOR_INTERVAL === 0;
}

/** A floor's position on the monster tier curve: floors 1-150 spread evenly over tiers 1-99. */
export function towerFloorTier(floor: number): number {
  return pveTierForStep(clampTowerFloor(floor), TOWER_FLOOR_COUNT);
}

export interface TowerTierDefinition {
  /** Upper floor bound covered by this tier, a multiple of 10. */
  maxFloor: number;
  name: string;
  bossLabel: string;
  minionLabel: string;
  boss: [SectId, string];
  minions: readonly [SectId, string][];
}

/** 15 ten-floor tiers, each with one main monster and a fixed sect style. */
export const TOWER_TIERS: readonly TowerTierDefinition[] = _config.tiers.map(tier => ({
  maxFloor: tier.maxFloor,
  name: tier.name,
  bossLabel: tier.bossLabel,
  minionLabel: tier.minionLabel,
  boss: [tier.boss[0] as SectId, tier.boss[1]],
  minions: tier.minions.map(m => [m[0] as SectId, m[1]] as [SectId, string]),
}));

export type TowerFloorSource = "verified-reference" | "reference-adapted" | "project-authored";

export interface TowerFirstAppearance {
  floor: number;
  familyId?: string;
  familyLabel?: string;
  affixIds: readonly string[];
  mechanicTags: readonly string[];
}

/**
 * Fixed per-floor catalog. `source` only describes the basis for this floor; any lineup that could
 * not be verified from classic PC version guides is marked project-authored, so WEGO's own tuning
 * is never reported as a floor-by-floor copy of the reference game.
 */
export interface TowerFloorDefinition {
  floor: number;
  id: string;
  name: string;
  monsterFamily: string;
  monsterFamilies: readonly string[];
  monsterFamilyLabel: string;
  affixes: readonly string[];
  mechanicTags: readonly string[];
  /** Verifiable facts (for example a first appearance); this does not mean the whole floor lineup is fully restored. */
  referenceFacts: readonly string[];
  /** Monster tier. */
  tier: number;
  source: TowerFloorSource;
  bossLabel: string;
  minionLabel: string;
  /** Build order keeps hero seats first and the rest as summon seats; floors with fewer seats documented in the sources use the actual count. */
  unitLabels: readonly string[];
  /** Narrow mechanics aligned one-to-one with unitLabels; unlisted seats are empty. */
  towerMechanics: readonly (readonly TowerMechanicId[])[];
  boss: [SectId, string];
  minions: readonly [SectId, string][];
}

/** First appearances of monsters and affixes verifiable from classic PC version guides. Only catalog labels are stored here; no mechanics are implemented. */
export const TOWER_FIRST_APPEARANCES: readonly TowerFirstAppearance[] = [
  { floor: 1, familyId: "white-bear", familyLabel: "白熊", affixIds: [], mechanicTags: ["physical-frontline"] },
  { floor: 3, familyId: "heavenly-soldier", familyLabel: "天兵", affixIds: [], mechanicTags: ["physical-frontline"] },
  { floor: 4, familyId: "healing-marten", familyLabel: "治疗貂", affixIds: [], mechanicTags: ["healer"] },
  { floor: 5, affixIds: ["bare-clothed"], mechanicTags: ["defense-down"] },
  { floor: 7, familyId: "rain-master", familyLabel: "雨师", affixIds: [], mechanicTags: ["seal-support"] },
  { floor: 8, affixIds: ["resilient"], mechanicTags: ["defense-up"] },
  { floor: 10, affixIds: ["sturdy"], mechanicTags: ["damage-up"] },
  { floor: 12, familyId: "clam-spirit", familyLabel: "蚌精", affixIds: [], mechanicTags: ["magic-support"] },
  { floor: 13, affixIds: ["agile"], mechanicTags: ["speed-up"] },
  { floor: 17, affixIds: ["clever"], mechanicTags: ["magic-up"] },
  { floor: 18, familyId: "leopard", familyLabel: "狂豹", affixIds: [], mechanicTags: ["physical-output"] },
  { floor: 22, familyId: "thunderbird", familyLabel: "雷鸟", affixIds: [], mechanicTags: ["summon-magic"] },
  { floor: 23, affixIds: ["devout"], mechanicTags: ["revive"] },
  { floor: 27, affixIds: ["blood-sweat"], mechanicTags: ["round-damage"] },
  { floor: 28, familyId: "giant-ape", familyLabel: "巨力神猿", affixIds: [], mechanicTags: ["armor-break"] },
  { floor: 30, affixIds: ["assassin"], mechanicTags: ["stealth-output"] },
  { floor: 32, familyId: "ghost-doll", familyLabel: "幽莹娃娃", affixIds: [], mechanicTags: ["lowest-magic-defense"] },
  { floor: 33, affixIds: ["obese"], mechanicTags: ["health-up"] },
  { floor: 37, affixIds: ["fearless"], mechanicTags: ["control-resist"] },
  { floor: 38, familyId: "painting-soul", familyLabel: "画魂", affixIds: [], mechanicTags: ["fixed-damage"] },
  { floor: 40, affixIds: ["dead-man"], mechanicTags: ["death-blast"] },
  { floor: 42, familyId: "chaos-beast", familyLabel: "混沌兽", affixIds: [], mechanicTags: ["area-magic"] },
  { floor: 43, affixIds: ["mad"], mechanicTags: ["unstable"] },
  { floor: 47, affixIds: ["cunning"], mechanicTags: ["evasion"] },
  { floor: 48, familyId: "night-rakshasa", familyLabel: "夜罗刹", affixIds: [], mechanicTags: ["area-physical"] },
  { floor: 50, affixIds: ["tycoon"], mechanicTags: ["counter-control"] },
  { floor: 52, familyId: "gourd-baby", familyLabel: "葫芦宝贝", affixIds: [], mechanicTags: ["summon-seal"] },
  { floor: 53, affixIds: ["warlike"], mechanicTags: ["aggressive"] },
  { floor: 57, affixIds: ["gambler"], mechanicTags: ["risk-reward"] },
  { floor: 58, familyId: "snake", familyLabel: "巴蛇", affixIds: [], mechanicTags: ["lowest-defense"] },
  { floor: 60, affixIds: ["actor"], mechanicTags: ["one-round-seal"] },
  { floor: 61, affixIds: ["clumsy"], mechanicTags: ["speed-down"] },
  { floor: 62, familyId: "mandala-flower", familyLabel: "曼珠", affixIds: [], mechanicTags: ["poison"] },
  { floor: 63, affixIds: ["bloodthirsty", "self-heal"], mechanicTags: ["sustain"] },
  { floor: 65, affixIds: ["commoner"], mechanicTags: ["clone"] },
  { floor: 67, affixIds: ["enduring"], mechanicTags: ["odd-round-rest", "even-round-double-damage"] },
  { floor: 68, familyId: "devouring-tiger", familyLabel: "噬天虎", affixIds: [], mechanicTags: ["physical-output"] },
  { floor: 70, affixIds: ["soldier"], mechanicTags: ["death-ramp"] },
  { floor: 72, familyId: "ghost-general", familyLabel: "鬼将", affixIds: [], mechanicTags: ["physical-output"] },
  { floor: 73, affixIds: ["paranoid"], mechanicTags: ["target-focus"] },
  { floor: 75, affixIds: ["elite"], mechanicTags: ["all-stats-up"] },
  { floor: 77, affixIds: ["all-rounder"], mechanicTags: ["all-roles"] },
  { floor: 78, familyId: "demon-flower", familyLabel: "妖花", affixIds: [], mechanicTags: ["control"] },
  { floor: 80, affixIds: ["puppet"], mechanicTags: ["boss-linked"] },
  { floor: 82, familyId: "law-woman", familyLabel: "律法女娲", affixIds: [], mechanicTags: ["high-crit"] },
  { floor: 83, affixIds: ["nimble"], mechanicTags: ["speed-up"] },
  { floor: 85, affixIds: ["guard"], mechanicTags: ["protect"] },
  { floor: 87, affixIds: ["demonic"], mechanicTags: ["damage-up"] },
  { floor: 88, familyId: "golden-arhat", familyLabel: "金身罗汉", affixIds: [], mechanicTags: ["healer-protector"] },
  { floor: 90, affixIds: ["flower-queen"], mechanicTags: ["seal-output"] },
];

interface TowerLineup {
  boss: [SectId, string];
  minions: readonly [SectId, string][];
}

/** Ten small lineup templates; the floor catalog rotates them deterministically by floor position so a ten-floor tier never reuses one lineup throughout. */
const TOWER_LINEUP_VARIANTS: readonly TowerLineup[] = _config.lineupVariants.map(v => ({
  boss: [v.boss[0] as SectId, v.boss[1]] as [SectId, string],
  minions: v.minions.map(m => [m[0] as SectId, m[1]] as [SectId, string]),
}));

interface TowerSpecialFloor {
  name: string;
  monsterFamilies: readonly [string, ...string[]];
  monsterFamilyLabel: string;
  mechanicTags: readonly string[];
  referenceFacts: readonly string[];
  unitLabels: readonly string[];
  source: TowerFloorSource;
  lineupIndex: number;
}

/** Key lineups for 101-130 and the top floor that the sources confirm; all other floors stay explicitly marked as project arrangements. */
const TOWER_SPECIAL_FLOORS: Readonly<Record<number, TowerSpecialFloor>> = _config.specialFloors as Readonly<Record<number, TowerSpecialFloor>>;

type TowerMechanicAssignments = Readonly<Record<number, readonly TowerMechanicId[]>>;

/**
 * Mechanics use materialized unitLabels seat indices: heroes 0-4, summons 5-9.
 * Unlisted seats have no mechanic. The table covers only accepted milestones.
 */
const TOWER_MECHANIC_ASSIGNMENTS: Readonly<Record<number, TowerMechanicAssignments>> = Object.fromEntries(
  Object.entries(_config.mechanicAssignments).map(([floor, seats]) => [
    Number(floor),
    Object.fromEntries(
      Object.entries(seats).map(([seat, mechanics]) => [Number(seat), mechanics as readonly TowerMechanicId[]])
    ) as TowerMechanicAssignments,
  ])
) as Readonly<Record<number, TowerMechanicAssignments>>;

/**
 * Each five-floor group follows one four-step real mechanic sequence: floors 1-4 add them step by
 * step and floor 5 combines them. The 30 groups cycle 10 boss sequences three times; the last two
 * cycles also raise summon skill books and active skill tiers, so the same label set is not just
 * copied over 150 floors.
 */
const TOWER_GROUP_MECHANIC_SEQUENCES: readonly (readonly TowerMechanicId[])[] = _config.groupMechanicSequences as readonly (readonly TowerMechanicId[])[];

interface TowerSummonCurriculum {
  skillIds: readonly string[];
  abilityIds: readonly string[];
  traits: readonly SummonTrait[];
}

/** Existing summon-book and summon-only action IDs, unlocked by ten-group tier. */
const TOWER_SUMMON_CURRICULUM: readonly TowerSummonCurriculum[] = _config.summonCurriculum.map(c => ({
  skillIds: c.skillIds,
  abilityIds: c.abilityIds,
  traits: c.traits as readonly SummonTrait[],
}));

function towerFiveFloorGroup(floor: number): number {
  return Math.floor((clampTowerFloor(floor) - TOWER_MIN_FLOOR) / TOWER_BOSS_FLOOR_INTERVAL);
}

function towerGroupMechanicPreview(floor: number): readonly TowerMechanicId[] {
  const clamped = clampTowerFloor(floor);
  const stage = (clamped - TOWER_MIN_FLOOR) % TOWER_BOSS_FLOOR_INTERVAL;
  const sequence = TOWER_GROUP_MECHANIC_SEQUENCES[towerFiveFloorGroup(clamped) % TOWER_GROUP_MECHANIC_SEQUENCES.length];
  return sequence.slice(0, stage === TOWER_BOSS_FLOOR_INTERVAL - 1 ? sequence.length : stage + 1);
}

function towerSummonProgressionForFloor(floor: number): TowerSummonCurriculum {
  const clamped = clampTowerFloor(floor);
  const group = towerFiveFloorGroup(clamped);
  const stage = (clamped - TOWER_MIN_FLOOR) % TOWER_BOSS_FLOOR_INTERVAL;
  const curriculum = TOWER_SUMMON_CURRICULUM[Math.min(
    TOWER_SUMMON_CURRICULUM.length - 1,
    Math.floor(group / TOWER_GROUP_MECHANIC_SEQUENCES.length),
  )];
  const count = stage === TOWER_BOSS_FLOOR_INTERVAL - 1
    ? curriculum.skillIds.length
    : Math.ceil((stage + 1) * curriculum.skillIds.length / 4);
  return {
    skillIds: curriculum.skillIds.slice(0, count),
    abilityIds: curriculum.abilityIds.slice(0, Math.min(count, curriculum.abilityIds.length)),
    traits: stage === TOWER_BOSS_FLOOR_INTERVAL - 1 ? [...curriculum.traits] : [],
  };
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function uniqueMechanics(values: readonly TowerMechanicId[]): TowerMechanicId[] {
  return [...new Set(values)];
}

function firstAppearancesThrough(floor: number): TowerFirstAppearance[] {
  return TOWER_FIRST_APPEARANCES.filter((entry) => entry.floor <= floor);
}

function familyLabelFor(id: string): string {
  for (const entry of TOWER_FIRST_APPEARANCES) {
    if (entry.familyId === id && entry.familyLabel) {
      return entry.familyLabel;
    }
  }
  const special = Object.values(TOWER_SPECIAL_FLOORS).find((entry) => entry.monsterFamilies.includes(id));
  return special?.monsterFamilyLabel ?? id;
}

function floorLineup(floor: number): TowerLineup {
  const bossFloor = (towerFiveFloorGroup(floor) + 1) * TOWER_BOSS_FLOOR_INTERVAL;
  const index = TOWER_SPECIAL_FLOORS[bossFloor]?.lineupIndex
    ?? (towerFiveFloorGroup(floor) % TOWER_LINEUP_VARIANTS.length);
  return TOWER_LINEUP_VARIANTS[index];
}

/** Preserve exact seat assignments while carrying earlier preview steps into the composed Boss floor. */
function towerMechanicsForFloor(floor: number, unitCount: number): TowerMechanicId[][] {
  const clamped = clampTowerFloor(floor);
  const groupStart = towerFiveFloorGroup(clamped) * TOWER_BOSS_FLOOR_INTERVAL + TOWER_MIN_FLOOR;
  const mechanicsBySeat = Array.from({ length: unitCount }, () => [] as TowerMechanicId[]);
  const bossFloor = groupStart + 4;
  const specialAssignments = TOWER_SPECIAL_FLOORS[bossFloor] && TOWER_MECHANIC_ASSIGNMENTS[bossFloor];
  if (specialAssignments) {
    const entries = Object.entries(specialAssignments);
    const stage = clamped - groupStart;
    entries.forEach(([seat, mechanics], index) => {
      if (stage >= Math.min(3, Math.floor(index * 4 / entries.length))) {
        // Advanced spell crit documented in the sources belongs only to the matching seat on the boss floor and is not inherited by the preview floors 1-4.
        mechanicsBySeat[Number(seat)] = mechanics.filter((mechanic) => (
          mechanic !== "spell-critical" || clamped === bossFloor
        ));
      }
    });
    if (mechanicsBySeat.some(mechanics => mechanics.includes("puppet-owner"))) {
      for (const [seat, mechanics] of entries) {
        if (mechanics.includes("puppet")) mechanicsBySeat[Number(seat)] = uniqueMechanics([
          ...mechanicsBySeat[Number(seat)], "puppet",
        ]);
      }
    }
    return mechanicsBySeat;
  }
  for (let candidateFloor = groupStart; candidateFloor <= clamped; candidateFloor += 1) {
    const assignments = TOWER_MECHANIC_ASSIGNMENTS[candidateFloor] ?? {};
    for (const [seat, mechanics] of Object.entries(assignments)) {
      const index = Number(seat);
      if (index >= 0 && index < mechanicsBySeat.length) {
        mechanicsBySeat[index] = uniqueMechanics([...mechanicsBySeat[index], ...mechanics]);
      }
    }
  }
  towerGroupMechanicPreview(clamped).forEach((mechanic, step) => {
    const seat = mechanic === "puppet" ? 5 : step;
    mechanicsBySeat[seat] = uniqueMechanics([...mechanicsBySeat[seat], mechanic]);
    if (mechanic === "puppet-owner") {
      mechanicsBySeat[5] = uniqueMechanics([...mechanicsBySeat[5], "puppet"]);
    }
  });
  // Blood sweat is self HP loss; bleeding strike separately applies damage over time to the opponent, and the two must not be mixed.
  mechanicsBySeat.forEach((mechanics) => {
    if (mechanics.includes("blood-sweat")) mechanics.push("bleeding-strike");
  });
  return mechanicsBySeat;
}

function materializeTowerFloor(floor: number): TowerFloorDefinition {
  const tier = getTowerTier(floor);
  const groupBoss = (towerFiveFloorGroup(floor) + 1) * TOWER_BOSS_FLOOR_INTERVAL;
  const bossSpecial = TOWER_SPECIAL_FLOORS[groupBoss];
  const directSpecial = TOWER_SPECIAL_FLOORS[floor];
  const special = directSpecial ?? bossSpecial;
  const isProjectPreview = !directSpecial && bossSpecial !== undefined;
  const appearances = firstAppearancesThrough(floor);
  const latestFamily = [...appearances].reverse().find((entry) => entry.familyId);
  const historicalFamilyIds = appearances
    .flatMap((entry) => entry.familyId ? [entry.familyId] : [])
    .filter((id, index, all) => all.indexOf(id) === index);
  const generatedFamilies = uniqueStrings([
    ...(latestFamily?.familyId ? [latestFamily.familyId] : []),
    ...historicalFamilyIds.filter((_, index) => (floor + index) % 4 === 0).slice(-2),
  ]);
  const monsterFamilies = special?.monsterFamilies ?? (generatedFamilies.length > 0 ? generatedFamilies : ["white-bear"]);
  const monsterFamily = monsterFamilies[0];
  const familyLabel = special?.monsterFamilyLabel ?? familyLabelFor(monsterFamily);
  const exactAppearance = appearances.find((entry) => entry.floor === floor);
  const activeAffixes = appearances.flatMap((entry) => entry.affixIds);
  const affixes = uniqueStrings([
    ...(exactAppearance?.affixIds ?? []),
    ...activeAffixes.filter((_, index) => (floor + index) % 5 === 0).slice(-3),
  ]);
  const mechanicTags = uniqueStrings([
    "five-by-five",
    ...(exactAppearance?.mechanicTags ?? []),
    ...(special?.mechanicTags ?? []),
  ]);
  const lineup = floorLineup(floor);
  const bossFloor = isTowerBossFloor(floor);
  const name = isProjectPreview
    ? `${bossSpecial!.name}·第${floor}层预演`
    : special?.name ?? `${tier.name}·第${floor}层·${familyLabel}`;
  const referenceFacts = isProjectPreview
    ? [`本层是第${groupBoss}层守关机制的项目预演，并非原作该层阵容。`]
    : special?.referenceFacts ?? [
    ...(exactAppearance?.familyLabel ? [`第${floor}层首次出现${exactAppearance.familyLabel}`] : []),
    ...((exactAppearance?.affixIds ?? []).map((affixId) => `第${floor}层首次出现词缀 ${affixId}`)),
  ];
  const source = isProjectPreview ? "project-authored" : special?.source ?? "project-authored";
  const unitLabels = special?.unitLabels ?? [
    `${familyLabel}${bossFloor ? "·守关" : "·首领"}`,
    ...Array.from({ length: 4 }, (_, index) => `${familyLabel}·巡行${index + 1}`),
    ...Array.from({ length: 5 }, (_, index) => `${familyLabel}的兽·${index + 1}`),
  ];
  // The existing boss mechanic table is arranged for ten catalog seats; take it with full seats first, then trim to the actual seats in the sources.
  const towerMechanics = towerMechanicsForFloor(floor, Math.max(unitLabels.length, 10)).slice(0, unitLabels.length);
  // The rich man is a round-start fanjian configured for the real affix role and adds no field-wide effect to other units on the floor.
  unitLabels.forEach((label, index) => {
    if (label.includes("富豪")) {
      towerMechanics[index] = uniqueMechanics([...towerMechanics[index], "rich-counterplot"]);
    }
    if (floor === 130 && label.includes("好赌")) {
      towerMechanics[index] = uniqueMechanics([...towerMechanics[index], "spell-critical"]);
    }
  });
  if (floor >= 101 && towerMechanics.length > 0) {
    // Advanced miracle only clears debuffs applied by enemies, not the entry sleep of the unit's own drunkard or night watchman.
    const lastSeat = Math.min(9, towerMechanics.length - 1);
    towerMechanics[lastSeat] = uniqueMechanics([...towerMechanics[lastSeat], "miracle-cleanse"]);
  }

  return {
    floor,
    id: `tower-floor-${String(floor).padStart(3, "0")}`,
    name,
    monsterFamily,
    monsterFamilies,
    monsterFamilyLabel: familyLabel,
    affixes,
    mechanicTags,
    referenceFacts,
    tier: towerFloorTier(floor),
    source,
    bossLabel: `${familyLabel}${bossFloor ? "·守关" : ""}`,
    minionLabel: `${familyLabel}·巡行`,
    unitLabels,
    towerMechanics,
    boss: lineup.boss,
    minions: lineup.minions,
  };
}

/** Materializes exactly 150 entries at runtime; depends on no randomness or startup state. */
export const TOWER_FLOORS: readonly TowerFloorDefinition[] = Object.freeze(
  Array.from({ length: TOWER_FLOOR_COUNT }, (_, index) => materializeTowerFloor(index + TOWER_MIN_FLOOR)),
);

/** A plainer alias for catalog and admin reads. */
export const TOWER_FLOOR_DEFINITIONS = TOWER_FLOORS;

export function getTowerFloor(floor: number): TowerFloorDefinition {
  return TOWER_FLOORS[clampTowerFloor(floor) - TOWER_MIN_FLOOR];
}

export function getTowerTier(floor: number): TowerTierDefinition {
  const clamped = clampTowerFloor(floor);
  const tier = TOWER_TIERS.find((candidate) => clamped <= candidate.maxFloor);
  if (!tier) {
    throw new Error(`没有覆盖第 ${floor} 层的塔层档位。`);
  }
  return tier;
}

export interface TowerFloorReward {
  silver: number;
  experience: number;
}

/**
 * Silver and experience per floor rise linearly with the floor and double on boss floors; boss
 * floor items are drawn by the server from the prize pool by floor. Rewards are granted the moment
 * the floor is cleared, without leaving the palace.
 */
export function towerFloorReward(floor: number): TowerFloorReward {
  const clamped = clampTowerFloor(floor);
  const multiplier = isTowerBossFloor(clamped) ? 2 : 1;
  return {
    silver: Math.round((720 + clamped * 180) * multiplier),
    experience: Math.round((200 + clamped * 120) * multiplier),
  };
}

const TOWER_HERO_MODELS = ["2010", "2014"];
// These five existing reference-pack actors each provide idle/run/cast/attack/hit
// in all eight directions. Reuse them for the playable V1 instead of the older
// four-action enemy aliases; floor-specific labels still carry the monster identity.
const TOWER_SUMMON_MODELS = [
  "mhxy-2076",
  "night-rakshasa",
  "painted-soul",
  "heavenly-soldier",
  "black-mountain-demon",
];

/** Boss floors use summon skin appearances instead (appearance only; name, sect, and mechanics stay); models are in skins.json. */
const TOWER_BOSS_SKIN_MODELS: Readonly<Record<number, string>> = {
  10: "1565-101", // yushi: yiren hongzhuang
  40: "1695-101", // huahun: zhumo guihong
  95: "1530-101", // jinshen luohan: fuhu luohan
  125: "1560-101", // jinshen luohan: fo ben wuxiang
  135: "4010-101", // jinshen luohan: youye xingke
  145: "3027-101", // jinshen luohan: zhenyou shenkai
};

/** Native models by name: monsters of one kind share a model, and monsters with the same name and kind as in Panlong tower use the same one. */
const TOWER_LABEL_MODELS: readonly (readonly [keyword: string, modelId: string])[] = [
  ["葫芦", "gourd-baby"], ["金身罗汉", "golden-arhat"], ["鬼将", "mhxy-2076"], ["夜罗刹", "night-rakshasa"],
  ["画魂", "painted-soul"], ["天兵", "heavenly-soldier"], ["白熊", "white-bear"],
  ["治疗貂", "1325"], ["雨师", "1565"], ["蚌精", "1355"], ["狂豹", "1789"], ["雷鸟", "1525"], ["神猿", "1085"], ["猴子", "1085"],
  ["幽莹娃娃", "1380"], ["混沌兽", "1030"], ["巴蛇", "1135"], ["蛇魅", "1135"], ["曼珠", "1310"], ["妖花", "1310"],
  ["噬天虎", "1625"], ["律法女娲", "1445"], ["野猪", "1010"], ["龙龟", "1000"], ["前锋球", "4010"],
  ["幽魂", "1160"], ["幽灵", "1160"], ["和尚", "golden-arhat"], ["塔门", "2014"], ["看守", "2010"],
];

function towerModelForLabel(label: string, fallback: string): string {
  return TOWER_LABEL_MODELS.find(([keyword]) => label.includes(keyword))?.[1] ?? fallback;
}

/** Replaced with WEGO sects by role, without copying Fantasy Westward Journey skill ids. */
/** Sect and path of a seat in the catalog; the path only sets the monster's battle role and is also shown in the per-floor list. */
export function towerSectForSeat(definition: TowerFloorDefinition, seat: number): [SectId, string] {
  const label = definition.unitLabels[seat];
  if (label.includes("更夫")) return ["wuliang", "recovery"];
  if (label.includes("百姓")) return ["qixing_fangcun", "talisman_guard"];
  if (label.includes("护卫") || label.includes("金身罗汉")) return ["nanhai_putuo", "compassion"];
  if (label.includes("混沌兽")) return ["mowang_shan", "eruption"];
  if (label.includes("前锋球")) return ["lingxiao_tiangong", "wind_lightning"];
  if (label.includes("蚌精")) return ["donghai_longgong", "tidal_wave"];
  if (label.includes("酒鬼") || label.includes("莽夫")) return ["wanshou_ling", "cleave"];
  if (label.includes("富豪")) return ["wuliang", "benediction"];
  if (label.includes("捕快") || label.includes("狂豹") || label.includes("武士")) return ["tiance", "breakthrough"];
  if (label.includes("飞贼") || label.includes("刺客")) return ["tianmo_li", "shadow_strike"];
  if (label.includes("葫芦")) return ["pansi_ling", "silk_bind"];
  if (label.includes("妖花") || label.includes("谋士")) return ["tianmo_li", "swift_seal"];
  if (label.includes("傀儡") || label.includes("雷鸟")) return ["lingxiao_tiangong", "wind_lightning"];
  return seat === 0 ? definition.boss : definition.minions[(seat - 1) % definition.minions.length];
}

/** Level, tier, and unit id prefix rewritten when guixu borrows a tower floor lineup; normal tower climbs do not pass it. */
export interface TowerEnemyOverrides {
  idPrefix?: string;
  level?: number;
  tier?: number;
}

export function buildTowerEnemyUnits(floor: number, side: UnitState["side"] = "enemy", overrides: TowerEnemyOverrides = {}): UnitState[] {
  const clamped = clampTowerFloor(floor);
  const definition = getTowerFloor(clamped);

  // Some classic lineups have fewer than ten seats. Keep the existing order of up to five hero seats first and the rest in summon seats,
  // so normal ten-seat floors stay unchanged and verified short lineups no longer get monsters added out of nowhere.
  const heroCount = Math.min(5, definition.unitLabels.length);
  const summonCount = definition.unitLabels.length - heroCount;
  const heroes: NpcHeroSpec[] = definition.unitLabels
    .slice(0, heroCount)
    .map((label, index): NpcHeroSpec => {
      const [sectId, pathId] = towerSectForSeat(definition, index);
      // The path in the catalog only sets the monster's battle role; monsters themselves have no path.
      const role = getSectPath(sectId, pathId)!.role;
      if (index === 0) {
        return {
          role: "boss",
          label,
          sectId,
          combatRole: role,
          modelId: TOWER_BOSS_SKIN_MODELS[clamped] ?? towerModelForLabel(label, TOWER_HERO_MODELS[0]),
        };
      }
      return {
        role: role === "control" ? "seal" : role === "support" ? "support" : "output",
        label,
        sectId,
        combatRole: role,
        modelId: towerModelForLabel(label, TOWER_HERO_MODELS[index % TOWER_HERO_MODELS.length]),
      };
    });

  const summonProgression = towerSummonProgressionForFloor(clamped);
  const summons: NpcSummonSpec[] = TOWER_SUMMON_MODELS
    .slice(0, summonCount)
    .map((modelId, index) => {
      const seat = heroCount + index;
      const [sectId, pathId] = towerSectForSeat(definition, seat);
      const role = getSectPath(sectId, pathId)!.role;
      const label = definition.unitLabels[seat];
      return {
        key: `g${index + 1}`,
        label,
        modelId: towerModelForLabel(label, modelId),
        role,
        sectId,
        traits: [...summonProgression.traits],
        skillIds: [...summonProgression.skillIds],
        abilityIds: summonProgression.abilityIds.filter(id => getAbility(id).tags.includes(role === "physical" ? "physical" : "spell")),
      };
    });

  const units = buildNpcSquad(
    {
      idPrefix: overrides.idPrefix ?? `tower-f${clamped}`,
      side,
      level: overrides.level ?? towerFloorLevel(clamped),
      tier: overrides.tier ?? definition.tier,
    },
    { heroes, summons },
  );

  return units.map((unit, index) => {
    // Tower monsters combine sect actions with book passives. The books' panel
    // bonuses must also be materialized; a skill label alone does not roll crits.
    const mechanics = definition.towerMechanics[index] ?? [];
    const skillIds = summonProgression.skillIds.filter(id => (
      (id !== "divine-blessing" || !mechanics.includes("devout-revive"))
      // The floor-110 chaos beast explicitly has advanced spell crit and no advanced spell fluctuation; the matching preview keeps the same role.
      && !(id === "advanced-spell-fluctuation"
        && clamped >= 106 && clamped <= 110 && unit.label.includes("混沌兽"))
    ));
    if (clamped >= 51) skillIds.push("composure");
    if (clamped >= 101) skillIds.push("advanced-poison");
    return withTowerMechanics({ ...unit, skillIds }, mechanics);
  });
}

/**
 * Applies tower mechanics to a unit: tower-specific spell crit adds a skill, crit and spell crit
 * skill books add stats, and stealth, divine protection, light sleep, and spell immunity present
 * on entry become statuses. Panlong tower shares this.
 */
export function withTowerMechanics(unit: UnitState, mechanics: readonly TowerMechanicId[]): UnitState {
  const skillIds = [...(unit.skillIds ?? [])];
  if (mechanics.includes("spell-critical")) skillIds.push("advanced-magic-critical");
  const baseStats = { ...unit.baseStats,
    ...(skillIds.includes("advanced-critical") ? {
      physicalCriticalChanceBps: 2_000, physicalCriticalMultiplierBps: 20_000,
    } : {}),
    ...(skillIds.includes("advanced-magic-critical") ? { magicCriticalChanceBps: 2_000, magicCriticalMultiplierBps: 20_000 } : {}),
  };
  unit = { ...unit, baseStats, skillIds };
  if (unit.kind === "summon" && mechanics.includes("devout-revive")) {
    unit.traits = unit.traits.filter(trait => trait !== "summon.divineBlessing");
  }
  if (mechanics.length === 0) {
    return unit;
  }

  const statuses = [...unit.statuses];
  if (mechanics.includes("assassin-stealth")) {
    statuses.push({ statusId: "stealthed", sourceId: unit.id, remainingRounds: 2 });
  }
  if (mechanics.includes("devout-revive")) {
    statuses.push({
      statusId: "divineBlessing",
      sourceId: unit.id,
      remainingRounds: 99,
      hpPercentBps: 3_000,
    });
  }
  if (mechanics.includes("watchman-sleep") || mechanics.includes("drunk-sleep")) {
    statuses.push({ statusId: "lightSleep", sourceId: unit.id, remainingRounds: 3 });
  }
  if (mechanics.includes("magic-immune")) {
    statuses.push({ statusId: "magicImmune", sourceId: unit.id, remainingRounds: 99 });
  }

  return {
    ...unit,
    towerMechanics: [...mechanics],
    statuses,
  };
}

export interface TowerScenario {
  compositionId: CompositionId;
  enemyCompositionId: CompositionId;
  initialState: BattleState;
  /** Neither PVE nor PVP has a round limit. */
  maximumRounds: number | null;
  floor: number;
}

export function createTowerScenario(
  compositionId: CompositionId,
  floor: number,
  options: FiveVFiveScenarioOptions = {},
): TowerScenario {
  return { ...createSingleFloorScenario(compositionId, buildTowerEnemyUnits(floor), options), floor: clampTowerFloor(floor) };
}

/**
 * One-battle-per-floor tower scenario: keeps our five heroes and five summons and swaps in this
 * floor's enemies; summons share their owner's item bar. Shared by the shenmo tower and Panlong tower.
 */
export function createSingleFloorScenario(
  compositionId: CompositionId,
  enemies: readonly UnitState[],
  options: FiveVFiveScenarioOptions = {},
): Omit<TowerScenario, "floor"> {
  const base = createFiveVFiveScenario(compositionId, "pve", options);
  const units: Record<string, UnitState> = {};
  for (const unit of Object.values(base.initialState.units)) {
    if (unit.side !== "enemy") {
      units[unit.id] = unit;
    }
  }
  for (const unit of enemies) {
    units[unit.id] = unit;
  }
  const heroSlots = ["seal", "support", "physical-a", "physical-b", "magic"];
  const summonIds = ["ours-summon-a", "ours-summon-b", "ours-summon-c", "ours-summon-d", "ours-summon-ghost"];
  summonIds.forEach((id, index) => {
    const summon = units[id];
    const owner = units[`ours-${heroSlots[index]}`];
    if (!summon || summon.kind !== "summon" || !owner?.combatItemSlots) return;
    summon.combatItemOwnerId = owner.id;
    summon.combatItemSlots = owner.combatItemSlots.map(slot => slot ? { ...slot } : null);
    summon.abilityIds = [...new Set([...(summon.abilityIds ?? []), "useItem"])];
  });

  return {
    compositionId: base.compositionId,
    enemyCompositionId: base.enemyCompositionId,
    initialState: {
      mode: "pve",
      round: 1,
      ...(base.initialState.time ? { time: base.initialState.time } : {}),
      units,
    },
    maximumRounds: null,
  };
}

