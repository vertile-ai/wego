import { afterEach, describe, expect, it } from "vitest";
import { attackFirstEnemy, signUp, startTestServer, stopEverything } from "./support";

afterEach(stopEverything);

describe("PvP battles", () => {
  it("waits for the second account, shows each side its own view, and streams rounds to a spectator", async () => {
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

    let guestView = joined;
    while (guestView.phase !== "finished") {
      const watcherFrom = watcher.client.pushes.length;
      const guestFrom = guest.client.pushes.length;
      const hostView = (await host.client.ok("orders", { battleId: opened.battleId, round: guestView.round, orders: attackFirstEnemy(guestView, "ours") })).battle;
      expect(hostView).toMatchObject({ side: "ours", ordersSubmitted: true, opponentSubmitted: false });
      const told = await guest.client.waitForPush((message) => message.type === "battleUpdate" && message.battle.opponentSubmitted, guestFrom);
      expect(told.battle).toMatchObject({ side: "enemy", ordersSubmitted: false });

      guestView = (await guest.client.ok("orders", { battleId: opened.battleId, round: guestView.round, orders: attackFirstEnemy(guestView) })).battle;
      expect(guestView.phase).toBe("presenting");
      const pushed = await watcher.client.waitForPush((message) => message.type === "spectateUpdate" && message.battle.phase === "presenting", watcherFrom);
      expect(pushed.battle.events).toEqual(guestView.events);

      // PvP presentation ends when both sides have acknowledged it.
      const hostAck = (await host.client.ok("presented", { battleId: opened.battleId, round: guestView.round })).battle;
      expect(hostAck.phase).toBe("presenting");
      guestView = (await guest.client.ok("presented", { battleId: opened.battleId, round: guestView.round })).battle;
    }
    expect(guestView.outcome).not.toBeNull();

    const hostRecord = (await host.client.ok("state")).player;
    const guestRecord = (await guest.client.ok("state")).player;
    const winner = guestView.outcome.winner;
    expect(hostRecord.wins - host.welcome.player.wins).toBe(winner === "ours" ? 1 : 0);
    expect(guestRecord.wins - guest.welcome.player.wins).toBe(winner === "enemy" ? 1 : 0);
  });
});
