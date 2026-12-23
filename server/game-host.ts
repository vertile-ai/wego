import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { PlayerError } from "../player-error";
import { ActionDeniedError } from "./action-error";
import {
  createAccount, createLogin, createRole, findLogin, findRole, readAccountType, type LoginRecord, type RoleRules,
} from "./accounts";
import { createPresenceHub, send, type Area, type PresenceEntry } from "./area-of-interest";
import { hashPassword, readCredentials, verifyPassword } from "./auth";
import { ChatRateLimitError } from "./chat-store";
import type { Database } from "./database";
import { isMcpOriginAllowed } from "./mcp";

/**
 * Server shell: the `/ws` WebSocket endpoint and the authenticated AI HTTP endpoint, both calling the same game
 * logic as an account. It owns sign-in, role selection and session replacement, the in-memory account cache with
 * evict-on-write-failure, the per-connection FIFO queue, the per-account serial lock, AI bearer sessions with a
 * per-request eligibility check, and the area-of-interest hub. Everything about the game comes from a GameRuntime.
 */

export const MAX_MESSAGE_BYTES = 64 * 1024;

/** Fields of a loaded account entry the shell reads. */
export interface HostEntry<Player> extends PresenceEntry {
  player: Player;
  writer: { flushed(): Promise<void> };
}

/** One WebSocket connection as the game sees it. */
export interface HostConnection {
  socket: WebSocket;
  /** Per-connection push subscriptions; all are stopped when the connection closes. */
  subscriptions: Map<string, () => void>;
  /** The account entered on this connection, if any. */
  accountId(): string | undefined;
  send(message: object): void;
}

/** One WebSocket request. */
export interface HostRequest {
  requestId: number;
  /** Fields added to an error reply after `message`, before `context` or `playerFacing`. */
  errorFields?: object;
}

/** One authenticated AI HTTP request, after the account was loaded and its pending writes flushed. */
export interface AiHttpRequest {
  request: IncomingMessage;
  response: ServerResponse;
  url: URL;
  body: Record<string, unknown>;
  reply(status: number, data: unknown): void;
}

export interface GameHost<Player, Entry extends HostEntry<Player>> {
  database: Database;
  server: Server;
  entry(accountId: string): Entry | undefined;
  entries(): IterableIterator<Entry>;
  send(connection: WebSocket | undefined, message: object): void;
  /** Runs the game's save hooks; on failure the account is evicted and its connection closed. */
  persist(accountId: string): Promise<void>;
  nearby(area: Area, exclude: (entry: Entry) => boolean): object[];
  reconcilePresence(accountId: string, mode?: "change" | "snapshot" | "move"): void;
  /** Accounts entered with AI access, over WebSocket or AI HTTP. */
  aiAccountIds: ReadonlySet<string>;
  aiSessions: ReadonlyMap<string, { accountId: string; username: string; playerName: string }>;
  /** The account of the AI HTTP request currently running, if any. */
  headlessAccount(): string | undefined;
}

export interface GameRuntime<Player, Entry extends HostEntry<Player>, State> {
  /** Loads an account from the database and builds its entry. */
  load(accountId: string, username: string, playerName: string): Promise<Entry>;
  /** Runs before every save of an account. */
  beforeSave?(entry: Entry): void;
  save(entry: Entry): Promise<void>;
  roles: {
    rules: RoleRules<State>;
    /** Initial state of a new account from a register or create-role message. */
    initialState(message: Record<string, unknown>): State;
    readPlayerName(value: unknown): string;
    /**
     * The role list shown on role selection, ordered earliest created first; logging in without a playerId enters
     * the first one.
     */
    list(database: Database, loginId: string): Promise<Array<{ playerId: string }>>;
  };
  presence: {
    accountId(entry: Entry): string;
    area(entry: Entry): Area;
    presence(entry: Entry): object;
    routeRow(entry: Entry, atMs: number): unknown;
    watchCrossings(entry: Entry, crossed: () => void): (() => void) | undefined;
    keepOffline(entry: Entry): boolean;
  };
  /** A connection took over the entry, before the replaced session is told. */
  attached?(entry: Entry): void;
  /** Sends the welcome reply after a role was entered on `connection`. */
  welcome(entry: Entry, connection: HostConnection, requestId: number): void;
  /** Handles one request of an entered account, inside the account lock; persists when it needs to. */
  dispatch(entry: Entry, message: Record<string, unknown> & { type: string }, connection: HostConnection, request: HostRequest): Promise<void>;
  /** The entry's own connection closed. */
  disconnected?(entry: Entry): void;
  /** Handles an authenticated AI HTTP request, inside the account lock. */
  aiRequest(entry: Entry, request: AiHttpRequest): Promise<void>;
}

