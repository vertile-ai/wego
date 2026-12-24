import { drawUniformInt, rollChance, type ProbabilityBps, type Uint32Source } from "../../battle/probability";

/** Weighted draws, drop checks and choice draws. The game supplies the prizes, weights and chances. */

/** Uniform pick; a roll of exactly 1 still lands on the last element. */
export function pickUniform<T>(list: readonly T[], random: () => number): T {
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
}

export interface Weighted {
  weight: number;
}

/**
 * Weighted draw over any positive weights (they need not add up to 100). The roll is clamped just below 1, and the last
 * entry is returned if rounding leaves the point past the end.
 */
export function drawWeighted<Entry extends Weighted>(pool: readonly Entry[], random: () => number): Entry {
  const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
  const point = Math.min(0.999999999, Math.max(0, random())) * total;
  let cursor = 0;
  for (const entry of pool) {
    cursor += entry.weight;
    if (point < cursor) return entry;
  }
  return pool.at(-1)!;
}

/**
 * Raises the weight of the matching entries by `bonusBps` basis points. The other weights stay, so the total grows and
 * the matching entries become relatively more likely.
 */
export function boostWeights<Entry extends Weighted>(pool: readonly Entry[], matches: (entry: Entry) => boolean, bonusBps: number): Entry[] {
  return pool.map(entry => matches(entry) ? { ...entry, weight: entry.weight * (10_000 + bonusBps) / 10_000 } : entry);
}

/** Checks a drop chance given in basis points (an integer from 0 to 10000). */
export function assertDropChanceBps(chanceBps: number, message: string): void {
  if (!Number.isInteger(chanceBps) || chanceBps < 0 || chanceBps > 10_000) throw new Error(message);
}

/** One drop check: true when a roll in [0, 1] falls under `chanceBps / 10000`. Throws on a roll outside [0, 1]. */
export function rollDropChanceBps(chanceBps: number, random: () => number, message: string): boolean {
  const roll = random();
  if (!Number.isFinite(roll) || roll < 0 || roll > 1) throw new Error(message);
  return roll < chanceBps / 10_000;
}

/**
 * A drop that comes in kinds and star levels: one roll against `chance`, a uniform pick of the kind, then the star is
 * `starCap` or one below it with equal odds (never below 1). Three rolls when it drops, one when it does not.
 */
export function rollStarredDrop<Kind>(random: () => number, plan: { chance: number; kinds: readonly Kind[]; starCap: number }): { kind: Kind; star: number } | undefined {
  if (random() >= plan.chance) return undefined;
  const kind = plan.kinds[Math.floor(random() * plan.kinds.length)]!;
  const star = Math.max(1, plan.starCap - (random() < 0.5 ? 1 : 0));
  return { kind, star };
}

/**
 * Picks from a list where some IDs have their own fixed chance and the rest share what is left equally. One roll is
 * checked against the listed IDs' chances in list order; past them it is rescaled into the common IDs.
 */
export function pickWithRareChances(ids: readonly string[], chances: Readonly<Record<string, number>>, random: () => number): string {
  const rare = new Set(Object.keys(chances));
  const common = ids.filter(id => !rare.has(id));
  let roll = random();
  for (const id of ids) {
    const chance = chances[id];
    if (chance === undefined) continue;
    if (roll < chance) return id;
    roll -= chance;
  }
  const rareShare = ids.reduce((sum, id) => sum + (chances[id] ?? 0), 0);
  return common[Math.floor(roll / (1 - rareShare) * common.length)]!;
}

/** The rare option is rolled on its own first; otherwise a uniform pick from `pool` without `excluded`. */
export function drawRareOrUniform<Id>(source: Uint32Source, rare: Id, rareChanceBps: ProbabilityBps, pool: readonly Id[], excluded?: Id): Id {
  if (excluded !== rare && rollChance(source, rareChanceBps).success) return rare;
  const candidates = pool.filter(id => id !== excluded);
  return candidates[drawUniformInt(source, candidates.length)]!;
}

/**
 * N candidates to choose one from. The rare option is rolled first and takes one place on a hit; the rest are drawn
 * from `pool` without repeats, then the candidates are shuffled.
 */
export function drawChoices<Id>(source: Uint32Source, options: { rare: Id; rareChanceBps: ProbabilityBps; pool: readonly Id[]; choices: number }): Id[] {
  const candidates = rollChance(source, options.rareChanceBps).success ? [options.rare] : [];
  const pool = [...options.pool];
  while (candidates.length < options.choices) {
    candidates.push(pool.splice(drawUniformInt(source, pool.length), 1)[0]!);
  }
  for (let index = candidates.length - 1; index > 0; index -= 1) {
    const swap = drawUniformInt(source, index + 1);
    [candidates[index], candidates[swap]] = [candidates[swap]!, candidates[index]!];
  }
  return candidates;
}
