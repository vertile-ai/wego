import { tournament, type SeriesScore, type TournamentRules } from "wego-engine/rules/tournament";

// Supply actual scores in a game. Here the first seat wins each series.
const rules: TournamentRules = {
  players: Array.from({ length: 11 }, (_, i) => "Team " + (i + 1)),
  seed: "spring", format: "auto", directKnockoutThreshold: 16,
  bestOf: 1, roundBestOf: { final: 3 },
};
const scores: Record<string, SeriesScore> = {};
let draw = tournament(rules);
while (draw.next) {
  const { kind, bo, matches } = draw.next;
  for (const { key, a, b, winner } of matches) {
    if (!a || !b || winner) continue;
    console.log(kind, key, "BO" + bo, a, "vs", b);
    scores[key] = { a, b, score: [Math.ceil(bo / 2), 0] };
  }
  draw = tournament(rules, scores);
}
console.log("Champion:", draw.champion);
