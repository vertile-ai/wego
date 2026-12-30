import { createHash } from "node:crypto";

/** Tournament policies (draw, tiebreaks and scoring) are project settings.
 * A series ends at the first majority. A drawn game adds no win to either side. */
type Knockout = "single" | "double";
export interface TournamentRules {
  players: readonly string[];
  format: Knockout | "round-robin" | "groups" | "auto";
  /** Omit for seeded input order. The same seed and entrants reproduce the same draw. */
  seed?: string;
  bestOf: number;
  roundBestOf?: Partial<Record<number | "points" | "upperFinal" | "lower" | "final", number>>;
  directKnockoutThreshold?: number;
  knockout?: Knockout;
  groupSize?: number;
  advancePerGroup?: number;
  winPoints?: number;
  lossPoints?: number;
  /** Changes to an existing single-pool draw. Keep previous fixture numbers. */
  joined?: readonly string[];
  withdrawn?: readonly string[];
}

export interface SeriesScore {
  a: string;
  b: string;
  score: [number, number];
  /** Neither side could play. Both take a loss and nobody wins. Pool series only. */
  doubleForfeit?: boolean;
}

interface Match {
  key: string;
  a: string | null;
  b: string | null;
  group?: number;
  score?: [number, number];
  winner?: string | null;
  doubleForfeit?: boolean;
  bye?: boolean;
}

export interface TournamentRound {
  kind: "points" | "knockout" | "upper" | "lower" | "final" | "reset";
  size: number;
  bo: number;
  matches: Match[];
}

function checkBestOf(value: number) {
  if (!Number.isSafeInteger(value) || value < 1 || value % 2 !== 1) throw Error("Best of must be a positive odd integer");
}

export function seriesWinner({ a, b, score: [left, right] }: SeriesScore, bestOf: number) {
  checkBestOf(bestOf);
  const target = Math.floor(bestOf / 2) + 1;
  if (![left, right].every(n => Number.isSafeInteger(n) && n >= 0 && n <= target) || (left === target && right === target)) {
    throw Error("Invalid series score");
  }
  return left === target ? a : right === target ? b : null;
}

/** Circle method. Every entrant plays at most once per round. */
export function roundRobin(players: readonly string[]) {
  const ring = players.length % 2 ? [...players, null] : [...players];
  const pairs: [string, string][] = [];
  for (let round = 1; round < ring.length; round++) {
    for (let i = 0; i < ring.length / 2; i++) {
      const a = ring[i], b = ring[ring.length - 1 - i];
      if (a && b) pairs.push([a, b]);
    }
    ring.splice(1, 0, ring.pop()!);
  }
  return pairs;
}

function draw(players: readonly string[], seed?: string) {
  if (seed === undefined) return [...players];
  const hash = (id: string) => createHash("sha256").update(seed + "|" + id).digest("hex");
  return [...players].sort((a, b) => hash(a) < hash(b) ? -1 : 1);
}

// Interleaving ranks separates the top two seeds until the final. Empty seats face the highest seeds.
function seedPositions(count: number) {
  let seeds = [1];
  while (seeds.length < count) seeds = seeds.flatMap(s => [s, seeds.length * 2 + 1 - s]);
  return seeds;
}

/** Derive standings, all bracket paths and the next playable round from the same scores.
 * The caller owns storage, match execution and concurrency. Keys are local to one tournament. */
