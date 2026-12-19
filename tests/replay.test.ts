import { afterEach, describe, expect, it } from "vitest";
import { eventually, playPve, signUp, startTestServer, stopEverything } from "./support";

afterEach(stopEverything);

describe("replays and battle history", () => {
  it("saves, lists and serves a finished battle, matching what the player saw", async () => {
    const server = await startTestServer();
    const { client, welcome } = await signUp(server, "max");
    const { battle } = await client.ok("startBattle", { mode: "pve" });
    const { final, rounds } = await playPve(client, battle);

    const summary = await eventually(async () =>
      (await client.ok("replays")).replays.find((entry: { battleId: string }) => entry.battleId === battle.battleId));
    expect(summary).toMatchObject({ mode: "pve", category: "pve", rounds: rounds.length, winnerSide: final.outcome!.winner });
    expect(summary.mine.side).toBe("ours");

    const { replay, verification } = await client.ok("replay", { replayId: summary.replayId, verify: true });
    expect(verification).toEqual({ ok: true });
    expect(replay.battle.accountIds.ours).toBe(welcome.player.accountId);
    expect(replay.rounds.map((round: { events: unknown[] }) => round.events)).toEqual(rounds);
    expect(replay.result).toEqual(final.outcome);

    // History is written in the background after each published change.
    const sessions = await eventually(async () => {
      const rows = await server.query("SELECT phase, current_round FROM battle_sessions WHERE battle_id = $1", [battle.battleId]);
      return rows[0]?.phase === "finished" ? rows : undefined;
    });
    expect(sessions).toEqual([{ phase: "finished", current_round: final.round }]);
    const commands = await server.query(
      "SELECT round, side, effective_orders, resolved_at_ms FROM battle_commands WHERE battle_id = $1 ORDER BY round, side",
      [battle.battleId],
    );
    expect(commands).toHaveLength(rounds.length * 2);
    for (const command of commands) {
      expect(command.resolved_at_ms).not.toBeNull();
      expect(command.effective_orders).toEqual(replay.rounds[command.round - 1].orders[command.side]);
    }
  });
});
