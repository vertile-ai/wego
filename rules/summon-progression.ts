import { SUMMON_APTITUDE_MIN } from "./summon-rules";
import {
  assertProbabilityBps,
  drawUniformInt,
  rollChance,
  type Uint32Source,
} from "../battle/probability";
import type { SummonAptitudes, SummonAptitudeRanges } from "./summon-rules";

export type SummonAptitudeKey = "attack" | "defense" | "speed" | "magic" | "health";

export interface SummonYuanxiaoBand {
  maximumCurrent: number;
  minimumIncrease: number;
  maximumIncrease: number;
}

export interface SummonProgressionRules {
  yuanxiao: {
    maximumUses: number;
    aptitudeCap: number;
    bands: readonly SummonYuanxiaoBand[];
  };
  wash: {
    aptitudeMinimumOffset: number;
    aptitudeMaximumOffset: number;
    minimumSkillCount: number;
    variantChanceBps: number;
  };
}

/**
 * The feeding bands follow public material on the reference game, except where noted. The reference game does not
 * publish its washing odds, so the washing values are WEGO settings.
 */
export const DEFAULT_SUMMON_PROGRESSION_RULES: SummonProgressionRules = {
  yuanxiao: {
    maximumUses: 50,
    // Feeding stops at 1550. Aptitudes themselves have no global cap.
    aptitudeCap: 1_550,
    bands: [
      { maximumCurrent: 1_099, minimumIncrease: 5, maximumIncrease: 40 },
      { maximumCurrent: 1_200, minimumIncrease: 25, maximumIncrease: 38 },
      { maximumCurrent: 1_300, minimumIncrease: 18, maximumIncrease: 25 },
      // Desktop feeding observations: fixed +5 from 1400. https://sw.yzz.cn/exp/202102-1631367.shtml
      { maximumCurrent: 1_399, minimumIncrease: 8, maximumIncrease: 15 },
      { maximumCurrent: Number.MAX_SAFE_INTEGER, minimumIncrease: 5, maximumIncrease: 5 },
    ],
  },
  wash: {
    aptitudeMinimumOffset: -120,
    aptitudeMaximumOffset: 120,
    minimumSkillCount: 1,
    // WEGO V1 balance value, independent of the reference game's unpublished rate.
    variantChanceBps: 500,
  },
};

export const DEFAULT_VARIANT_SKILL_IDS = [
  "night-combat",
  "luck",
  "nimble",
  "sturdiness",
  "bravery",
] as const;

export interface YuanxiaoInput {
  aptitude: SummonAptitudeKey;
  currentAptitude: number;
  usedCount: number;
}

export interface YuanxiaoResult {
  aptitude: SummonAptitudeKey;
  previousAptitude: number;
  nextAptitude: number;
  increase: number;
  usedCount: number;
  trace: SummonProgressionTrace;
}

export interface SummonWashInput {
  innateSkillIds: readonly string[];
  skillIds: readonly string[];
  /** Not read by `washSummon`; kept for callers that mark species whose extra variant skills are listed separately. */
  nativeSkillPoolOnly?: boolean;
  /** Candidates for the extra variant skill. Omit for the default pool; an empty array adds no skill. */
  variantSkillIds?: readonly string[];
  /** Centre of the roll when the species has no range. Pass the species baseline so repeated washing does not drift. */
  aptitudes: SummonAptitudes;
  /** Species ranges, chosen by whether this wash came out normal or variant. */
  aptitudeRanges?: { normal: SummonAptitudeRanges; variant?: SummonAptitudeRanges };
  /** Growth tiers of the battle-level band; each is equally likely. */
  growthTiers: readonly number[];
}

export interface SummonWashResult {
  aptitudes: SummonAptitudes;
  growth: number;
  skillIds: string[];
  isVariant: boolean;
  trace: SummonProgressionTrace[];
}

export type SummonProgressionTrace =
  | {
      type: "YuanxiaoFed";
      aptitude: SummonAptitudeKey;
      previousAptitude: number;
      increase: number;
      nextAptitude: number;
      usedCount: number;
      roll: number;
      minimumIncrease: number;
      maximumIncrease: number;
    }
  | {
      type: "WashAptitudeRolled";
      aptitude: SummonAptitudeKey;
      minimum: number;
      maximum: number;
      value: number;
      roll: number;
    }
  | {
      type: "WashGrowthRolled";
      tiers: readonly number[];
      value: number;
      roll: number;
    }
  | {
      type: "WashSkillCountRolled";
      minimum: number;
      maximum: number;
      value: number;
      roll: number;
    }
  | {
      type: "WashSkillRolled";
      skillId: string;
      roll: number;
    }
  | {
      type: "WashVariantRolled";
      probabilityBps: number;
      rollBps: number;
      success: boolean;
    };

