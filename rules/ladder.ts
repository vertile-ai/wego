/**
 * Ranked ladder: a hidden Elo rating plus visible divisions 0..topDivision, three per tier, with points 0..100.
 * Elo is the public algorithm. Every other number is a project setting chosen by simulation and not yet tested
 * against real players.
 */

export interface LadderRules {
  initialRating: number;
  placementGames: number;
  /** Elo K during placement and after it. */
  placementK: number;
  k: number;
  /** Rating of division 0 and the rating width of each division. */
  ratingFloor: number;
  ratingStep: number;
  topDivision: number;
  divisionsPerTier: number;
  /** Placement lands this many divisions below the rating, at most on placementCap. */
  placementBelow: number;
  placementCap: number;
  placedPoints: number;
  divisionPoints: number;
  /** Points after dropping a division or failing a promotion series. */
  fallbackPoints: number;
  /** Field points: fieldBase * sqrt(match / reference), clamped; a forfeit always gets the low end. */
  fieldBase: number;
  fieldMin: number;
  fieldMax: number;
  winBase: number;
  lossBase: number;
  minLoss: number;
  /** Per division the rating sits above the visible division, clamped. */
  adjustPerDivision: number;
  adjustMin: number;
  adjustMax: number;
  /** Ordinary games after a promotion during which the new tier cannot be lost. */
  protectedGames: number;
  seasonDrop: number;
  transferDrop: number;
  transferRatingDrop: number;
  /** Pairing window: pairWindowStep per started waiting minute, at most pairWindowMax. */
  pairWindowStep: number;
  pairWindowMax: number;
}

export const DEFAULT_LADDER_RULES: LadderRules = {
  initialRating: 1200, placementGames: 3, placementK: 120, k: 48,
  ratingFloor: 900, ratingStep: 60, topDivision: 11, divisionsPerTier: 3,
  placementBelow: 1, placementCap: 8, placedPoints: 50, divisionPoints: 100, fallbackPoints: 75,
  fieldBase: 40, fieldMin: 0.7, fieldMax: 1.6, winBase: 10, lossBase: 55, minLoss: 5,
  adjustPerDivision: 5, adjustMin: -10, adjustMax: 15, protectedGames: 3,
  seasonDrop: 2, transferDrop: 3, transferRatingDrop: 180, pairWindowStep: 60, pairWindowMax: 180,
};

export interface LadderPromotion {
  wins: number;
  losses: number;
  /** Wins (and losses) that end the series: 1 or 2. */
  target: number;
}

export interface LadderStanding {
  rating: number;
  placementGames: number;
  /** Null until placed. */
  division: number | null;
  points: number;
  promotion: LadderPromotion | null;
  /** A best-of-three lost 1-2 starts the next best-of-three with one win. */
  promotionCredit: boolean;
  protectedGames: number;
  games: number;
  wins: number;
  /** Highest division reached this season. */
  peak: number | null;
}

export interface LadderMatch {
  won: boolean;
  opponentRating: number;
  /** One value for the whole match, e.g. `pvpMatchPoints`. */
  matchPoints: number;
  referencePoints: number;
  forfeit?: boolean;
}

export type LadderEvent = "none" | "placement" | "placed" | "division-up" | "division-down"
  | "promotion-start" | "promotion-game" | "promoted" | "promotion-failed";