export function tournament(rules: TournamentRules, scores: Record<string, SeriesScore> = {}) {
  const { players, bestOf, roundBestOf = {}, seed, joined = [], withdrawn = [] } = rules;
  const count = players.length;
  if (count < 2 || new Set(players).size !== count || players.some(p => !p)) throw Error("Expected at least two distinct entrants");
  checkBestOf(bestOf);
  for (const bo of Object.values(roundBestOf)) if (bo !== undefined) checkBestOf(bo);
  const { directKnockoutThreshold: threshold = 16, knockout = "single", winPoints = 3, lossPoints = 1 } = rules;
  if (!Number.isSafeInteger(threshold) || threshold < 2) throw Error("Invalid direct knockout threshold");
  if (!Number.isSafeInteger(winPoints) || !Number.isSafeInteger(lossPoints) || winPoints <= lossPoints) throw Error("Invalid standings points");
  const format = rules.format === "auto" ? (count <= threshold ? knockout : "groups") : rules.format;
  if (!["single", "double", "groups", "round-robin"].includes(format) || !["single", "double"].includes(knockout)) {
    throw Error("Invalid tournament format");
  }
  const double = format === "double" || (format === "groups" && knockout === "double");
  const pool = format === "groups" || format === "round-robin";
  const { groupSize = 4, advancePerGroup = 2 } = rules;
  if (format === "groups" && (!Number.isSafeInteger(groupSize) || groupSize < 2)) throw Error("Invalid group size");
  const groups = format === "groups" ? Math.ceil(count / groupSize) : 1;
  const advance = format === "groups" ? groups * advancePerGroup : format === "round-robin" ? 0 : count;
  if (format === "groups" && (!Number.isSafeInteger(advancePerGroup) || advance < 2 || advance > count)) {
    throw Error("Each group must be able to fill its qualifying places, with at least two qualifiers overall");
  }
  if ((joined.length || withdrawn.length) && (!pool || groups > 1)) throw Error("Roster changes require a single pool");
  const original = draw([...players, ...withdrawn].filter(id => !joined.includes(id)), seed);
  const order = [...original, ...joined].filter(id => players.includes(id));
  const pointsBo = roundBestOf.points ?? bestOf;
  const points: Match[] = [];
  let completed = 0;
  let next: TournamentRound | undefined;
  function record(key: string, a: string | null, b: string | null, bo: number): Match {
    const result = scores[key];
    if (!result) return { key, a, b };
    if (!a || !b || result.a !== a || result.b !== b) throw Error("Score does not match draw: " + key);
    const winner = seriesWinner(result, bo);
    if (!result.doubleForfeit) return { key, a, b, score: result.score, winner };
    if (winner || !key.startsWith("p")) throw Error("Double forfeit needs an undecided pool series: " + key);
    return { key, a, b, score: result.score, winner, doubleForfeit: true };
  }
  function schedule(round: TournamentRound) {
    if (!next && round.matches.some(m => !m.bye && !m.winner && !m.doubleForfeit && m.a && m.b)) next = round;
    return round;
  }

  // Deal entrants across balanced pools. Stable sorting leaves tied players in draw order.
  const rows = order.map((name, i) => ({ name, group: i % groups + 1, rank: 0, won: 0, lost: 0, points: 0, diff: 0 }));
  const byName = new Map(rows.map(row => [row.name, row]));
  let fixture = 0;
  if (pool) {
    for (let group = 1; group <= groups; group++) {
      const members = original.filter((_, i) => i % groups + 1 === group);
      const pairs = roundRobin(members);
      for (const name of joined) {
        for (const other of members) pairs.push([other, name]);
        members.push(name);
      }
      for (const [a, b] of pairs) {
        const key = "p" + ++fixture;
        const left = byName.get(a), right = byName.get(b);
        if (!left || !right) continue;
        const match = record(key, a, b, pointsBo);
        if (groups > 1) match.group = group;
        points.push(match);
        if (!match.winner && !match.doubleForfeit) continue;
        completed++;
        if (match.doubleForfeit) {
          for (const row of [left, right]) {
            row.lost++;
            row.points += lossPoints;
          }
          continue;
        }
        const [winner, loser] = match.winner === a ? [left, right] : [right, left];
        winner.won++;
        winner.points += winPoints;
        loser.lost++;
        loser.points += lossPoints;
        const [x, y] = match.score!;
        left.diff += x - y;
        right.diff += y - x;
      }
    }
    schedule({ kind: "points", size: count, bo: pointsBo, matches: points });
    for (let g = 1; g <= groups; g++) {
      rows.filter(row => row.group === g).sort((a, b) => b.points - a.points || b.diff - a.diff)
        .forEach((row, i) => row.rank = i + 1);
    }
    // Seed all group winners before any runners-up. Rotate runners-up if a group would face itself.
    rows.sort((a, b) => a.rank - b.rank || a.group - b.group);
    if (groups > 1 && advancePerGroup === 2 && groups % 2 === 1) {
      rows.splice(groups, 0, rows.splice(advance - 1, 1)[0]);
    }
  }
  const provisional = completed < points.length;
  const rounds: TournamentRound[] = [], lower: TournamentRound[] = [], finals: TournamentRound[] = [];
  // null is an empty draw slot. undefined is a pending result and must never award a bye.
  type Slot = string | null | undefined;
  function play(slots: Slot[], kind: TournamentRound["kind"], bo: number, prefix: string, target: TournamentRound[]) {
    const matches: Match[] = [], winners: Slot[] = [], losers: Slot[] = [];
    for (let i = 0; i < slots.length; i += 2) {
      const a = slots[i], b = slots[i + 1];
      const key = prefix + (i / 2 + 1);
      if (a === null || b === null) {
        const entrant = a === null ? b : a;
        if (entrant != null) matches.push({ key, a: entrant, b: null, bye: true, winner: provisional ? null : entrant });
        winners.push(entrant);
        losers.push(null);
      } else {
        const match = record(key, a ?? null, b ?? null, bo);
        matches.push(match);
        winners.push(match.winner ?? undefined);
        losers.push(match.winner ? (match.winner === a ? b : a) : undefined);
      }
    }
    if (matches.length) target.push(schedule({ kind, size: slots.length, bo, matches }));
    return { winners, losers };
  }

  let champion: Slot;
  if (format === "round-robin") {
    champion = provisional ? null : rows[0].name;
  } else {
    let upper: Slot[] = seedPositions(advance).map(rank => rank <= advance ? rows[rank - 1].name : null);
    let survivors: Slot[] = [];
    let lowerIndex = 0;
    const lowerRound = (slots: Slot[]) => play(slots, "lower", roundBestOf.lower ?? bestOf, "l" + ++lowerIndex + "s", lower).winners;
    while (upper.length > 1) {
      const size = upper.length;
      const bo = roundBestOf[size === 2 ? (double ? "upperFinal" : "final") : size] ?? bestOf;
      const { winners, losers } = play(upper, double ? "upper" : "knockout", bo, "k" + size + "s", rounds);
      upper = winners;
      if (!double) continue;
      // Cross-feed upper losses, then halve the lower bracket before the next drop.
      if (!survivors.length) survivors = losers;
      else survivors = lowerRound(survivors.flatMap((p, i) => [p, losers[losers.length - 1 - i]]));
      if (size > 2) survivors = lowerRound(survivors);
    }
    champion = upper[0];
    if (double) {
      const seats = [upper[0], survivors[0]];
      const bo = roundBestOf.final ?? bestOf;
      champion = play(seats, "final", bo, "f", finals).winners[0];
      if (champion && champion === survivors[0]) champion = play(seats, "reset", bo, "r", finals).winners[0];
    }
  }
  return { format, double, groups, advance, winPoints, lossPoints, order, table: rows, points, pointsBo, completed,
    provisional, rounds, lower, finals, champion: champion ?? null, next };
}
