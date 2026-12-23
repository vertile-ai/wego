import { gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { signUp, startTestServer, stopEverything, type TestClient, type TestServer } from "./support";

afterEach(stopEverything);

/**
 * More than CROWD_SIZE (64) players in one area: moves are batched into "playerRoutes" pushes every 83 ms of server
 * time, and a socket that stops reading misses batches and is recovered with fresh rows once it drains. Runs over
 * real sockets in both engines (`npm test` and `npm run test:rust`). Coordinates refer to examples/duel/map.ts.
 */

type Message = Record<string, any>;
type Row = [string, number, number];

const CROWD = 70;
const SPAWN_AREA_CELLS: [number, number][] = [[4, 4], [5, 4], [6, 4], [4, 5], [5, 5], [6, 5], [4, 3], [5, 3]];

/** Decodes a playerRoutes push, gzipped or not. */
function routesOf(message: Message): Row[] {
  return message.gzip ? JSON.parse(gunzipSync(Buffer.from(message.gzip, "base64")).toString()) : message.routes;
}

async function crowd(server: TestServer) {
  const players: { client: TestClient; id: string }[] = [];
  // The last player signs up alone, after everyone else, so every earlier player gets a push for it.
  for (let start = 0; start < CROWD; start += 10) {
    const size = start + 10 >= CROWD ? CROWD - start - 1 : 10;
    const batch = await Promise.all(Array.from({ length: size }, (_, index) =>
      signUp(server, `crowd${String(start + index).padStart(3, "0")}`)));
    players.push(...batch.map(({ client, welcome }) => ({ client, id: welcome.player.accountId as string })));
  }
  const final = await signUp(server, `crowd${String(CROWD - 1).padStart(3, "0")}`);
  players.push({ client: final.client, id: final.welcome.player.accountId });
  const last = players.at(-1)!.id;
  await Promise.all(players.slice(0, -1).map(({ client }) =>
    client.waitForPush((message) => message.type === "playerMoved" && message.accountId === last)));
  return players;
}

describe("crowded area", () => {
  it("batches moves, keeps departures and arrivals in order, and recovers a socket that stopped reading", async () => {
    const server = await startTestServer();
    const players = await crowd(server);
    const [observer, mover, traveller, slow] = players;
    const movers = players.slice(4, 44);

    // 1. Forty moves in one batch window reach everyone in one gzipped playerRoutes push.
    let from = observer.client.pushes.length;
    await Promise.all(movers.map(({ client }, index) => client.ok("walk", { route: [SPAWN_AREA_CELLS[index % SPAWN_AREA_CELLS.length]] })));
    expect(observer.client.pushes.slice(from).filter((message) => message.type === "playerRoutes")).toEqual([]);
    await server.advanceClock(100);
    const batch = await observer.client.waitForPush((message) => message.type === "playerRoutes", from);
    expect(batch.gzip).toEqual(expect.any(String));
    const rows = routesOf(batch);
    expect(rows).toHaveLength(movers.length);
    movers.forEach(({ id }, index) => expect(rows).toContainEqual([id, ...SPAWN_AREA_CELLS[index % SPAWN_AREA_CELLS.length]]));

    // 2. Leaving the crowd is told at once, both ways, before the walk reply; coming back is told at once too.
    from = observer.client.pushes.length;
    const travellerFrom = traveller.client.pushes.length;
    await traveller.client.ok("walk", { route: [[3, 7], [36, 7]] });
    const departures = traveller.client.pushes.slice(travellerFrom).filter((message) => message.type === "playerLeft");
    expect(departures).toHaveLength(CROWD - 1);
    await traveller.client.ok("walk", { route: [[3, 7], [4, 4]] });
    const arrivals = traveller.client.pushes.slice(travellerFrom).filter((message) => message.type === "playerMoved");
    expect(arrivals).toHaveLength(CROWD - 1);
    const seen = await observer.client.waitForPush((message) => message.type === "playerMoved" && message.accountId === traveller.id, from);
    expect([seen.x, seen.y]).toEqual([4, 4]);
    const order = observer.client.pushes.slice(from).filter((message) => message.accountId === traveller.id).map((message) => message.type);
    expect(order).toEqual(["playerLeft", "playerMoved"]);

    // 3. A socket that stops reading misses batches while its send buffer is full, then gets fresh rows.
    await slow.client.ok("state");
    slow.client.socket.pause();
    const slowFrom = slow.client.pushes.length;
    // Each reply echoes the unknown request type (~60 kB), filling the slow socket's buffers with megabytes.
    for (let index = 0; index < 150; index++) void slow.client.send("x".repeat(60_000));
    // Requests of one connection run in order, so this chat proves the server has queued every reply before it.
    from = observer.client.pushes.length;
    void slow.client.send("chat", { channel: "local", content: "still here" });
    await observer.client.waitForPush((message) => message.type === "chat" && message.message.accountId === slow.id, from);

    await mover.client.ok("walk", { route: [[5, 4]] });
    await server.advanceClock(100);
    await observer.client.waitForPush((message) => message.type === "playerRoutes"
      && routesOf(message).some(([id, x, y]) => id === mover.id && x === 5 && y === 4), from);
    await mover.client.ok("walk", { route: [[6, 4]] });
    await server.advanceClock(100);
    await observer.client.waitForPush((message) => message.type === "playerRoutes"
      && routesOf(message).some(([id, x, y]) => id === mover.id && x === 6 && y === 4), from);

    slow.client.socket.resume();
    // Recovery runs on the flush after the drain; keep the server clock moving until it arrives.
    let recovery: Message | undefined;
    for (let attempt = 0; attempt < 50 && !recovery; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      await server.advanceClock(100);
      recovery = slow.client.pushes.slice(slowFrom).find((message) => message.type === "playerRoutes");
    }
    expect(recovery).toBeDefined();
    const fresh = routesOf(recovery!);
    expect(fresh).toContainEqual([mover.id, 6, 4]);
    expect(fresh).not.toContainEqual([mover.id, 5, 4]);
    // The missed batches themselves never arrive.
    const routePushes = slow.client.pushes.slice(slowFrom).filter((message) => message.type === "playerRoutes");
    expect(routePushes).toHaveLength(1);
  });
});