export interface LadderResult {
  standing: LadderStanding;
  /** Formula change in points, also when the result is held at 100 or 0. */
  delta: number;
  fieldPoints: number;
  event: LadderEvent;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function createLadderStanding(rules: LadderRules = DEFAULT_LADDER_RULES): LadderStanding {
  return {
    rating: rules.initialRating, placementGames: 0, division: null, points: 0,
    promotion: null, promotionCredit: false, protectedGames: 0, games: 0, wins: 0, peak: null,
  };
}

export function ratingDivision(rating: number, rules: LadderRules = DEFAULT_LADDER_RULES): number {
  return clamp(Math.floor((rating - rules.ratingFloor) / rules.ratingStep), 0, rules.topDivision);
}

export function settleLadderMatch(standing: LadderStanding, match: LadderMatch,
  rules: LadderRules = DEFAULT_LADDER_RULES): LadderResult {
  const s: LadderStanding = { ...standing, promotion: standing.promotion && { ...standing.promotion } };
  const placing = s.division === null;
  const expected = 1 / (1 + 10 ** ((match.opponentRating - s.rating) / 400));
  s.rating += (placing ? rules.placementK : rules.k) * ((match.won ? 1 : 0) - expected);
  const byRating = ratingDivision(s.rating, rules);
  const fieldPoints = rules.fieldBase * (match.forfeit
    ? rules.fieldMin : clamp(Math.sqrt(match.matchPoints / match.referencePoints), rules.fieldMin, rules.fieldMax));
  let delta = 0;
  let event: LadderEvent = "none";

  if (s.division === null) {
    s.placementGames++;
    event = "placement";
    if (s.placementGames >= rules.placementGames) {
      s.division = clamp(byRating - rules.placementBelow, 0, rules.placementCap);
      s.points = rules.placedPoints;
      event = "placed";
    }
  } else if (s.promotion) {
    const series = s.promotion;
    if (match.won) series.wins++; else series.losses++;
    event = "promotion-game";
    if (series.wins >= series.target) {
      Object.assign(s, { division: s.division + 1, points: 0, promotion: null, promotionCredit: false,
        protectedGames: rules.protectedGames });
      event = "promoted";
    } else if (series.losses >= series.target) {
      delta = rules.fallbackPoints - s.points;
      Object.assign(s, { points: rules.fallbackPoints, promotion: null,
        promotionCredit: series.target === 2 && series.wins === 1 });
      event = "promotion-failed";
    }
  } else {
    const adjust = clamp(rules.adjustPerDivision * (byRating - s.division), rules.adjustMin, rules.adjustMax);
    delta = match.won ? Math.round(rules.winBase + fieldPoints + adjust)
      : -Math.max(rules.minLoss, Math.round(rules.lossBase - fieldPoints / 2 - adjust));
    s.points += delta;
    const tierStart = s.division % rules.divisionsPerTier === 0;
    const tierEnd = s.division % rules.divisionsPerTier === rules.divisionsPerTier - 1;
    if (match.won && s.points >= rules.divisionPoints && s.division < rules.topDivision) {
      if (tierEnd) {
        const target = byRating > s.division ? 1 : 2;
        s.points = rules.divisionPoints;
        s.promotion = { wins: target === 2 && s.promotionCredit ? 1 : 0, losses: 0, target };
        event = "promotion-start";
      } else {
        s.division++;
        s.points -= rules.divisionPoints;
        event = "division-up";
      }
    } else if (!match.won && s.points < 0) {
      // Protection is read before this game counts down.
      if (s.division > 0 && !(tierStart && s.protectedGames > 0)) {
        s.division--;
        s.points = rules.fallbackPoints;
        event = "division-down";
      } else s.points = 0;
    }
    s.protectedGames = Math.max(0, s.protectedGames - 1);
  }

  s.games++;
  if (match.won) s.wins++;
  if (s.division !== null) s.peak = Math.max(s.peak ?? s.division, s.division);
  return { standing: s, delta, fieldPoints, event };
}

/** A new season keeps half of the rating's distance from the start and drops placed players seasonDrop divisions. */
export function nextSeasonStanding(standing: LadderStanding, rules: LadderRules = DEFAULT_LADDER_RULES): LadderStanding {
  const rating = rules.initialRating + (standing.rating - rules.initialRating) / 2;
  if (standing.division === null) return { ...createLadderStanding(rules), rating };
  const division = Math.max(0, standing.division - rules.seasonDrop);
  return { ...standing, rating, division, points: 0, promotion: null, promotionCredit: false, protectedGames: 0,
    games: 0, wins: 0, peak: division };
}

/** Moving to a harder bracket costs transferDrop divisions and transferRatingDrop rating; points carry over. */
export function transferLadderStanding(standing: LadderStanding, rules: LadderRules = DEFAULT_LADDER_RULES): LadderStanding {
  if (standing.division === null) return createLadderStanding(rules);
  const division = Math.max(0, standing.division - rules.transferDrop);
  return { ...standing, rating: standing.rating - rules.transferRatingDrop, division, promotion: null,
    promotionCredit: false, protectedGames: 0, games: 0, wins: 0, peak: division };
}

export interface LadderQueueEntry {
  id: string;
  rating: number;
  joinedAtMs: number;
}

/**
 * Pairs the queue. Each entry's window widens with every started waiting minute; two entries may meet when their
 * rating gap fits the wider window. Earlier entries choose first and take the closest rating.
 */
export function pairLadderQueue<T extends LadderQueueEntry>(entries: readonly T[], nowMs: number,
  canPair: (a: T, b: T) => boolean = () => true, rules: LadderRules = DEFAULT_LADDER_RULES): [T, T][] {
  const window = (entry: T) => Math.min(rules.pairWindowMax,
    rules.pairWindowStep * (1 + Math.floor(Math.max(0, nowMs - entry.joinedAtMs) / 60_000)));
  const queue = [...entries].sort((a, b) => a.joinedAtMs - b.joinedAtMs);
  const taken = new Set<T>();
  const pairs: [T, T][] = [];
  for (const a of queue) {
    if (taken.has(a)) continue;
    let best: T | null = null;
    for (const b of queue) {
      if (b === a || taken.has(b) || !canPair(a, b)) continue;
      const gap = Math.abs(a.rating - b.rating);
      if (gap > Math.max(window(a), window(b))) continue;
      if (!best || gap < Math.abs(a.rating - best.rating)) best = b;
    }
    if (best) {
      taken.add(a).add(best);
      pairs.push([a, best]);
    }
  }
  return pairs;
}

/** Leaderboard order. Unplaced standings sort last; leave them off the board. */
export function compareLadderStandings(a: LadderStanding, b: LadderStanding,
  rules: LadderRules = DEFAULT_LADDER_RULES): number {
  if (a.division === null || b.division === null) return (a.division === null ? 1 : 0) - (b.division === null ? 1 : 0);
  const points = (s: LadderStanding) => s.promotion ? rules.divisionPoints : s.points;
  return b.division - a.division || points(b) - points(a) || b.wins - a.wins || a.games - b.games;
}
