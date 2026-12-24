import { describe, expect, it } from "vitest";
import {
  DEFAULT_LADDER_RULES, compareLadderStandings, createLadderStanding, nextSeasonStanding, pairLadderQueue,
  ratingDivision, settleLadderMatch, transferLadderStanding, type LadderStanding,
} from "wego-engine/rules/ladder";

/** A placed standing whose rating sits mid-division `ratingAt`, so a game against an equal rating stays there. */
function placed(division: number, patch: Partial<LadderStanding> = {}, ratingAt = division): LadderStanding {
  return { ...createLadderStanding(), placementGames: 3, division, peak: division, rating: 930 + 60 * ratingAt, ...patch };
}

/** Plays against an equal rating; matchPoints / 10 is the length factor before the square root. */
function play(standing: LadderStanding, won: boolean, matchPoints = 10, forfeit = false) {
  return settleLadderMatch(standing, { won, opponentRating: standing.rating, matchPoints, referencePoints: 10, forfeit });
}

describe("ladder", () => {
  it("gives a longer match more to the winner and costs its loser less", () => {
    const short = { win: play(placed(4, { points: 50 }), true, 1), loss: play(placed(4, { points: 50 }), false, 1) };
    const long = { win: play(placed(4, { points: 50 }), true, 25.6), loss: play(placed(4, { points: 50 }), false, 25.6) };
    expect([short.win.delta, short.loss.delta, long.win.delta, long.loss.delta]).toEqual([38, -41, 74, -23]);
    expect(long.win.standing.rating - placed(4).rating).toBe(24);
  });

  it("caps field points, forfeits, the rating adjustment and the smallest loss", () => {
    expect(play(placed(4), true, 1e6).fieldPoints).toBe(64);
    expect(play(placed(4), true, 1e6, true).fieldPoints).toBe(28);
    expect(play(placed(0, { points: 10 }, 11), true).delta).toBe(65);
    expect(play(placed(11, { points: 50 }, 0), false).delta).toBe(-45);
    expect(settleLadderMatch(placed(4, { points: 50 }), { won: false, opponentRating: placed(4).rating, matchPoints: 1e6, referencePoints: 10 },
      { ...DEFAULT_LADDER_RULES, lossBase: 30 }).delta).toBe(-5);
  });

  it("places after three games one division below the rating, at most division 8", () => {
    let s = createLadderStanding();
    const events: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      const result = play(s, true);
      events.push(result.event);
      expect(result.delta).toBe(0);
      s = result.standing;
    }
    expect(events).toEqual(["placement", "placement", "placed"]);
    expect(s).toMatchObject({ division: ratingDivision(s.rating) - 1, points: 50, games: 3, wins: 3, peak: s.division });
    expect(play({ ...createLadderStanding(), placementGames: 2, rating: 2000 }, true).standing.division).toBe(8);
  });

  it("runs promotion series: one win above the rating, best of three otherwise, with a carried win", () => {
    const start = play(placed(2, { points: 90 }, 4), true);
    expect(start).toMatchObject({ event: "promotion-start", standing: { points: 100, promotion: { wins: 0, losses: 0, target: 1 } } });
    expect(play(start.standing, true)).toMatchObject({ event: "promoted", delta: 0,
      standing: { division: 3, points: 0, promotion: null, protectedGames: 3, peak: 3 } });
    expect(play(start.standing, false)).toMatchObject({ event: "promotion-failed", delta: -25,
      standing: { division: 2, points: 75, promotionCredit: false } });

    let s = play(placed(2, { points: 90 }), true).standing;
    expect(s.promotion).toEqual({ wins: 0, losses: 0, target: 2 });
    const events: unknown[] = [];
    for (const won of [false, true, false]) {
      const result = play(s, won);
      events.push([result.event, result.delta]);
      s = result.standing;
    }
    expect(events).toEqual([["promotion-game", 0], ["promotion-game", 0], ["promotion-failed", -25]]);
    expect(s).toMatchObject({ division: 2, points: 75, promotion: null, promotionCredit: true });
    s = play(s, true).standing;
    expect(s.promotion).toEqual({ wins: 1, losses: 0, target: 2 });
    expect(play(s, true)).toMatchObject({ event: "promoted", standing: { division: 3, promotionCredit: false } });

    expect(play(placed(4, { points: 90 }), true)).toMatchObject({ event: "division-up", standing: { division: 5, points: 40 } });
    expect(play(placed(11, { points: 90 }), true)).toMatchObject({ event: "none", standing: { division: 11, points: 140 } });
  });

  it("drops a division below zero points unless just promoted into the tier", () => {
    expect(play(placed(4, { points: 10 }), false)).toMatchObject({ event: "division-down", delta: -35,
      standing: { division: 3, points: 75, peak: 4 } });
    expect(play(placed(3, { points: 10, protectedGames: 1 }), false)).toMatchObject({ event: "none",
      standing: { division: 3, points: 0, protectedGames: 0 } });
    expect(play(placed(3, { points: 10 }), false).standing).toMatchObject({ division: 2, points: 75 });
    expect(play(placed(4, { points: 10, protectedGames: 2 }), false).standing.division).toBe(3);
    expect(play(placed(0, { points: 10 }), false).standing).toMatchObject({ division: 0, points: 0 });
  });

  it("resets a season and moves to a harder bracket", () => {
    const s = placed(7, { rating: 1400, points: 80, protectedGames: 2, promotionCredit: true, games: 30, wins: 20, peak: 8 });
    expect(nextSeasonStanding(s)).toMatchObject({ division: 5, points: 0, rating: 1300, protectedGames: 0,
      promotionCredit: false, games: 0, wins: 0, peak: 5 });
    expect(nextSeasonStanding({ ...createLadderStanding(), placementGames: 2, rating: 1000 }))
      .toEqual({ ...createLadderStanding(), rating: 1100 });
    expect(transferLadderStanding(s)).toMatchObject({ division: 4, points: 80, rating: 1220, games: 0, peak: 4 });
    expect(transferLadderStanding({ ...createLadderStanding(), rating: 1500 })).toEqual(createLadderStanding());
  });

  it("widens pairing windows with waiting time and lets earlier entries take the closest rating", () => {
    const a = { id: "a", rating: 1200, joinedAtMs: 0 }, b = { id: "b", rating: 1300, joinedAtMs: 0 };
    expect(pairLadderQueue([a, b], 59_000)).toEqual([]);
    expect(pairLadderQueue([a, b], 60_000)).toEqual([[a, b]]);
    expect(pairLadderQueue([a, { ...b, joinedAtMs: 50_000 }], 61_000)).toEqual([[a, { ...b, joinedAtMs: 50_000 }]]);
    expect(pairLadderQueue([a, { ...b, rating: 1381 }], 600_000)).toEqual([]);
    expect(pairLadderQueue([a, b], 60_000, () => false)).toEqual([]);

    const late = { id: "c", rating: 1250, joinedAtMs: 1 }, near = { id: "d", rating: 1210, joinedAtMs: 2 };
    expect(pairLadderQueue([near, late, a, b], 120_000).map(([x, y]) => [x.id, y.id])).toEqual([["a", "d"], ["b", "c"]]);
  });

  it("orders the board by division, points, wins and games", () => {
    const board = [placed(4, { points: 20 }), placed(5, { points: 0 }), createLadderStanding(),
      placed(5, { points: 90, promotion: { wins: 0, losses: 0, target: 2 } }), placed(4, { points: 20, wins: 3 })];
    expect(board.sort(compareLadderStandings).map((s) => [s.division, s.points, s.wins]))
      .toEqual([[5, 90, 0], [5, 0, 0], [4, 20, 3], [4, 20, 0], [null, 0, 0]]);
  });
});
