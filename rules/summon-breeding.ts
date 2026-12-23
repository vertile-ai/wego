import {
  assertProbabilityBps,
  drawUniformInt,
  rollChance,
  type ProbabilityBps,
  type Uint32Source,
} from "../battle/probability";
import type { SummonAptitudes } from "./summon-rules";

export const SUMMON_BREEDING_MIN_LEVEL = 30;
export const SUMMON_SPECIES_SELECTION_CHANCE_BPS = 5_000;
export const DEFAULT_SUMMON_SKILL_INHERITANCE_CHANCE_BPS = 4_000;
export const SUMMON_GROWTH_PRECISION = 1_000;
import { SUMMON_APTITUDE_MIN } from "./summon-rules";
import { SUMMON_GROWTH_CAP } from "./summon-growth";

/**
 * Mutually exclusive skill groups, by skill id. One summon cannot hold skills from both sides of a group;
 * the basic and advanced skill on the same side can coexist.
 */
export const SUMMON_SKILL_CONFLICTS: ReadonlyArray<readonly [readonly string[], readonly string[]]> = [
  // WEGO setting: of the four survival families only life-saving and ghost can coexist.
  [["ghost", "advanced-ghost"], ["basic-divine-blessing", "divine-blessing"]],
  [["life-saving", "advanced-life-saving"], ["basic-divine-blessing", "divine-blessing"]],
  [["unyielding", "advanced-unyielding"], ["basic-divine-blessing", "divine-blessing"]],
  [["unyielding", "advanced-unyielding"], ["life-saving", "advanced-life-saving"]],
  [["unyielding", "advanced-unyielding"], ["ghost", "advanced-ghost"]],
  [["sluggish"], ["agility", "advanced-agility"]],
];

const SUMMON_APTITUDE_KEYS = ["attack", "defense", "speed", "magic", "health"] as const;
type SummonAptitudeKey = typeof SUMMON_APTITUDE_KEYS[number];

export interface SummonBreedingParent {
  id: string;
  speciesId: string;
  speciesName: string;
  level: number;
  /** Skills every member of the species has; always kept when the offspring is of this species. */
  innateSkillIds: readonly string[];
  /** Species defaults remain fixed when books replace a parent's innate skills. */
  speciesInnateSkillIds?: readonly string[];
  /** Current skills other than the innate ones. */
  skillIds: readonly string[];
  /** When present, breeding also generates the growth and aptitudes of the offspring. */
  aptitudes?: SummonAptitudes;
  growth?: number;
  isVariant?: boolean;
  isRare?: boolean;
  isLocked?: boolean;
  hasEquipment?: boolean;
}

export interface SummonBreedingProfile {
  /** Lowest level at which a summon can be a parent. */
  minimumParentLevel: number;
  /** Chance that the offspring takes the species of the first parent; otherwise it takes the second. */
  speciesSelectionChanceBps: ProbabilityBps;
  /** Chance that each candidate skill is inherited, rolled independently. */
  skillInheritanceChanceBps: ProbabilityBps;
  /**
   * Offspring aptitude is drawn from [lower parent, maximum] with discrete bell weights centred on the midpoint, with a
   * standard deviation of one fifth of the span. The maximum is the higher parent + aptitudeOvershoot, up to
   * aptitudeCap. A parent already above aptitudeCap is itself the maximum and is not pushed down.
   */
  aptitudeOvershoot: number;
  aptitudeCap: number;
  /** Offspring growth = mean parent growth * U[min, max], then capped. */
  growthMinimumMultiplierBps: number;
  growthMaximumMultiplierBps: number;
  growthCap: number;
  /** Precision of offspring growth; 1000 keeps three decimals. */
  growthPrecision: number;
}

/** WEGO settings; they differ from the reference game, for example in the species odds. */
export const DEFAULT_SUMMON_BREEDING_PROFILE: SummonBreedingProfile = {
  minimumParentLevel: SUMMON_BREEDING_MIN_LEVEL,
  speciesSelectionChanceBps: SUMMON_SPECIES_SELECTION_CHANCE_BPS,
  skillInheritanceChanceBps: DEFAULT_SUMMON_SKILL_INHERITANCE_CHANCE_BPS,
  aptitudeOvershoot: 50,
  aptitudeCap: 1_600,
  growthMinimumMultiplierBps: 9_600,
  growthMaximumMultiplierBps: 10_200,
  growthCap: SUMMON_GROWTH_CAP,
  growthPrecision: SUMMON_GROWTH_PRECISION,
};