export function feedSummonYuanxiao(
  input: YuanxiaoInput,
  source: Uint32Source,
  rules: SummonProgressionRules = DEFAULT_SUMMON_PROGRESSION_RULES,
): YuanxiaoResult {
  assertAptitudeValue(input.currentAptitude);
  if (!Number.isInteger(input.usedCount) || input.usedCount < 0) {
    throw new Error("元宵的 usedCount 必须是非负整数。");
  }
  if (input.usedCount >= rules.yuanxiao.maximumUses) {
    throw new Error("这只召唤兽食用元宵已达上限。");
  }
  if (input.currentAptitude >= rules.yuanxiao.aptitudeCap) {
    throw new Error("召唤兽资质已达元宵上限。");
  }

  const band = rules.yuanxiao.bands.find((candidate) => input.currentAptitude <= candidate.maximumCurrent);
  if (!band) {
    throw new Error("当前资质没有对应的元宵资质档位。");
  }
  const rolled = rollInclusiveInt(source, band.minimumIncrease, band.maximumIncrease);
  const nextAptitude = Math.min(rules.yuanxiao.aptitudeCap, input.currentAptitude + rolled.value);
  const trace: SummonProgressionTrace = {
    type: "YuanxiaoFed",
    aptitude: input.aptitude,
    previousAptitude: input.currentAptitude,
    increase: nextAptitude - input.currentAptitude,
    nextAptitude,
    usedCount: input.usedCount + 1,
    roll: rolled.roll,
    minimumIncrease: band.minimumIncrease,
    maximumIncrease: band.maximumIncrease,
  };

  return {
    aptitude: input.aptitude,
    previousAptitude: input.currentAptitude,
    nextAptitude,
    increase: nextAptitude - input.currentAptitude,
    usedCount: input.usedCount + 1,
    trace,
  };
}

export function washSummon(
  input: SummonWashInput,
  source: Uint32Source,
  rules: SummonProgressionRules = DEFAULT_SUMMON_PROGRESSION_RULES,
): SummonWashResult {
  if (input.growthTiers.length === 0) throw new Error("召唤兽洗练至少需要一个成长档位。");
  input.growthTiers.forEach(assertGrowth);
  if (!Number.isInteger(rules.wash.minimumSkillCount) || rules.wash.minimumSkillCount < 0) {
    throw new Error("wash.minimumSkillCount 必须是非负整数。");
  }
  assertProbabilityBps(rules.wash.variantChanceBps);

  const trace: SummonProgressionTrace[] = [];
  const aptitudes: SummonAptitudes = {
    attack: 0,
    defense: 0,
    speed: 0,
  };
  function rollAptitudes(ranges?: SummonAptitudeRanges): void {
    for (const aptitude of aptitudeKeysOf(input.aptitudes)) {
      const current = input.aptitudes[aptitude];
      if (current === undefined) continue;
      const minimum = ranges?.[aptitude][0]
        ?? Math.max(SUMMON_APTITUDE_MIN, current + rules.wash.aptitudeMinimumOffset);
      const maximum = ranges?.[aptitude][1]
        ?? Math.max(minimum, current + rules.wash.aptitudeMaximumOffset);
      const rolled = rollInclusiveInt(source, minimum, maximum);
      aptitudes[aptitude] = rolled.value;
      trace.push({ type: "WashAptitudeRolled", aptitude, minimum, maximum, value: rolled.value, roll: rolled.roll });
    }
  }
  if (!input.aptitudeRanges) rollAptitudes();

  const growthIndex = drawUniformInt(source, input.growthTiers.length);
  const growth = input.growthTiers[growthIndex]!;
  trace.push({ type: "WashGrowthRolled", tiers: input.growthTiers, value: growth, roll: growthIndex });

  const innateSkills = unique(input.innateSkillIds);
  const skillPool = unique([...input.skillIds, ...innateSkills]);
  const minimumSkillCount = Math.max(innateSkills.length, rules.wash.minimumSkillCount);
  if (skillPool.length < minimumSkillCount) {
    throw new Error("召唤兽洗练的技能池小于要求的技能数。");
  }
  // The maximum skill count of a species is the size of its pool; there is no global cap.
  const maximumSkillCount = skillPool.length;
  const skillCountRoll = rollWashSkillCount(source, innateSkills.length, minimumSkillCount, maximumSkillCount);
  trace.push({
    type: "WashSkillCountRolled",
    minimum: minimumSkillCount,
    maximum: maximumSkillCount,
    value: skillCountRoll.value,
    roll: skillCountRoll.roll,
  });

  const selectedSkills = [...innateSkills];
  const candidates = skillPool.filter((skillId) => !selectedSkills.includes(skillId));
  while (selectedSkills.length < skillCountRoll.value && candidates.length > 0) {
    const candidateIndex = drawUniformInt(source, candidates.length);
    const [skillId] = candidates.splice(candidateIndex, 1);
    if (!skillId) continue;
    selectedSkills.push(skillId);
    trace.push({ type: "WashSkillRolled", skillId, roll: candidateIndex });
  }

  const variantRoll = rollChance(source, rules.wash.variantChanceBps);
  trace.push({ type: "WashVariantRolled", ...variantRoll });
  if (input.aptitudeRanges) rollAptitudes(input.aptitudeRanges[variantRoll.success ? "variant" : "normal"]);

  // The extra variant skill is rolled separately and added on top of the skill count above.
  const variantExtraRoll = variantRoll.success
    ? rollChance(source, WASH_VARIANT_EXTRA_SKILL_CHANCE_BPS)
    : undefined;
  if (variantExtraRoll?.success) {
    const variantCandidates = unique(input.variantSkillIds
      ?? DEFAULT_VARIANT_SKILL_IDS.filter(skillId => !skillPool.includes(skillId)))
      .filter((skillId) => !selectedSkills.includes(skillId));
    if (variantCandidates.length > 0) {
      const candidateIndex = drawUniformInt(source, variantCandidates.length);
      const [skillId] = variantCandidates.splice(candidateIndex, 1);
      if (skillId) {
        selectedSkills.push(skillId);
        trace.push({ type: "WashSkillRolled", skillId, roll: candidateIndex });
      }
    }
  }

  return {
    aptitudes,
    growth,
    skillIds: selectedSkills,
    isVariant: variantRoll.success,
    trace,
  };
}

