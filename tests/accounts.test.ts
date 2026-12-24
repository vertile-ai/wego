import { afterEach, describe, expect, it } from "vitest";
import type { LoginRecord } from "../server/accounts";
import { connect, logIn, signUp, startTestServer, stopEverything } from "./support";

afterEach(stopEverything);

describe("accounts and sessions", () => {
  it("registers an account, logs in again, and rejects a wrong password", async () => {
    const server = await startTestServer();
    const { client, welcome } = await signUp(server, "alice");
    expect(welcome.type).toBe("welcome");
    expect(welcome.player.name).toBe("Player alice");
    await client.close();

    const again = await logIn(server, "alice");
    expect(again.reply.type).toBe("welcome");
    expect(again.reply.player.accountId).toBe(welcome.player.accountId);

    const wrong = await logIn(server, "alice", "not the password");
    expect(wrong.reply.type).toBe("error");
    expect(wrong.reply.playerFacing).toBe(true);
  });

  it("signs in through the game's authenticate hook and falls back to username and password", async () => {
    let login: LoginRecord | undefined;
    const server = await startTestServer(undefined, async (message) => (message.token === "game-session" ? login : undefined));
    const { client, welcome } = await signUp(server, "gina");
    await client.close();
    const [row] = await server.query("SELECT login_id, username, password_hash, account_type, ai_access_enabled FROM logins");
    login = { loginId: String(row!.login_id), username: row!.username, passwordHash: row!.password_hash, accountType: row!.account_type, aiAccessEnabled: row!.ai_access_enabled };

    const byToken = await connect(server);
    expect((await byToken.ok("login", { token: "game-session" })).player.accountId).toBe(welcome.player.accountId);
    await byToken.close();
    expect((await (await connect(server)).send("login", { token: "unknown" })).playerFacing).toBe(true);
    expect((await logIn(server, "gina")).reply.type).toBe("welcome");
  });

  it("refuses requests before login, malformed messages and unknown request types", async () => {
    const server = await startTestServer();
    const client = await connect(server);
    expect((await client.send("state")).type).toBe("error");

    const before = client.pushes.length;
    client.raw("this is not json");
    const malformed = await client.waitForPush((message) => message.type === "error", before);
    expect(malformed.requestId).toBeUndefined();

    await client.ok("register", { username: "bob", password: "correct horse" });
    expect((await client.send("fly")).type).toBe("error");
    expect((await client.send("state")).type).toBe("state");
  });

  it("ends the first session when the same account logs in elsewhere", async () => {
    const server = await startTestServer();
    const { client: first } = await signUp(server, "carol");
    const { client: second, reply } = await logIn(server, "carol");
    expect(reply.type).toBe("welcome");

    const ended = await first.waitForPush((message) => message.type === "sessionEnded");
    expect(ended.reason).toBe("replaced");
    expect(await first.closed).toBe(4001);
    expect((await second.ok("state")).player.name).toBe("Player carol");
  });

  it("creates and enters roles through role selection", async () => {
    const server = await startTestServer();
    const client = await connect(server);
    const empty = await client.ok("register", { username: "dave", password: "correct horse", selectRole: true });
    expect(empty).toMatchObject({ type: "roles", roles: [] });

    const created = await client.ok("createRole", { playerName: "Dave the Bold" });
    expect(created.roles).toHaveLength(1);
    expect(created.roles[0].playerName).toBe("Dave the Bold");

    const entered = await client.ok("enterRole", { playerId: created.roles[0].playerId });
    expect(entered.type).toBe("welcome");
    expect(entered.player.accountId).toBe(created.roles[0].playerId);
  });

  it("keeps player state across a full server restart", async () => {
    const server = await startTestServer();
    const { client, welcome } = await signUp(server, "erin");
    const start = [welcome.player.x, welcome.player.y];
    const destination = [start[0] + 2, start[1] + 2];
    await client.ok("walk", { route: [destination] });

    await server.restart();
    const { reply } = await logIn(server, "erin");
    expect([reply.player.x, reply.player.y]).toEqual(destination);
  });

  it("shuts down promptly with a client still connected, closing it with 1001 and keeping its state", async () => {
    const server = await startTestServer();
    const { client, welcome } = await signUp(server, "fred");
    const destination = [welcome.player.x + 2, welcome.player.y + 2];
    await client.ok("walk", { route: [destination] });

    const started = Date.now();
    await server.restart({ keepClients: true });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(await client.closed).toBe(1001);

    const { reply } = await logIn(server, "fred");
    expect([reply.player.x, reply.player.y]).toEqual(destination);
  });
});