export interface SummonSkillCountProbability {
  skillCount: number;
  probability: number;
}

export interface SummonBreedingBranchPreview {
  selectedParentId: string;
  offspringSpeciesId: string;
  offspringSpeciesName: string;
  speciesProbability: number;
  innateSkillIds: string[];
  inheritedCandidateSkillIds: string[];
  aptitudeRanges?: Partial<Record<SummonAptitudeKey, { minimum: number; maximum: number }>>;
  growthRange?: { minimum: number; maximum: number };
  /** Highest reachable skill count: innate skills plus every candidate that fits. */
  maximumSkillCount: number;
  expectedSkillCount: number;
  distribution: SummonSkillCountProbability[];
}

export interface SummonBreedingPreview {
  minimumParentLevel: number;
  speciesSelectionChanceBps: ProbabilityBps;
  skillInheritanceChanceBps: ProbabilityBps;
  growthPrecision: number;
  branches: SummonBreedingBranchPreview[];
  maximumSkillCount: number;
  expectedSkillCount: number;
  distribution: SummonSkillCountProbability[];
}

export type SummonBreedingTrace =
  | {
      type: "SpeciesSelected";
      selectedParentId: string;
      selectedSpeciesId: string;
      probabilityBps: ProbabilityBps;
      rollBps: number;
    }
  | {
      type: "InnateSkillKept";
      skillId: string;
    }
  | {
      type: "SkillInheritanceRolled";
      skillId: string;
      sourceParentIds: string[];
      probabilityBps: ProbabilityBps;
      rollBps: number;
      success: boolean;
    }
  | {
      type: "SkillConflictBlocked";
      skillId: string;
      conflictingSkillId: string;
    }
  | {
      type: "SkillDuplicateDropped";
      skillId: string;
    }
  | {
      type: "OffspringAptitudeRolled";
      aptitude: SummonAptitudeKey;
      minimum: number;
      maximum: number;
      roll: number;
      value: number;
    }
  | {
      type: "OffspringGrowthRolled";
      minimum: number;
      maximum: number;
      precision: number;
      roll: number;
      value: number;
    };

export interface SummonBreedingOffspring {
  speciesId: string;
  speciesName: string;
  level: 0;
  innateSkillIds: string[];
  skillIds: string[];
  aptitudes?: SummonAptitudes;
  growth?: number;
  isVariant: false;
}

export interface SummonBreedingResult {
  offspring: SummonBreedingOffspring;
  branch: SummonBreedingBranchPreview;
  trace: SummonBreedingTrace[];
}

/** Position in the conflict groups: which group and which side. */
interface ConflictSide {
  group: number;
  side: 0 | 1;
}

/**
 * Calculates the two possible species branches without consuming RNG.
 *
 * Mandatory skills of the offspring species are fixed. Every other unique
 * parent skill is judged in order with the same chance; a skill whose conflict
 * partner is already on the offspring is skipped without a roll.
 */
export function calculateSummonBreedingPreview(
  parents: readonly [SummonBreedingParent, SummonBreedingParent],
  profile: SummonBreedingProfile = DEFAULT_SUMMON_BREEDING_PROFILE,
): SummonBreedingPreview {
  const validatedParents = validateRequest(parents, profile);
  const speciesProbability = profile.speciesSelectionChanceBps / 10_000;
  const branches = [
    { ...createBranchPreview(validatedParents[0], validatedParents[1], profile), speciesProbability },
    { ...createBranchPreview(validatedParents[1], validatedParents[0], profile), speciesProbability: 1 - speciesProbability },
  ];
  const merged = new Map<number, number>();
  for (const branch of branches) {
    for (const entry of branch.distribution) {
      merged.set(
        entry.skillCount,
        (merged.get(entry.skillCount) ?? 0) + entry.probability * branch.speciesProbability,
      );
    }
  }

  return {
    minimumParentLevel: profile.minimumParentLevel,
    speciesSelectionChanceBps: profile.speciesSelectionChanceBps,
    skillInheritanceChanceBps: profile.skillInheritanceChanceBps,
    growthPrecision: profile.growthPrecision,
    branches,
    maximumSkillCount: Math.max(...branches.map((branch) => branch.maximumSkillCount)),
    expectedSkillCount: branches.reduce(
      (total, branch) => total + branch.expectedSkillCount * branch.speciesProbability,
      0,
    ),
    distribution: sortedDistribution(merged),
  };
}

