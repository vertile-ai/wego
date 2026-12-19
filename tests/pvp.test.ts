import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attackFirstEnemy, signUp, startTestServer, stopEverything } from "./support";

afterEach(stopEverything);

describe("PvP battles", () => {
  it("waits for both players, streams settled rounds and leaves a finished broadcast", async ({ onTestFinished }) => {
    const directory = mkdtempSync(join(tmpdir(), "duel-feed-"));
    vi.stubEnv("DUEL_BROADCAST_DIR", directory);
    onTestFinished(() => {
      vi.unstubAllEnvs();
      rmSync(directory, { recursive: true, force: true });
    });
    const server = await startTestServer();
    const host = await signUp(server, "jon");
    const guest = await signUp(server, "kim");
    const watcher = await signUp(server, "lea");

    const { battle: opened } = await host.client.ok("startBattle", { mode: "pvp" });
    expect(opened).toMatchObject({ mode: "pvp", side: "ours", waitingForOpponent: true });
    const early = await host.client.send("orders", { battleId: opened.battleId, round: 1, orders: attackFirstEnemy(opened) });
    expect(early.type).toBe("error");

    const hostFrom = host.client.pushes.length;
    const { battle: joined } = await guest.client.ok("joinBattle", { battleId: opened.battleId });
    expect(joined).toMatchObject({ side: "enemy", waitingForOpponent: false, phase: "planning" });
    await host.client.waitForPush((message) => message.type === "battleUpdate" && !message.battle.waitingForOpponent, hostFrom);

    const { battle: watched } = await watcher.client.ok("spectate", { playerId: host.welcome.player.accountId });
    expect(watched).toMatchObject({ battleId: opened.battleId, spectator: true });
    const replayId = opened.battleId;
    const read = async (afterRound: number) => {
      const { body } = await watcher.client.ok("broadcast", { replayId, afterRound });
      return JSON.parse(gunzipSync(Buffer.from(body, "base64")).toString());
    };
    expect((await watcher.client.ok("broadcasts")).replays).toMatchObject([{ replayId, rounds: 0 }]);

    let guestView = joined;
    while (guestView.phase !== "finished") {
      const watcherFrom = watcher.client.pushes.length;
      const guestFrom = guest.client.pushes.length;
      const hostView = (await host.client.ok("orders", { battleId: opened.battleId, round: guestView.round, orders: attackFirstEnemy(guestView, "ours") })).battle;
      expect(hostView).toMatchObject({ side: "ours", ordersSubmitted: true, opponentSubmitted: false });
      expect((await watcher.client.ok("broadcast", { replayId, afterRound: guestView.round - 1 })).waiting).toBe(true);
      const told = await guest.client.waitForPush((message) => message.type === "battleUpdate" && message.battle.opponentSubmitted, guestFrom);
      expect(told.battle).toMatchObject({ side: "enemy", ordersSubmitted: false });

      guestView = (await guest.client.ok("orders", { battleId: opened.battleId, round: guestView.round, orders: attackFirstEnemy(guestView) })).battle;
      expect(guestView.phase).toBe("presenting");
      const pushed = await watcher.client.waitForPush((message) => message.type === "spectateUpdate" && message.battle.phase === "presenting", watcherFrom);
      expect(pushed.battle.events).toEqual(guestView.events);
      const live = await read(guestView.round - 2);
      expect(live.rounds.at(-1).events).toEqual(guestView.events);
      expect(live.battle).not.toHaveProperty("seed");
      expect(live.battle.sides.ours).not.toHaveProperty("accountId");

      // PvP presentation ends when both sides have acknowledged it.
      const hostAck = (await host.client.ok("presented", { battleId: opened.battleId, round: guestView.round })).battle;
      expect(hostAck.phase).toBe("presenting");
      guestView = (await guest.client.ok("presented", { battleId: opened.battleId, round: guestView.round })).battle;
    }
    expect(guestView.outcome).not.toBeNull();
    expect((await read(guestView.round - 1)).result).toEqual(guestView.outcome);

    const hostRecord = (await host.client.ok("state")).player;
    const guestRecord = (await guest.client.ok("state")).player;
    const winner = guestView.outcome.winner;
    expect(hostRecord.wins - host.welcome.player.wins).toBe(winner === "ours" ? 1 : 0);
    expect(guestRecord.wins - guest.welcome.player.wins).toBe(winner === "enemy" ? 1 : 0);
  });
});
