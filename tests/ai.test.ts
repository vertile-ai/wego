import { afterEach, describe, expect, it } from "vitest";
import { startTestServer, stopEverything, type TestServer } from "./support";

afterEach(stopEverything);

async function registerAi(server: TestServer, username: string): Promise<string> {
  const { status, body } = await server.http("/api/ai/register", {
    body: { username, password: "correct horse", accountType: "ai", playerName: `Bot ${username}` },
  });
  expect(status).toBe(200);
  return body.token;
}

describe("AI entry points", () => {
  it("serves the HTTP tool API through the same game logic as the WebSocket", async () => {
    const server = await startTestServer();
    expect((await server.http("/api/ai/actions", { body: { action: "state" } })).status).toBe(401);

    const token = await registerAi(server, "robo");
    const login = await server.http("/api/ai/login", { body: { username: "robo", password: "correct horse" } });
    expect(login.status).toBe(200);

    const tools = await server.http("/api/ai/tools", { token });
    expect(tools.body.tools.map((tool: { name: string }) => tool.name)).toEqual(expect.arrayContaining(["state", "walk", "startBattle", "orders"]));

    const state = await server.http("/api/ai/actions", { token, body: { action: "state" } });
    expect(state.status).toBe(200);
    const { x, y } = state.body.player;

    const walk = await server.http("/api/ai/actions", { token, body: { action: "walk", args: { route: [[x, y + 1]] } } });
    expect(walk.status).toBe(200);
    expect([walk.body.player.x, walk.body.player.y]).toEqual([x, y + 1]);

    // The wall at x = 11 blocks this straight walk.
    const blocked = await server.http("/api/ai/actions", { token, body: { action: "walk", args: { route: [[14, y + 1]] } } });
    expect(blocked).toMatchObject({ status: 409, body: { code: "ROUTE_BLOCKED" } });

    const notATool = await server.http("/api/ai/actions", { token, body: { action: "chat", args: { channel: "world", content: "hi" } } });
    expect(notATool).toMatchObject({ status: 403, body: { code: "NOT_AN_AI_TOOL" } });
  });

  it("speaks the Model Context Protocol and plays a battle round through it", async () => {
    const server = await startTestServer();
    const token = await registerAi(server, "mcpbot");
    const rpc = async (id: number, method: string, params?: object) =>
      (await server.http("/api/ai/mcp", { token, body: { jsonrpc: "2.0", id, method, ...(params ? { params } : {}) } })).body;

    const init = await rpc(1, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(init.result.serverInfo.name).toBe("duel-example");

    const list = await rpc(2, "tools/list");
    expect(list.result.tools.map((tool: { name: string }) => tool.name)).toContain("startBattle");

    const started = await rpc(3, "tools/call", { name: "startBattle", arguments: { mode: "pve" } });
    expect(started.result.isError).toBe(false);
    const battle = started.result.structuredContent.battle;
    expect(battle.phase).toBe("planning");

    const target = battle.units.find((unit: { side: string }) => unit.side === "enemy").id;
    const orders = battle.units.filter((unit: { side: string }) => unit.side === "ours")
      .map((unit: { id: string }) => ({ actorId: unit.id, action: "attack", targetId: target }));
    const ordered = await rpc(4, "tools/call", { name: "orders", arguments: { battleId: battle.battleId, round: 1, orders } });
    // An AI-only battle skips presentation, so the next round is open for orders at once.
    expect(ordered.result.structuredContent.battle).toMatchObject({ round: 2 });
    expect(ordered.result.structuredContent.battle.events.length).toBeGreaterThan(0);

    const denied = await rpc(5, "tools/call", { name: "walk", arguments: { route: [[14, 4]] } });
    expect(denied.result).toMatchObject({ isError: true, structuredContent: { code: "ROUTE_BLOCKED" } });
  });
});