/**
 * Produces one offspring from two valid parents and an injected replayable RNG.
 * The caller owns the random source, so the operation is deterministic for a
 * given parent pair, profile, and source sequence.
 */
export function breedSummons(
  parents: readonly [SummonBreedingParent, SummonBreedingParent],
  source: Uint32Source,
  profile: SummonBreedingProfile = DEFAULT_SUMMON_BREEDING_PROFILE,
): SummonBreedingResult {
  const validatedParents = validateRequest(parents, profile);
  const speciesRoll = rollChance(source, profile.speciesSelectionChanceBps);
  const selectedParent = speciesRoll.success ? validatedParents[0] : validatedParents[1];
  const otherParent = speciesRoll.success ? validatedParents[1] : validatedParents[0];
  const branch = {
    ...createBranchPreview(selectedParent, otherParent, profile),
    speciesProbability: speciesRoll.success
      ? profile.speciesSelectionChanceBps / 10_000
      : 1 - profile.speciesSelectionChanceBps / 10_000,
  };
  const trace: SummonBreedingTrace[] = [
    {
      type: "SpeciesSelected",
      selectedParentId: selectedParent.id,
      selectedSpeciesId: selectedParent.speciesId,
      probabilityBps: profile.speciesSelectionChanceBps,
      rollBps: speciesRoll.rollBps,
    },
  ];

  const skillIds = [...branch.innateSkillIds];
  for (const skillId of branch.innateSkillIds) {
    trace.push({ type: "InnateSkillKept", skillId });
  }

  // Roll every candidate of both parents first, then drop duplicates and conflicts in order.
  const inherited: string[] = [];
  for (const skillId of branch.inheritedCandidateSkillIds) {
    const roll = rollChance(source, profile.skillInheritanceChanceBps);
    const sourceParentIds = validatedParents
      .filter((parent) => currentSkillIds(parent).includes(skillId))
      .map((parent) => parent.id);
    trace.push({
      type: "SkillInheritanceRolled",
      skillId,
      sourceParentIds,
      ...roll,
    });
    if (roll.success) {
      inherited.push(skillId);
    }
  }
  for (const skillId of inherited) {
    if (skillIds.includes(skillId)) {
      trace.push({ type: "SkillDuplicateDropped", skillId });
      continue;
    }
    const conflictingSkillId = skillIds.find((owned) => skillsConflict(owned, skillId));
    if (conflictingSkillId !== undefined) {
      trace.push({ type: "SkillConflictBlocked", skillId, conflictingSkillId });
      continue;
    }
    skillIds.push(skillId);
  }

  const generated = rollOffspringDetails(selectedParent, otherParent, source, profile, trace);

  return {
    offspring: {
      speciesId: selectedParent.speciesId,
      speciesName: selectedParent.speciesName,
      level: 0,
      innateSkillIds: [...branch.innateSkillIds],
      skillIds,
      ...(generated.aptitudes === undefined ? {} : { aptitudes: generated.aptitudes }),
      ...(generated.growth === undefined ? {} : { growth: generated.growth }),
      isVariant: false,
    },
    branch,
    trace,
  };
}

function createBranchPreview(
  selectedParent: SummonBreedingParent,
  otherParent: SummonBreedingParent,
  profile: SummonBreedingProfile,
): Omit<SummonBreedingBranchPreview, "speciesProbability"> {
  const innateSkillIds = unique(selectedParent.speciesInnateSkillIds ?? selectedParent.innateSkillIds);
  const innateSet = new Set(innateSkillIds);
  // Non-innate skills of the selected parent, then all skills of the other one. A shared skill is rolled once per parent.
  const inheritedCandidateSkillIds = [
    ...unique(selectedParent.skillIds),
    ...unique(currentSkillIds(otherParent)),
  ].filter((skillId) => !innateSet.has(skillId));
  const distribution = skillCountDistribution(
    innateSkillIds,
    inheritedCandidateSkillIds,
    profile.skillInheritanceChanceBps,
  );
  const aptitudeRanges = calculateAptitudeRanges(selectedParent, otherParent, profile);
  const growthRange = calculateGrowthRange(selectedParent, otherParent, profile);

  return {
    selectedParentId: selectedParent.id,
    offspringSpeciesId: selectedParent.speciesId,
    offspringSpeciesName: selectedParent.speciesName,
    innateSkillIds,
    inheritedCandidateSkillIds,
    ...(aptitudeRanges === undefined ? {} : { aptitudeRanges }),
    ...(growthRange === undefined ? {} : { growthRange }),
    maximumSkillCount: theoreticalMaximum(innateSkillIds, inheritedCandidateSkillIds),
    expectedSkillCount: distribution.reduce(
      (total, entry) => total + entry.skillCount * entry.probability,
      0,
    ),
    distribution,
  };
}