export function attachGameHost<Player, Entry extends HostEntry<Player>, State>(
  server: Server,
  database: Database,
  start: (host: GameHost<Player, Entry>) => GameRuntime<Player, Entry, State>,
) {
  const loaded = new Map<string, Entry>();
  const loading = new Map<string, Promise<Entry>>();
  const aiSessions = new Map<string, { accountId: string; username: string; playerName: string }>();
  const aiAccountIds = new Set<string>();
  const headlessAccount = new AsyncLocalStorage<string>();
  const accountRequests = new Map<string, Promise<unknown>>();
  async function forAccount<T>(accountId: string, operation: () => Promise<T>): Promise<T> {
    const pending = (accountRequests.get(accountId) ?? Promise.resolve()).catch(() => undefined).then(operation);
    accountRequests.set(accountId, pending);
    try { return await pending; }
    finally { if (accountRequests.get(accountId) === pending) accountRequests.delete(accountId); }
  }

  let runtime!: GameRuntime<Player, Entry, State>;
  const hub = createPresenceHub<Entry>({
    lookup: (accountId) => loaded.get(accountId),
    accountId: (entry) => runtime.presence.accountId(entry),
    area: (entry) => runtime.presence.area(entry),
    presence: (entry) => runtime.presence.presence(entry),
    routeRow: (entry, atMs) => runtime.presence.routeRow(entry, atMs),
    watchCrossings: (entry, crossed) => runtime.presence.watchCrossings(entry, crossed),
    keepOffline: (entry) => runtime.presence.keepOffline(entry),
  });

  async function persist(accountId: string): Promise<void> {
    const entry = loaded.get(accountId);
    if (!entry) return;
    runtime.beforeSave?.(entry);
    await runtime.save(entry).catch((error: unknown) => {
      // A failed write leaves memory and database out of step: drop the memory state so the player reloads it.
      console.error(`Persisting account ${accountId} failed:`, error);
      if (loaded.get(accountId) === entry) {
        hub.removePresence(entry);
        loaded.delete(accountId);
      }
      entry.connection?.close(1011, "Saving player state failed.");
    });
  }

  async function loadAccount(accountId: string, username: string, playerName: string): Promise<Entry> {
    const existing = loaded.get(accountId);
    if (existing) return existing;
    const pending = loading.get(accountId) ?? (async () => {
      const entry = await runtime.load(accountId, username, playerName);
      loaded.set(accountId, entry);
      return entry;
    })().finally(() => loading.delete(accountId));
    loading.set(accountId, pending);
    return pending;
  }

  const host: GameHost<Player, Entry> = {
    database,
    server,
    entry: (accountId) => loaded.get(accountId),
    entries: () => loaded.values(),
    send,
    persist,
    nearby: (area, exclude) => hub.nearby(area, exclude),
    reconcilePresence: (accountId, mode) => hub.reconcilePresence(accountId, mode),
    aiAccountIds,
    aiSessions,
    headlessAccount: () => headlessAccount.getStore(),
  };
  runtime = start(host);

  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });

  server.on("upgrade", (request, socket, head) => {
    if (new URL(request.url ?? "/", "http://localhost").pathname !== "/ws") {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, (connection) => sockets.emit("connection", connection, request));
  });
  server.on("close", () => {
    hub.close();
    sockets.close();
  });

  sockets.on("connection", (connection: WebSocket, request: IncomingMessage) => {
    // `ws` already closes a connection that breaks the protocol or sends an oversize message. It also emits "error",
    // which would end the process without a listener, so any unauthenticated client could stop the server.
    connection.on("error", () => {});
    let accountId: string | undefined;
    const subscriptions = new Map<string, () => void>();
    let queue = Promise.resolve();
    // A login whose password was verified but which has not entered a role yet; role selection works in this state.
    let signedInLogin: LoginRecord | undefined;
    const context: HostConnection = {
      socket: connection,
      subscriptions,
      accountId: () => accountId,
      send: (message) => send(connection, message),
    };

    request.socket.on("drain", () => {
      const entry = accountId ? loaded.get(accountId) : undefined;
      if (!entry || entry.connection !== connection) return;
      hub.drained(entry);
    });

    connection.on("close", () => {
      for (const stop of subscriptions.values()) stop();
      const entry = accountId ? loaded.get(accountId) : undefined;
      if (entry && entry.connection === connection) {
        runtime.disconnected?.(entry);
        entry.connection = undefined;
        delete entry.transport;
        hub.forgetMissed(entry);
        hub.reconcilePresence(accountId!);
      }
    });

    // Messages of one connection are handled strictly in arrival order: sign-in reads the database, later requests wait.
    connection.on("message", (payload) => {
      queue = queue.then(() => handle(payload.toString()));
    });

    /** Verifies username and password; register first creates the login (with selectRole) or the login and its first role. */
    async function authenticate(message: Record<string, unknown>): Promise<LoginRecord> {
      const credentials = readCredentials(message);
      if (message.type === "register") {
        const passwordHash = await hashPassword(credentials.password);
        const created = message.selectRole === true
          ? await createLogin(database, credentials.username, passwordHash, readAccountType(message.accountType))
          : await createAccount(database, runtime.roles.rules, credentials.username, passwordHash,
            runtime.roles.initialState(message), readAccountType(message.accountType),
            message.playerName === undefined ? undefined : runtime.roles.readPlayerName(message.playerName));
        if (!created) throw new PlayerError("该用户名已被注册。");
      }
      const login = await findLogin(database, credentials.username);
      if (!login || !(await verifyPassword(credentials.password, login.passwordHash))) throw new PlayerError("用户名或密码错误。");
      return login;
    }

    async function rolesMessage(requestId: number, login: LoginRecord) {
      return { requestId, type: "roles", username: login.username, maxRoles: runtime.roles.rules.maxRoles, roles: await runtime.roles.list(database, login.loginId) };
    }

    /**
     * Login or register. With selectRole only the role list is returned and createRole / enterRole follow;
     * otherwise the role named by playerId is entered, or the earliest role when none is named.
     */
    async function signIn(requestId: number, message: Record<string, unknown>): Promise<void> {
      if (accountId) throw new Error("该账号已在线。");
      const login = await authenticate(message);
      signedInLogin = login;
      if (message.selectRole === true) {
        send(connection, await rolesMessage(requestId, login));
        return;
      }
      const playerId = message.playerId === undefined ? (await runtime.roles.list(database, login.loginId))[0]?.playerId : String(message.playerId);
      if (playerId === undefined) throw new PlayerError("该账号还没有角色，请先创建角色。");
      await enterRole(requestId, login, playerId);
    }

    async function enterRole(requestId: number, login: LoginRecord, playerId: string): Promise<void> {
      if (accountId) throw new Error("该账号已在线。");
      const account = await findRole(database, login.loginId, playerId);
      if (!account) throw new Error("该角色不属于当前账号。");
      accountId = playerId;
      const username = login.username;
      if (account.accountType === "ai" && account.aiAccessEnabled) aiAccountIds.add(accountId);
      else aiAccountIds.delete(accountId);

      const entry = await loadAccount(accountId, username, account.playerName);
      const previous = entry.connection;
      entry.connection = connection;
      entry.transport = request.socket;
      hub.forgetMissed(entry);
      runtime.attached?.(entry);
      if (previous && previous !== connection) {
        send(previous, { type: "sessionEnded", reason: "replaced" });
        previous.close(4001, "Account connected elsewhere.");
      }
      runtime.welcome(entry, context, requestId);
      hub.reconcilePresence(accountId, "snapshot");
    }

    async function handle(raw: string): Promise<void> {
      let requestId: number | undefined;
      const current: HostRequest = { requestId: 0 };
      try {
        const message = JSON.parse(raw) as Record<string, unknown> & { type: string };
        if (!message || typeof message !== "object" || !Number.isInteger(message.requestId) || typeof message.type !== "string") {
          throw new Error("消息需要整数 requestId 和字符串 type。");
        }
        requestId = message.requestId as number;
        current.requestId = requestId;
        if (message.type === "login" || message.type === "register") {
          await signIn(requestId, message);
          return;
        }
        if (message.type === "createRole" || message.type === "enterRole") {
          if (!signedInLogin || accountId) throw new PlayerError("请先登录账号。");
          if (message.type === "enterRole") {
            await enterRole(requestId, signedInLogin, String(message.playerId ?? ""));
            return;
          }
          await createRole(database, runtime.roles.rules, signedInLogin.loginId, runtime.roles.initialState(message), runtime.roles.readPlayerName(message.playerName));
          send(connection, await rolesMessage(requestId, signedInLogin));
          return;
        }
        const entry = accountId ? loaded.get(accountId) : undefined;
        if (!entry || entry.connection !== connection) throw new Error("请先登录。");
        const owner = accountId!;
        await forAccount(owner, async () => {
          if (loaded.get(owner) !== entry || entry.connection !== connection) throw new PlayerError("请重新登录。");
          await entry.writer.flushed();
          await runtime.dispatch(entry, message, context, current);
        });
      } catch (error) {
        // playerFacing: a refusal the player can act on; clients show only these in their release UI.
        if (error instanceof ChatRateLimitError) {
          send(connection, { requestId, type: "error", code: error.code, retryAfterSeconds: error.retryAfterSeconds, message: error.message, playerFacing: true });
        } else if (error instanceof ActionDeniedError) {
          send(connection, {
            requestId, type: "error", code: error.code, message: error.message,
            ...(current.errorFields ?? {}),
            ...(error.context ? { context: error.context } : {}),
          });
        } else {
          send(connection, {
            requestId, type: "error", message: error instanceof Error ? error.message : "Invalid message.",
            ...(current.errorFields ?? {}),
            ...(error instanceof PlayerError ? { playerFacing: true } : {}),
          });
        }
      }
    }
  });

  async function handleAiRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const reply = (status: number, data: unknown) => {
      response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      response.end(JSON.stringify(data));
    };
    try {
      const url = new URL(request.url!, "http://localhost");
      if (url.pathname === "/api/ai/mcp" && !isMcpOriginAllowed(request.headers.origin)) {
        reply(403, { error: "请求来源不被允许。" }); return;
      }
      let body: Record<string, unknown> = {};
      if (request.method === "POST") {
        let raw = "";
        for await (const chunk of request) {
          raw += chunk.toString();
          if (Buffer.byteLength(raw) > MAX_MESSAGE_BYTES) throw new Error("请求过大。");
        }
        body = JSON.parse(raw || "{}");
        if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("请求内容必须为对象。");
      }
      if (request.method === "POST" && ["/api/ai/register", "/api/ai/login"].includes(url.pathname)) {
        const credentials = readCredentials(body);
        if (url.pathname.endsWith("register")) {
          const accountType = readAccountType(body.accountType);
          const created = await createAccount(database, runtime.roles.rules, credentials.username,
            await hashPassword(credentials.password), runtime.roles.initialState(body), accountType,
            body.playerName === undefined ? undefined : runtime.roles.readPlayerName(body.playerName));
          if (!created) throw new PlayerError("该用户名已被注册。");
        }
        const login = await findLogin(database, credentials.username);
        if (!login || !await verifyPassword(credentials.password, login.passwordHash)) {
          reply(401, { error: "用户名或密码错误。" }); return;
        }
        // playerId picks the role to enter; without it the earliest role is entered.
        const playerId = body.playerId === undefined ? (await runtime.roles.list(database, login.loginId))[0]?.playerId : String(body.playerId);
        const account = playerId === undefined ? undefined : await findRole(database, login.loginId, playerId);
        if (!account || playerId === undefined) { reply(400, { error: playerId === undefined ? "该账号还没有角色，请先创建角色。" : "该角色不属于当前账号。" }); return; }
        if (account.accountType !== "ai" || !account.aiAccessEnabled) {
          reply(403, { error: "该账号未获准使用 AI 玩法接口。" }); return;
        }
        const token = randomBytes(32).toString("hex");
        aiSessions.set(token, { accountId: playerId, username: login.username, playerName: account.playerName });
        aiAccountIds.add(playerId);
        reply(200, { token, accountId: playerId, playerId, accountType: account.accountType }); return;
      }
      if (request.method === "POST" && ["/api/ai/roles", "/api/ai/roles/create"].includes(url.pathname)) {
        // Role selection: list the login's roles with username and password, or create one within the limit.
        const credentials = readCredentials(body);
        const login = await findLogin(database, credentials.username);
        if (!login || !await verifyPassword(credentials.password, login.passwordHash)) {
          reply(401, { error: "用户名或密码错误。" }); return;
        }
        let created: string | undefined;
        if (url.pathname.endsWith("create")) {
          created = await createRole(database, runtime.roles.rules, login.loginId, runtime.roles.initialState(body),
            body.playerName === undefined ? undefined : runtime.roles.readPlayerName(body.playerName));
        }
        reply(200, { ...(created ? { createdPlayerId: created } : {}), maxRoles: runtime.roles.rules.maxRoles, roles: await runtime.roles.list(database, login.loginId) }); return;
      }
      const session = aiSessions.get((request.headers.authorization ?? "").replace(/^Bearer /, ""));
      if (!session) { reply(401, { error: "请先登录。" }); return; }
      await forAccount(session.accountId, () => headlessAccount.run(session.accountId, async () => {
        // Eligibility is read from the database on every request; nothing in the request can grant it.
        const eligibility = (await database.query(
          "SELECT account_type, ai_access_enabled FROM accounts WHERE account_id = $1", [session.accountId],
        )).rows[0];
        if (eligibility?.account_type !== "ai" || eligibility.ai_access_enabled !== true) {
          reply(403, { error: "该账号的 AI 玩法权限已停用。" }); return;
        }
        const entry = await loadAccount(session.accountId, session.username, session.playerName);
        if (loaded.get(session.accountId) !== entry) throw new PlayerError("请重新登录。");
        await entry.writer.flushed();
        await runtime.aiRequest(entry, { request, response, url, body, reply });
      }));
    } catch (error) {
      if (error instanceof ActionDeniedError) {
        reply(error.status, {
          error: error.message,
          code: error.code,
          ...(error.context ? { context: error.context } : {}),
        });
      } else {
        reply(400, { error: error instanceof Error ? error.message : "请求无效。" });
      }
    }
  }

  /**
   * Closes every open WebSocket connection with 1001 (going away), then waits for running account requests and
   * pending account writes. Each connection goes through the normal close cleanup. For graceful shutdown, before
   * `server.close()`, which otherwise waits for those connections.
   */
  async function closeConnections(): Promise<void> {
    await Promise.all([...sockets.clients].map((connection) => new Promise<void>((done) => {
      if (connection.readyState === WebSocket.CLOSED) { done(); return; }
      connection.once("close", () => done());
      connection.close(1001, "Server shutting down.");
    })));
    await Promise.all([...accountRequests.values()].map((pending) => pending.catch(() => undefined)));
    await Promise.all([...loaded.values()].map((entry) => entry.writer.flushed()));
  }

  return { host, handleAiRequest, closeConnections };
}
