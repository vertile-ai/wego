import { expect, it } from "vitest";
import { tournament, type SeriesScore, type TournamentRules } from "wego-engine/rules/tournament";

const entrants = (count: number) => Array.from({ length: count }, (_, i) => "P" + (i + 1));

function finish(rules: TournamentRules, loseUpperFinalist = false) {
  const scores: Record<string, SeriesScore> = {};
  const rounds: [string, number][] = [];
  let board = tournament(rules);
  while (board.next) {
    const { kind, bo, matches } = board.next;
    rounds.push([kind, bo]);
    for (const { a, b, key, bye, winner } of matches) {
      if (bye || winner) continue;
      if (!a || !b || a === b || scores[key]) throw Error("Invalid pairing " + key);
      const need = Math.ceil(bo / 2);
      scores[key] = { a, b, score: loseUpperFinalist && kind === "final" ? [0, need] : [need, 0] };
    }
    board = tournament(rules, scores);
  }
  return { board, rounds, scores };
}

it("admits the threshold itself, seeds byes and leaves undecided opponents pending", () => {
  const rules = { players: entrants(11), format: "auto", bestOf: 1, directKnockoutThreshold: 11 } as const;
  const opening = tournament(rules);
  expect(opening.points).toHaveLength(0);
  expect(opening.rounds[0].matches.filter(m => m.bye).map(m => m.winner).sort()).toEqual(entrants(5));
  expect(opening.rounds[1].matches[0]).toEqual({ key: "k8s1", a: "P1", b: null });
  const { board, scores } = finish(rules);
  expect(Object.keys(scores)).toHaveLength(10);
  expect(board.champion).toBe("P1");
  expect(board.rounds.every(r => r.bo === 1)).toBe(true);
  expect(() => tournament({ ...rules, roundBestOf: { final: 2 } })).toThrow("odd");
});

it("counts only completed series and awards the pool winner without a playoff", () => {
  const rules = { players: entrants(3), format: "round-robin", bestOf: 3, winPoints: 4, lossPoints: 0 } as const;
  const board = tournament(rules, { p1: { a: "P2", b: "P3", score: [1, 0] } });
  expect(board.completed).toBe(0);
  expect(board.champion).toBeNull();
  expect(board.rounds).toHaveLength(0);
  expect(finish(rules).board.table[0]).toMatchObject({ name: "P1", points: 8, diff: 4 });
});

it("gives both sides a loss when neither can play a pool series", () => {
  const rules = { players: entrants(3), format: "round-robin", bestOf: 3 } as const;
  const { a, b } = tournament(rules).points[0] as { a: string; b: string };
  const board = tournament(rules, { p1: { a, b, score: [0, 0], doubleForfeit: true } });
  expect(board.completed).toBe(1);
  expect(board.table.filter(r => [a, b].includes(r.name)).map(r => [r.won, r.lost, r.points])).toEqual([[0, 1, 1], [0, 1, 1]]);
  expect(() => tournament({ players: entrants(2), format: "single", bestOf: 1 },
    { k2s1: { a: "P1", b: "P2", score: [0, 0], doubleForfeit: true } })).toThrow("pool");
});

it("qualifies each pool independently and respects stage-specific series lengths", () => {
  const { board, rounds, scores } = finish({ players: entrants(32), format: "auto", groupSize: 4, advancePerGroup: 2,
    bestOf: 1, roundBestOf: { points: 3, 8: 5, 4: 1, final: 9 } });
  expect(board.points).toHaveLength(48);
  expect(board.table.slice(0, 16).every(r => r.rank <= 2)).toBe(true);
  expect(Object.keys(scores)).toHaveLength(63);
  expect(rounds.map(([, bo]) => bo)).toEqual([3, 1, 5, 1, 9]);
});

it("drops real losses only and resets the final if the undefeated entrant loses", () => {
  for (const reset of [false, true]) {
    const { board, scores } = finish({ players: entrants(6), format: "double", bestOf: 1,
      roundBestOf: { upperFinal: 3, lower: 5 } }, reset);
    expect(board.finals).toHaveLength(reset ? 2 : 1);
    expect(board.finals.every(r => r.bo === 1)).toBe(true);
    expect(board.lower.every(r => r.bo === 5)).toBe(true);
    const losses = Object.values(scores).map(s => s.score[0] ? s.b : s.a);
    for (const p of entrants(6)) {
      expect(losses.filter(name => name === p)).toHaveLength(p === board.champion ? Number(reset) : 2);
    }
  }
});
