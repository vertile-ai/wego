/**
 * A stop-timing lottery. Prizes sit around a ring of cells and a cursor runs round it. The player stops it; the prize
 * depends on when they stop and on a brake whose length rises and falls with an "energy" wave, not on fixed weights.
 * The game supplies the prizes and the timing values.
 */

/**
 * The smallest ring that holds every prize, with one empty cell for an odd count. Ring cells = 2 × (columns + rows) − 4,
 * with columns and rows as equal as possible.
 */
export function lotteryRing(prizeCount: number): { columns: number; rows: number } {
  const perimeter = Math.max(4, prizeCount + (prizeCount % 2));
  const sides = perimeter / 2 + 2;
  const columns = Math.ceil(sides / 2);
  return { columns, rows: sides - columns };
}

export interface LotteryTiming {
  /** Prize index of each cell, in the order the cursor visits them. */
  route: readonly number[];
  /** Time for the cursor to move one cell at full speed. */
  stepMs: number;
  /** Period of the energy wave. */
  energyPeriodMs: number;
  minBrakeMs: number;
  maxBrakeMs: number;
}

export interface LotterySpin {
  startCursor: number;
  energyPhaseMs: number;
}

/**
 * Where the cursor ends when stopped `elapsedMs` after the start. Energy is a triangle wave from 0 to 1; the brake lasts
 * from `minBrakeMs` to `maxBrakeMs` with it and slows the cursor evenly to a stop, covering half the cells it would
 * cover at full speed.
 */
export function lotteryMotion(spin: LotterySpin, elapsedMs: number, timing: LotteryTiming) {
  const phase = ((elapsedMs + spin.energyPhaseMs) % timing.energyPeriodMs) / timing.energyPeriodMs;
  const energy = 1 - Math.abs(phase * 2 - 1);
  const brakeDurationMs = Math.round(timing.minBrakeMs + (timing.maxBrakeMs - timing.minBrakeMs) * energy);
  const spinPosition = spin.startCursor + elapsedMs / timing.stepMs;
  const finalPosition = spinPosition + brakeDurationMs / (2 * timing.stepMs);
  const winnerIndex = timing.route[Math.floor(finalPosition) % timing.route.length]!;
  return { energy, brakeDurationMs, spinPosition, finalPosition, winnerIndex };
}
