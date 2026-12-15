import { afterEach, describe, expect, it } from "vitest";
import { signUp, startTestServer, stopEverything, type TestClient, type TestServer } from "./support";

afterEach(stopEverything);

/**
 * Three players start at the spawn. Ann and Ben stay there; Cal walks to the far end of the yard, out of their area of
 * interest. Coordinates refer to the sample map in examples/duel/map.ts.
 */
async function threePlayers(server: TestServer) {
  const ann = await signUp(server, "ann");
  const ben = await signUp(server, "ben");
  const cal = await signUp(server, "cal");
  await cal.client.ok("walk", { route: [[3, 7], [36, 7]] });
  return { ann, ben, cal };
}

/** A round trip on `client`, so every push sent to it before this point has arrived. */
const settle = (client: TestClient) => client.ok("state");

describe("walking, presence and chat", () => {
  it("shows a walk to nearby players only", async () => {
    const server = await startTestServer();
    const { ann, ben, cal } = await threePlayers(server);
    const benFrom = ben.client.pushes.length;
    const calFrom = cal.client.pushes.length;

    const walked = await ann.client.ok("walk", { route: [[5, 4]] });
    expect([walked.player.x, walked.player.y]).toEqual([5, 4]);

    const seen = await ben.client.waitForPush((message) => message.type === "playerMoved" && message.accountId === ann.welcome.player.accountId, benFrom);
    expect([seen.x, seen.y]).toEqual([5, 4]);
    await settle(cal.client);
    expect(cal.client.pushes.slice(calFrom).filter((message) => message.accountId === ann.welcome.player.accountId)).toEqual([]);
  });

  it("rejects a walk through a wall and leaves the player in place", async () => {
    const server = await startTestServer();
    const { client, welcome } = await signUp(server, "dora");
    // The wall at x = 11 stands between the spawn and (14, 4).
    const refused = await client.send("walk", { route: [[14, 4]] });
    expect(refused).toMatchObject({ type: "error", code: "ROUTE_BLOCKED" });
    const { player } = await client.ok("state");
    expect([player.x, player.y]).toEqual([welcome.player.x, welcome.player.y]);
  });

  it("delivers local chat to players in view and world chat to everyone", async () => {
    const server = await startTestServer();
    const { ann, ben, cal } = await threePlayers(server);
    const benFrom = ben.client.pushes.length;
    const calFrom = cal.client.pushes.length;

    await ann.client.ok("chat", { channel: "local", content: "anyone up for a duel?" });
    const local = await ben.client.waitForPush((message) => message.type === "chat", benFrom);
    expect(local.message).toMatchObject({ channel: "local", content: "anyone up for a duel?", accountId: ann.welcome.player.accountId });
    await settle(cal.client);
    expect(cal.client.pushes.slice(calFrom).filter((message) => message.type === "chat")).toEqual([]);

    await ann.client.ok("chat", { channel: "world", content: "hello yard" });
    const world = await cal.client.waitForPush((message) => message.type === "chat", calFrom);
    expect(world.message).toMatchObject({ channel: "world", content: "hello yard" });
  });

  it("rate-limits world chat", async () => {
    const server = await startTestServer();
    const { client } = await signUp(server, "eve");
    let accepted = 0;
    let refusal: Record<string, any> | undefined;
    while (!refusal && accepted < 50) {
      const reply = await client.send("chat", { channel: "world", content: `message ${accepted}` });
      if (reply.type === "error") refusal = reply;
      else accepted++;
    }
    expect(accepted).toBeGreaterThan(0);
    expect(refusal).toMatchObject({ code: "CHAT_RATE_LIMIT", playerFacing: true });
    expect(refusal!.retryAfterSeconds).toBeGreaterThan(0);
  });
});
