export const PROBABILITY_BPS = 10_000;
const UINT32_RANGE = 0x1_0000_0000;

export type ProbabilityBps = number;

/**
 * A source of uniformly distributed uint32 values. The server can later adapt
 * its seeded PRNG to this small contract; tests use a scripted source.
 */
export interface Uint32Source {
  nextUint32(): number;
}

export interface ChanceRoll {
  probabilityBps: ProbabilityBps;
  rollBps: number;
  success: boolean;
}

export interface WeightedOption<T> {
  value: T;
  weight: number;
}

export interface WeightedSelection<T> {
  value: T;
  roll: number;
  totalWeight: number;
}

export function assertProbabilityBps(probabilityBps: ProbabilityBps): void {
  if (!Number.isInteger(probabilityBps) || probabilityBps < 0 || probabilityBps > PROBABILITY_BPS) {
    throw new Error(`概率必须是 0 到 ${PROBABILITY_BPS} 基点之间的整数。`);
  }
}

/**
 * Draws a uniformly distributed integer in [0, upperExclusive). Rejected tail
 * values prevent modulo bias when the range does not divide 2^32 evenly.
 */
export function drawUniformInt(source: Uint32Source, upperExclusive: number): number {
  if (!Number.isSafeInteger(upperExclusive) || upperExclusive < 1 || upperExclusive > UINT32_RANGE) {
    throw new Error(`upperExclusive 必须是 1 到 ${UINT32_RANGE} 之间的整数。`);
  }

  const acceptanceLimit = UINT32_RANGE - (UINT32_RANGE % upperExclusive);
  let raw: number;
  do {
    raw = readUint32(source);
  } while (raw >= acceptanceLimit);

  return raw % upperExclusive;
}

export function rollChance(source: Uint32Source, probabilityBps: ProbabilityBps): ChanceRoll {
  assertProbabilityBps(probabilityBps);
  const rollBps = drawUniformInt(source, PROBABILITY_BPS);
  return {
    probabilityBps,
    rollBps,
    success: rollBps < probabilityBps,
  };
}

export function chooseWeighted<T>(
  source: Uint32Source,
  options: readonly WeightedOption<T>[],
): WeightedSelection<T> {
  const totalWeight = assertWeightedOptions(options);
  const roll = drawUniformInt(source, totalWeight);
  let runningWeight = 0;

  for (const option of options) {
    runningWeight += option.weight;
    if (roll < runningWeight) {
      return { value: option.value, roll, totalWeight };
    }
  }

  throw new Error("加权抽选未能确定选中项。");
}

export function assertWeightedOptions<T>(options: readonly WeightedOption<T>[]): number {
  if (options.length === 0) {
    throw new Error("加权抽选至少需要一个选项。");
  }

  let totalWeight = 0;
  for (const option of options) {
    if (!Number.isSafeInteger(option.weight) || option.weight <= 0) {
      throw new Error("加权抽选的权重必须是正的安全整数。");
    }
    totalWeight += option.weight;
    if (!Number.isSafeInteger(totalWeight) || totalWeight > UINT32_RANGE) {
      throw new Error(`加权抽选的权重总和不能超过 ${UINT32_RANGE}。`);
    }
  }

  return totalWeight;
}

/**
 * Statistical/preview calculator only. Resolver decisions always use a single
 * rollChance call at their declared check point.
 */
export function calculateBinomialProbability(
  trials: number,
  successes: number,
  probabilityBps: ProbabilityBps,
): number {
  assertNonNegativeInteger("trials", trials);
  assertNonNegativeInteger("successes", successes);
  assertProbabilityBps(probabilityBps);
  if (successes > trials) {
    throw new Error("successes 不能超过 trials。");
  }

  const probability = probabilityBps / PROBABILITY_BPS;
  return binomialCoefficient(trials, successes)
    * probability ** successes
    * (1 - probability) ** (trials - successes);
}

export function createScriptedUint32Source(values: readonly number[]): Uint32Source {
  let index = 0;
  return {
    nextUint32(): number {
      if (index >= values.length) {
        throw new Error("预设的 uint32 随机源已用完。");
      }
      return values[index++]!;
    },
  };
}

/**
 * Small deterministic adapter for local prototype flows. Production callers
 * can replace it with a server-owned seeded source without changing the
 * probability interfaces.
 */
export function createSeededUint32Source(seed: number): Uint32Source {
  let state = (seed >>> 0) || 0x9e3779b9;
  // mulberry32 PRNG.
  return {
    nextUint32(): number {
      state = (state + 0x6d2b79f5) >>> 0;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return (value ^ (value >>> 14)) >>> 0;
    },
  };
}

function readUint32(source: Uint32Source): number {
  const value = source.nextUint32();
  if (!Number.isInteger(value) || value < 0 || value >= UINT32_RANGE) {
    throw new Error("uint32 随机源产生了 0 到 4294967295 范围之外的值。");
  }
  return value;
}

function assertNonNegativeInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} 必须是非负整数。`);
  }
}

function binomialCoefficient(trials: number, successes: number): number {
  const selected = Math.min(successes, trials - successes);
  let coefficient = 1;
  for (let index = 1; index <= selected; index += 1) {
    coefficient = (coefficient * (trials - selected + index)) / index;
  }
  return coefficient;
}
