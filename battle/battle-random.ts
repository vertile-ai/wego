import { assertRollBps, BASIS_POINTS, type RandomContext, type RandomSource } from "./rolls";

/**
 * The random seed of one battle. The server generates it once when the battle is created and keeps it in the
 * server session only, so clients cannot precompute the outcome of any random check in the battle.
 *
 * Each check is still a pure function from context to result rather than a stateful random stream, so the
 * same seed with the same sequence of orders always replays the same battle.
 */
export type BattleSeed = string;

function mixString(hash: number, value: string): number {
  let next = hash;
  for (let index = 0; index < value.length; index += 1) {
    next = Math.imul(next ^ value.charCodeAt(index), 16_777_619);
  }
  return next;
}

/**
 * Final avalanche mix (MurmurHash3 fmix32). Without it, a per-character multiplicative hash barely changes
 * its high bits when only the last character differs, so contexts that differ only in a trailing index
 * produce strongly correlated rolls.
 */
function finalize(hash: number): number {
  let next = hash ^ (hash >>> 16);
  next = Math.imul(next, 0x85eb_ca6b);
  next ^= next >>> 13;
  next = Math.imul(next, 0xc2b2_ae35);
  next ^= next >>> 16;
  return next >>> 0;
}

/** Packs the full context of one check into a stable string; the field order is the check's identity. */
function contextKey(context: RandomContext): string {
  return [
    context.round,
    context.actionId ?? "round-end",
    context.sourceId,
    context.targetId,
    context.checkId,
    context.damageKind,
    context.hitIndex ?? "",
  ].join("|");
}

export function deterministicRoll(context: RandomContext): number {
  const hash = mixString(2_166_136_261, contextKey(context)) >>> 0;
  return Math.floor(hash / 4_294_967_296 * BASIS_POINTS);
}

/** Derives the resolver's random source from the battle seed. */
export function createBattleRandom(seed: BattleSeed): RandomSource {
  const seedHash = mixString(2_166_136_261, `${seed}|`);
  // Within one source, the second and later checks with the same context get a draw index appended and
  // become new independent checks: repeated checks at one call site in a loop must not share one roll.
  // The index grows only with call order, so the same seed with the same orders still replays exactly.
  const draws = new Map<string, number>();

  return (context) => {
    const key = contextKey(context);
    const draw = draws.get(key) ?? 0;
    draws.set(key, draw + 1);
    const hash = finalize(mixString(seedHash, draw === 0 ? key : `${key}#${draw}`));
    const roll = Math.floor(hash / 4_294_967_296 * BASIS_POINTS);
    assertRollBps(roll);
    return roll;
  };
}

/**
 * Derives the enemy AI's per-round order-selection seed from the battle seed and the round, so different
 * battles do not produce identical enemy orders in the same round.
 */
export function aiSeedFor(seed: BattleSeed, round: number): number {
  return mixString(2_166_136_261, `${seed}|ai|${round}`) >>> 0;
}