/**
 * Skills of a captured wild summon. The count uses the same weights as washing, and innate skills are always present.
 * Returns the skills drawn in addition to the innate ones.
 */
export function rollCapturedSkills(
  source: Uint32Source,
  innateSkillIds: readonly string[],
  poolSkillIds: readonly string[],
  minimumSkillCount: number = DEFAULT_SUMMON_PROGRESSION_RULES.wash.minimumSkillCount,
): string[] {
  const innate = unique(innateSkillIds);
  const pool = unique([...poolSkillIds, ...innate]);
  const minimum = Math.max(innate.length, Math.min(minimumSkillCount, pool.length));
  const count = rollWashSkillCount(source, innate.length, minimum, pool.length).value;
  const candidates = pool.filter((skillId) => !innate.includes(skillId));
  const selected: string[] = [];
  while (innate.length + selected.length < count && candidates.length > 0) {
    const [skillId] = candidates.splice(drawUniformInt(source, candidates.length), 1);
    if (skillId) selected.push(skillId);
  }
  return selected;
}

/** WEGO setting: chance that a variant gains one extra skill, in basis points. */
export const WASH_VARIANT_EXTRA_SKILL_CHANCE_BPS = 3_000;

/**
 * WEGO setting. Number of skills after a wash: j skills on top of the innate ones, with weight 2^(m - j), where m is the
 * pool size minus the innate count. With 2 innate skills and a pool of 5, the chances of 0, 1, 2 and 3 extra skills are
 * 8/15, 4/15, 2/15 and 1/15.
 */
function rollWashSkillCount(
  source: Uint32Source,
  innateCount: number,
  minimumCount: number,
  maximumCount: number,
): { value: number; roll: number } {
  const slots = maximumCount - innateCount;
  const first = Math.max(0, minimumCount - innateCount);
  const weights = Array.from({ length: slots - first + 1 }, (_, index) => 2 ** (slots - first - index));
  const roll = drawUniformInt(source, weights.reduce((sum, weight) => sum + weight, 0));
  let remaining = roll;
  for (const [index, weight] of weights.entries()) {
    if (remaining < weight) return { value: innateCount + first + index, roll };
    remaining -= weight;
  }
  return { value: maximumCount, roll };
}

function aptitudeKeysOf(aptitudes: SummonAptitudes): SummonAptitudeKey[] {
  const keys: SummonAptitudeKey[] = ["attack", "defense", "speed", "magic", "health"];
  return keys
    .filter((key): key is SummonAptitudeKey => aptitudes[key] !== undefined);
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function rollInclusiveInt(
  source: Uint32Source,
  minimum: number,
  maximum: number,
): { value: number; roll: number } {
  if (!Number.isSafeInteger(minimum) || !Number.isSafeInteger(maximum) || minimum > maximum) {
    throw new Error("召唤兽培养区间的上下限必须是安全整数。");
  }
  const roll = drawUniformInt(source, maximum - minimum + 1);
  return { value: minimum + roll, roll };
}

function assertAptitudeValue(value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error("召唤兽资质必须是非负整数。");
  }
}

function assertGrowth(value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("召唤兽成长必须是正数。");
  }
}
