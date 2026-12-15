import { afterEach, describe, expect, it } from "vitest";
import { attackFirstEnemy, eventually, logIn, playPve, signUp, startTestServer, stopEverything } from "./support";

afterEach(stopEverything);

describe("PvE battles", () => {
  it("plays a battle to the end and persists the result", async () => {
    const server = await startTestServer();
    const { client } = await signUp(server, "fay");
    const before = (await client.ok("state")).player;

    const { battle } = await client.ok("startBattle", { mode: "pve" });
    expect(battle).toMatchObject({ mode: "pve", side: "ours", phase: "planning", round: 1 });
    expect((await client.ok("state")).battleId).toBe(battle.battleId);

    const { final, rounds } = await playPve(client, battle);
    expect(rounds.length).toBeGreaterThan(0);
    for (const events of rounds) expect(events.length).toBeGreaterThan(0);
    const ending = rounds.at(-1)!.find((event) => event.type === "BattleEnded");
    expect(ending).toMatchObject(final.outcome!);

    const won = final.outcome!.winner === "ours";
    const lost = final.outcome!.winner === "enemy";
    const after = (await client.ok("state")).player;
    expect(after.wins - before.wins).toBe(won ? 1 : 0);
    expect(after.losses - before.losses).toBe(lost ? 1 : 0);
    expect((await client.ok("state")).battleId).toBeNull();

    await server.restart();
    const { reply } = await logIn(server, "fay");
    expect([reply.player.wins, reply.player.losses]).toEqual([after.wins, after.losses]);
  });

  it("replays the same events for the same seed and orders, and different events for another seed", async () => {
    async function eventsFor(seed: string) {
      const server = await startTestServer(seed);
      const { client } = await signUp(server, "gus");
      const { rounds } = await playPve(client, (await client.ok("startBattle", { mode: "pve" })).battle);
      await server.stop();
      return rounds;
    }
    const first = await eventsFor("seed-one");
    const second = await eventsFor("seed-one");
    const other = await eventsFor("seed-two");
    expect(second).toEqual(first);
    expect(other).not.toEqual(first);
  });

  it("gives a side that misses the planning deadline auto-orders and resolves the round", async () => {
    const server = await startTestServer();
    const { client } = await signUp(server, "hal");
    const { battle } = await client.ok("startBattle", { mode: "pve" });
    const from = client.pushes.length;

    await server.advanceClock(battle.planningDeadlineMs - await server.clock());
    const update = await client.waitForPush((message) => message.type === "battleUpdate" && message.battle.round === 2, from);
    expect(update.battle.phase).toBe("presenting");
    expect(update.battle.events.length).toBeGreaterThan(0);

    const commands = await eventually(async () => {
      const rows = await server.query("SELECT side, source FROM battle_commands WHERE battle_id = $1 AND round = 1 ORDER BY side", [battle.battleId]);
      return rows.length === 2 ? rows : undefined;
    });
    expect(commands).toEqual([{ side: "enemy", source: "server" }, { side: "ours", source: "timeout" }]);
  });

  it("rejects orders for units that are not the player's", async () => {
    const server = await startTestServer();
    const { client } = await signUp(server, "ivy");
    const { battle } = await client.ok("startBattle", { mode: "pve" });
    const enemyOrders = attackFirstEnemy(battle, "enemy");
    const refused = await client.send("orders", { battleId: battle.battleId, round: 1, orders: enemyOrders });
    expect(refused).toMatchObject({ type: "error", playerFacing: true });
  });
});
