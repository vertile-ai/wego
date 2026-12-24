import { randomBytes } from "node:crypto";
import pg from "pg";
import { WebSocket } from "ws";
import type { DuelEvent, DuelView } from "../examples/duel/battle";
import { DEFAULT_DATABASE_URL, startDuelServer, type DuelServerOptions } from "../examples/duel/server";

/** Admin connection used to create and drop one temporary database per test server. */
const ADMIN_URL = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
const PASSWORD = "correct horse";

type Message = Record<string, any>;

async function admin<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  try { return await work(client); } finally { await client.end(); }
}

async function createTestDatabase(): Promise<string> {
  const name = `engine_test_${process.pid}_${randomBytes(4).toString("hex")}`;
  await admin((client) => client.query(`CREATE DATABASE ${name}`));
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

async function dropTestDatabase(databaseUrl: string): Promise<void> {
  const name = new URL(databaseUrl).pathname.slice(1);
  if (!name.startsWith("engine_test_")) throw new Error(`Refusing to drop ${name}: not a test database.`);
  await admin(async (client) => {
    // pool.end() can resolve before its connections are gone; forcing the drop then would kill them mid-close.
    for (let attempt = 0; attempt < 200; attempt++) {
      const { rows } = await client.query("SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = $1", [name]);
      if (rows[0].count === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  });
}

export interface TestServer {
  port: number;
  databaseUrl: string;
  /** Restarts the server on the same database; with keepClients the server closes still-connected clients itself. */
  restart(options?: { keepClients?: boolean }): Promise<void>;
  stop(): Promise<void>;
  /** Moves the agent-mode clock forward through the real control endpoint. */
  advanceClock(ms: number): Promise<void>;
  clock(): Promise<number>;
  /** Runs SQL against the test database, for checking what was persisted. */
  query(text: string, values?: unknown[]): Promise<Message[]>;
  http(path: string, init?: { method?: string; body?: unknown; token?: string; origin?: string }): Promise<{ status: number; body: Message }>;
}

const running = new Set<TestServer>();
const clients = new Set<TestClient>();

/** Boots the sample in agent mode against a fresh temporary database. Stopped by `stopEverything`. */
export async function startTestServer(seed = `seed-${randomBytes(4).toString("hex")}`, authenticate?: DuelServerOptions["authenticate"]): Promise<TestServer> {
  const databaseUrl = await createTestDatabase();
  let instance = await startDuelServer({ databaseUrl, agent: { seed }, authenticate });
  const http: TestServer["http"] = async (path, init = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.port}${path}`, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: {
        "content-type": "application/json",
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        ...(init.origin ? { origin: init.origin } : {}),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : {} };
  };
  const server: TestServer = {
    port: instance.port,
    databaseUrl,
    async restart({ keepClients = false } = {}) {
      if (!keepClients) await closeClients();
      await instance.close();
      instance = await startDuelServer({ databaseUrl, agent: { seed }, authenticate });
      server.port = instance.port;
    },
    async stop() {
      if (!running.delete(server)) return;
      await closeClients();
      await instance.close();
      await dropTestDatabase(databaseUrl);
    },
    async advanceClock(ms) {
      const { status } = await http("/api/agent/clock/advance", { body: { ms } });
      if (status !== 200) throw new Error(`Advancing the clock failed with ${status}.`);
    },
    clock: async () => (await http("/api/agent/clock")).body.nowMs,
    async query(text, values = []) {
      const client = new pg.Client({ connectionString: databaseUrl });
      await client.connect();
      try { return (await client.query(text, values)).rows; } finally { await client.end(); }
    },
    http,
  };
  running.add(server);
  return server;
}

export async function stopEverything(): Promise<void> {
  for (const server of [...running]) await server.stop();
}

async function closeClients(): Promise<void> {
  await Promise.all([...clients].map((client) => client.close()));
}

export interface TestClient {
  /** The underlying WebSocket, e.g. to pause reading. */
  socket: WebSocket;
  /** Sends a request and resolves with its reply, which may be an error reply. */
  send(type: string, fields?: Message): Promise<Message>;
  /** Sends a request and fails the test unless the reply is a success. */
  ok(type: string, fields?: Message): Promise<Message>;
  /** Writes a raw text frame. */
  raw(text: string): void;
  /** Every message that was not a reply to a request, in arrival order. */
  pushes: Message[];
  /** Resolves with the first push at index `from` or later that matches. */
  waitForPush(match: (message: Message) => boolean, from?: number): Promise<Message>;
  closed: Promise<number>;
  close(): Promise<void>;
}

export async function connect(server: TestServer): Promise<TestClient> {
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
  await new Promise((resolve, reject) => { socket.once("open", resolve); socket.once("error", reject); });
  const pending = new Map<number, (message: Message) => void>();
  const waiters = new Set<() => void>();
  const pushes: Message[] = [];
  let nextRequestId = 1;
  const closed = new Promise<number>((resolve) => socket.once("close", (code) => {
    clients.delete(client);
    resolve(code);
  }));
  socket.on("message", (data) => {
    const message = JSON.parse(data.toString()) as Message;
    const reply = typeof message.requestId === "number" ? pending.get(message.requestId) : undefined;
    if (reply) {
      pending.delete(message.requestId);
      reply(message);
      return;
    }
    pushes.push(message);
    for (const wake of [...waiters]) wake();
  });
  const send = (type: string, fields: Message = {}) => new Promise<Message>((resolve) => {
    const requestId = nextRequestId++;
    pending.set(requestId, resolve);
    socket.send(JSON.stringify({ requestId, type, ...fields }));
  });
  const client: TestClient = {
    socket,
    send,
    async ok(type, fields) {
      const reply = await send(type, fields);
      if (reply.type === "error") throw new Error(`${type} was refused: ${reply.message}`);
      return reply;
    },
    raw: (text) => socket.send(text),
    pushes,
    waitForPush(match, from = 0) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { waiters.delete(check); reject(new Error("Timed out waiting for a push.")); }, 5_000);
        function check() {
          const found = pushes.slice(from).find(match);
          if (!found) return;
          clearTimeout(timer);
          waiters.delete(check);
          resolve(found);
        }
        waiters.add(check);
        check();
      });
    },
    closed,
    async close() {
      if (socket.readyState !== WebSocket.CLOSED) socket.close();
      await closed;
    },
  };
  clients.add(client);
  return client;
}

/** Connects and registers a new account with its first role; resolves with the client and the welcome reply. */
export async function signUp(server: TestServer, username: string): Promise<{ client: TestClient; welcome: Message }> {
  const client = await connect(server);
  const welcome = await client.ok("register", { username, password: PASSWORD, playerName: `Player ${username}` });
  return { client, welcome };
}

export async function logIn(server: TestServer, username: string, password = PASSWORD): Promise<{ client: TestClient; reply: Message }> {
  const client = await connect(server);
  return { client, reply: await client.send("login", { username, password }) };
}


/** A fixed strategy: every living unit of `side` attacks the living enemy with the lowest id. */
export function attackFirstEnemy(view: DuelView, side = view.side) {
  const living = view.units.filter((unit) => unit.hp > 0);
  const target = living.filter((unit) => unit.side !== side).sort((a, b) => a.id.localeCompare(b.id))[0];
  return living.filter((unit) => unit.side === side).map((unit) => ({ actorId: unit.id, action: "attack", targetId: target.id }));
}

/** Plays a PvE battle to the end with `attackFirstEnemy`; returns the final view and each round's events as received. */
export async function playPve(client: TestClient, start: DuelView): Promise<{ final: DuelView; rounds: DuelEvent[][] }> {
  let view = start;
  const rounds: DuelEvent[][] = [];
  while (view.phase !== "finished") {
    if (view.phase === "planning") {
      view = (await client.ok("orders", { battleId: view.battleId, round: view.round, orders: attackFirstEnemy(view) })).battle;
      rounds.push(view.events);
    } else {
      view = (await client.ok("presented", { battleId: view.battleId, round: view.round })).battle;
    }
  }
  return { final: view, rounds };
}

/** Polls until `read` returns a truthy value; for writes the server finishes after replying. */
export async function eventually<T>(read: () => Promise<T>): Promise<NonNullable<T>> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = await read();
    if (value) return value as NonNullable<T>;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("The expected value never appeared.");
}
