export const BASIS_POINTS = 10_000;

export function assertRollBps(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value >= BASIS_POINTS) {
    throw new Error(`战斗判定值必须是 0 到 ${BASIS_POINTS - 1} 之间的整数。`);
  }
}

/** The full identity of one random check. Games may narrow the string fields to their own unions. */
export interface RandomContext {
  readonly round: number;
  readonly actionId?: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly checkId: string;
  readonly damageKind?: string;
  readonly hitIndex?: number;
}

/** Returns a deterministic roll in the inclusive-exclusive [0, 10_000) range. */
export type RandomSource = (context: RandomContext) => number;

export function readRoll<C extends RandomContext>(random: (context: C) => number, context: C): number {
  const rollBps = random(context);
  assertRollBps(rollBps);
  return rollBps;
}

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
