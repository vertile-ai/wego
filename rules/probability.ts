export * from "../battle/probability";
import { PROBABILITY_BPS, assertProbabilityBps, type ProbabilityBps } from "../battle/probability";

export interface SequentialSlotDistribution {
  noPassive: number;
  onePassive: number;
  twoPassives: number;
}

export interface PityAttemptProbability {
  attempt: number;
  probability: number;
}

export interface HardPityDistribution {
  attempts: PityAttemptProbability[];
  expectedAttempts: number;
}

/**
 * Two sequential slots: the second slot only rolls after the first succeeds.
 * Results are analytic probabilities, not BPS rule inputs, because
 * multiplication can require more than four decimal places.
 */
export function calculateSequentialSlotDistribution(
  firstPassiveChanceBps: ProbabilityBps,
  secondPassiveChanceBps: ProbabilityBps,
): SequentialSlotDistribution {
  assertProbabilityBps(firstPassiveChanceBps);
  assertProbabilityBps(secondPassiveChanceBps);

  const first = firstPassiveChanceBps / PROBABILITY_BPS;
  const second = secondPassiveChanceBps / PROBABILITY_BPS;
  return {
    noPassive: 1 - first,
    onePassive: first * (1 - second),
    twoPassives: first * second,
  };
}

/**
 * A success chance with a mandatory success on the final attempt. This is a
 * capped geometric process (a tiny state machine), not a normal or Poisson
 * distribution.
 */
export function calculateHardPityDistribution(
  baseChanceBps: ProbabilityBps,
  guaranteeAt: number,
): HardPityDistribution {
  assertProbabilityBps(baseChanceBps);
  assertPositiveInteger("guaranteeAt", guaranteeAt);

  const baseChance = baseChanceBps / PROBABILITY_BPS;
  const attempts: PityAttemptProbability[] = [];
  let remaining = 1;
  let expectedAttempts = 0;

  for (let attempt = 1; attempt <= guaranteeAt; attempt += 1) {
    const probability = attempt === guaranteeAt ? remaining : remaining * baseChance;
    attempts.push({ attempt, probability });
    expectedAttempts += attempt * probability;
    remaining -= probability;
  }

  return { attempts, expectedAttempts };
}

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} 必须是正整数。`);
  }
}