/**
 * Exact distribution of the skill count. Rolling every candidate and then dropping duplicates and conflicts in order
 * equals rolling in order and discarding a success that is already present or blocked. The state holds the count, the
 * side taken in each conflict group, and the kept skills that appear again later.
 */
function skillCountDistribution(
  innateSkillIds: readonly string[],
  candidateSkillIds: readonly string[],
  skillInheritanceChanceBps: ProbabilityBps,
): SummonSkillCountProbability[] {
  const chance = skillInheritanceChanceBps / 10_000;
  const initialSides: Array<0 | 1 | null> = SUMMON_SKILL_CONFLICTS.map(() => null);
  for (const skillId of innateSkillIds) {
    for (const position of conflictSides(skillId)) initialSides[position.group] = position.side;
  }

  const repeated = new Set(candidateSkillIds.filter((skillId, index) => candidateSkillIds.indexOf(skillId) !== index));
  type State = { count: number; sides: Array<0 | 1 | null>; kept: string[]; probability: number };
  let states = new Map<string, State>();
  const addState = (target: typeof states, count: number, sides: Array<0 | 1 | null>, kept: string[], probability: number) => {
    if (probability === 0) return;
    const key = `${count}|${sides.join(",")}|${kept.join(",")}`;
    const existing = target.get(key);
    if (existing) existing.probability += probability;
    else target.set(key, { count, sides, kept, probability });
  };
  addState(states, innateSkillIds.length, initialSides, [], 1);

  for (const skillId of candidateSkillIds) {
    const positions = conflictSides(skillId);
    const next: typeof states = new Map();
    for (const state of states.values()) {
      const dropped = state.kept.includes(skillId)
        || positions.some(position => state.sides[position.group] !== null && state.sides[position.group] !== position.side);
      if (dropped) {
        addState(next, state.count, state.sides, state.kept, state.probability);
        continue;
      }
      const successSides = state.sides.map((side, group) => positions.find(position => position.group === group)?.side ?? side);
      const successKept = repeated.has(skillId) ? [...state.kept, skillId].sort() : state.kept;
      addState(next, state.count + 1, successSides, successKept, state.probability * chance);
      addState(next, state.count, state.sides, state.kept, state.probability * (1 - chance));
    }
    states = next;
  }

  const byCount = new Map<number, number>();
  for (const state of states.values()) {
    byCount.set(state.count, (byCount.get(state.count) ?? 0) + state.probability);
  }
  return sortedDistribution(byCount);
}

/** Highest skill count that can be reached, whatever the inheritance chance. */
function theoreticalMaximum(
  innateSkillIds: readonly string[],
  candidateSkillIds: readonly string[],
): number {
  // At 50% every reachable state has a positive probability, so the largest count is the maximum.
  const reachable = skillCountDistribution(innateSkillIds, candidateSkillIds, 5_000);
  return reachable[reachable.length - 1].skillCount;
}

function sortedDistribution(byCount: Map<number, number>): SummonSkillCountProbability[] {
  return [...byCount.entries()]
    .sort(([left], [right]) => left - right)
    .map(([skillCount, probability]) => ({ skillCount, probability }));
}

function validateRequest(
  parents: readonly [SummonBreedingParent, SummonBreedingParent],
  profile: SummonBreedingProfile,
): readonly [SummonBreedingParent, SummonBreedingParent] {
  if (parents.length !== 2) {
    throw new Error("召唤兽合宠必须恰好有两只父母。");
  }

  if (parents[0].id === parents[1].id) {
    throw new Error("召唤兽合宠需要两个不同的父母 ID。");
  }

  assertProbabilityBps(profile.speciesSelectionChanceBps);
  assertProbabilityBps(profile.skillInheritanceChanceBps);
  if (!Number.isInteger(profile.growthPrecision) || profile.growthPrecision < 1) {
    throw new Error("growthPrecision 必须是正整数。");
  }
  if (!Number.isInteger(profile.minimumParentLevel) || profile.minimumParentLevel < 0) {
    throw new Error("minimumParentLevel 必须是非负整数。");
  }
  if (
    profile.growthMinimumMultiplierBps > profile.growthMaximumMultiplierBps
  ) {
    throw new Error("合宠倍率区间的下限必须小于等于上限。");
  }
  parents.forEach((parent) => validateParent(parent, profile.minimumParentLevel));
  return parents;
}

function validateParent(parent: SummonBreedingParent, minimumParentLevel: number): void {
  if (!parent.id || !parent.speciesId || !parent.speciesName) {
    throw new Error("合宠的父母召唤兽需要 ID 和种类身份。");
  }

  if (!Number.isInteger(parent.level) || parent.level < minimumParentLevel) {
    throw new Error(
      `召唤兽 ${parent.id} 至少需要 ${minimumParentLevel} 级才能合宠。`,
    );
  }

  if (parent.isVariant) {
    throw new Error(`变异召唤兽 ${parent.id} 不能参与合宠。`);
  }
  if (parent.isRare) {
    throw new Error(`稀有召唤兽 ${parent.id} 不能参与合宠。`);
  }
  if (parent.isLocked) {
    throw new Error(`已锁定的召唤兽 ${parent.id} 不能参与合宠。`);
  }
  if (parent.hasEquipment) {
    throw new Error(`穿戴装备的召唤兽 ${parent.id} 不能参与合宠。`);
  }

  assertUniqueSkillIds(parent.innateSkillIds, parent.id, "天生");
  assertUniqueSkillIds(parent.skillIds, parent.id, "当前");
}

function assertUniqueSkillIds(skillIds: readonly string[], parentId: string, label: string): void {
  if (skillIds.some((skillId) => !skillId)) {
    throw new Error(`召唤兽 ${parentId} 有空的${label}技能 ID。`);
  }

  if (new Set(skillIds).size !== skillIds.length) {
    throw new Error(`召唤兽 ${parentId} 有重复的${label}技能 ID。`);
  }
}

function currentSkillIds(parent: SummonBreedingParent): string[] {
  return [...parent.innateSkillIds, ...parent.skillIds];
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/** Positions of a skill in the conflict groups; one skill can be in several groups. */
function conflictSides(skillId: string): ConflictSide[] {
  return SUMMON_SKILL_CONFLICTS.flatMap(([left, right], group): ConflictSide[] =>
    left.includes(skillId) ? [{ group, side: 0 }] : right.includes(skillId) ? [{ group, side: 1 }] : []);
}

/** Two skills conflict when they are on opposite sides of any group. */
export function skillsConflict(owned: string, candidate: string): boolean {
  return SUMMON_SKILL_CONFLICTS.some(([left, right]) =>
    (left.includes(owned) && right.includes(candidate)) || (right.includes(owned) && left.includes(candidate)));
}

function rollOffspringDetails(
  selectedParent: SummonBreedingParent,
  otherParent: SummonBreedingParent,
  source: Uint32Source,
  profile: SummonBreedingProfile,
  trace: SummonBreedingTrace[],
): { aptitudes?: SummonAptitudes; growth?: number } {
  const aptitudeRanges = calculateAptitudeRollRanges(selectedParent, otherParent, profile);
  const aptitudes: SummonAptitudes = {
    attack: 0,
    defense: 0,
    speed: 0,
  };
  let hasAptitudes = false;

  for (const aptitude of SUMMON_APTITUDE_KEYS) {
    const range = aptitudeRanges[aptitude];
    if (!range) {
      continue;
    }
    const rolled = rollBellInt(source, range.minimum, range.maximum);
    const value = rolled.value;
    aptitudes[aptitude] = value;
    hasAptitudes = true;
    trace.push({
      type: "OffspringAptitudeRolled",
      aptitude,
      minimum: range.minimum,
      maximum: range.maximum,
      roll: rolled.roll,
      value,
    });
  }

  const growthRange = calculateGrowthRollRange(selectedParent, otherParent, profile);
  let growth: number | undefined;
  if (growthRange) {
    const rolled = rollInclusiveInt(source, growthRange.minimum, growthRange.maximum);
    const capped = Math.min(Math.round(profile.growthCap * profile.growthPrecision), rolled.value);
    growth = capped / profile.growthPrecision;
    trace.push({
      type: "OffspringGrowthRolled",
      minimum: growthRange.minimum / profile.growthPrecision,
      maximum: growthRange.maximum / profile.growthPrecision,
      precision: profile.growthPrecision,
      roll: rolled.roll,
      value: growth,
    });
  }

  return {
    ...(hasAptitudes ? { aptitudes } : {}),
    ...(growth === undefined ? {} : { growth }),
  };
}

/** Aptitude ranges to draw from; see `aptitudeOvershoot`. */
function calculateAptitudeRollRanges(
  first: SummonBreedingParent,
  second: SummonBreedingParent,
  profile: SummonBreedingProfile,
): Partial<Record<SummonAptitudeKey, { minimum: number; maximum: number }>> {
  const ranges: Partial<Record<SummonAptitudeKey, { minimum: number; maximum: number }>> = {};
  for (const aptitude of SUMMON_APTITUDE_KEYS) {
    const values = [first.aptitudes?.[aptitude], second.aptitudes?.[aptitude]]
      .filter((value): value is number => value !== undefined);
    if (values.length === 0) {
      continue;
    }
    const low = Math.min(...values);
    const high = Math.max(...values);
    const maximum = Math.max(high, Math.min(profile.aptitudeCap, high + profile.aptitudeOvershoot));
    ranges[aptitude] = {
      minimum: Math.max(SUMMON_APTITUDE_MIN, low),
      maximum: Math.max(SUMMON_APTITUDE_MIN, maximum),
    };
  }
  return ranges;
}

/** Aptitude ranges shown in the preview; the same as the ranges drawn from. */
function calculateAptitudeRanges(
  first: SummonBreedingParent,
  second: SummonBreedingParent,
  profile: SummonBreedingProfile,
): Partial<Record<SummonAptitudeKey, { minimum: number; maximum: number }>> | undefined {
  const rollRanges = calculateAptitudeRollRanges(first, second, profile);
  return Object.keys(rollRanges).length === 0 ? undefined : rollRanges;
}

/** Growth range to draw from before the cap, in units of 1 / growthPrecision. */
function calculateGrowthRollRange(
  first: SummonBreedingParent,
  second: SummonBreedingParent,
  profile: SummonBreedingProfile,
): { minimum: number; maximum: number } | undefined {
  const values = [first.growth, second.growth].filter((value): value is number => value !== undefined);
  if (values.length === 0) {
    return undefined;
  }
  const average = values.reduce((total, value) => total + value, 0) / values.length;
  return {
    minimum: Math.round(average * profile.growthPrecision * profile.growthMinimumMultiplierBps / 10_000),
    maximum: Math.round(average * profile.growthPrecision * profile.growthMaximumMultiplierBps / 10_000),
  };
}

function calculateGrowthRange(
  first: SummonBreedingParent,
  second: SummonBreedingParent,
  profile: SummonBreedingProfile,
): { minimum: number; maximum: number } | undefined {
  const range = calculateGrowthRollRange(first, second, profile);
  if (!range) return undefined;
  const cap = Math.round(profile.growthCap * profile.growthPrecision);
  return {
    minimum: Math.min(cap, range.minimum) / profile.growthPrecision,
    maximum: Math.min(cap, range.maximum) / profile.growthPrecision,
  };
}

/** Draws an integer with bell weights; `roll` is the raw value used to pick from the cumulative weights. */
function rollBellInt(source: Uint32Source, minimum: number, maximum: number): { value: number; roll: number } {
  if (minimum === maximum) return rollInclusiveInt(source, minimum, maximum);
  const midpoint = (minimum + maximum) / 2;
  const deviation = (maximum - minimum) / 5;
  const cumulativeWeights: number[] = [];
  let totalWeight = 0;
  for (let value = minimum; value <= maximum; value += 1) {
    totalWeight += Math.exp(-0.5 * ((value - midpoint) / deviation) ** 2);
    cumulativeWeights.push(totalWeight);
  }
  const roll = drawUniformInt(source, 0x1_0000_0000);
  const target = roll / 0x1_0000_0000 * totalWeight;
  const offset = cumulativeWeights.findIndex((weight) => target < weight);
  return { value: minimum + offset, roll };
}

function rollInclusiveInt(
  source: Uint32Source,
  minimum: number,
  maximum: number,
): { value: number; roll: number } {
  if (!Number.isSafeInteger(minimum) || !Number.isSafeInteger(maximum) || minimum > maximum) {
    throw new Error("召唤兽闭区间的上下限必须是安全整数。");
  }
  const roll = drawUniformInt(source, maximum - minimum + 1);
  return { value: minimum + roll, roll };
}
