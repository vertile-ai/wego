import type { BattleMode } from "../../battle/side";
import { PlayerError } from "../../player-error";
import { serverNow, serverRandomInt } from "../../runtime";
import { ActionDeniedError } from "../../server/action-error";
import { areaOf } from "wego-engine/server/area-of-interest";
import { createChatStore, type ChatPolicy } from "../../server/chat-store";
import type { GameHost, GameRuntime, HostConnection, HostEntry } from "../../server/game-host";
import { resolveMcpRequest, type AiTool } from "../../server/mcp";
import { createReplayFeed } from "../../server/replay-feed";
import { decodeReplay, getReplay, listReplays } from "../../server/replay-repository";
import { createSectionWriter, type Section } from "../../server/section-writer";
import { hasLineOfSight, isValidRoute, type Cell } from "wego-engine/world/grid";
import { createDuelBattles, REPLAY_LABEL, verifyDuelReplay, type DuelBattles, type DuelReplay } from "./battle";
import { SPAWN, YARD, YARD_SECTORS } from "./map";

/** The per-player state the sample persists: where the player stands and its battle record. */
export interface PlayerState { x: number; y: number; wins: number; losses: number }
export interface DuelPlayer { accountId: string; name: string; state: PlayerState }
export interface DuelEntry extends HostEntry<DuelPlayer> {
  writer: ReturnType<typeof createSectionWriter<PlayerState, never>>;
}

/** The sample's own table; the engine's account, battle history and replay tables are added in server.ts. */
export const PLAYER_SCHEMA = `
CREATE TABLE IF NOT EXISTS duel_players (
  account_id bigint PRIMARY KEY REFERENCES accounts (account_id) ON DELETE CASCADE,
  x integer NOT NULL,
  y integer NOT NULL,
  wins integer NOT NULL DEFAULT 0,
  losses integer NOT NULL DEFAULT 0
);
`;

const PLAYER_SECTION: Section<PlayerState> = {
  name: "player",
  fingerprint: (state) => `${state.x},${state.y},${state.wins},${state.losses}`,
  async write(client, accountId, state) {
    await client.query("UPDATE duel_players SET x = $2, y = $3, wins = $4, losses = $5 WHERE account_id = $1",
      [accountId, state.x, state.y, state.wins, state.losses]);
  },
};

type Channel = "world" | "local" | "system";
const CHAT_POLICY: ChatPolicy<Channel> = {
  playerChannels: ["world", "local"],
  // "local" is the map channel; this sample delivers it only to players in view of the sender.
  mapChannel: { id: "local", missingMapMessage: "Local chat needs a map." },
  closedChannels: {},
  maxContentLength: 200,
  sendCooldownMs: 0,
  rateLimits: { world: { windowMs: 30_000, maxMessages: 3, scope: "World chat: ", accountRequiredMessage: "World chat needs an account." } },
};

const AI_TOOLS: AiTool<"query" | "action">[] = [
  { name: "state", scope: "query", description: "Your position, record and current battle.", inputSchema: { type: "object", properties: {} } },
  { name: "walk", scope: "action", description: "Walk along turning points, e.g. [[3,6],[20,6]].",
    inputSchema: { type: "object", properties: { route: { type: "array", items: { type: "array", items: { type: "integer" } } } }, required: ["route"] } },
  { name: "startBattle", scope: "action", description: "Start a battle; mode is pve (default) or pvp.",
    inputSchema: { type: "object", properties: { mode: { enum: ["pve", "pvp"] } } } },
  { name: "orders", scope: "action", description: "Submit this round's orders: [{actorId, action: attack|defend, targetId?}].",
    inputSchema: { type: "object", properties: { battleId: { type: "string" }, round: { type: "integer" }, orders: { type: "array" } }, required: ["battleId", "orders"] } },
  { name: "battle", scope: "query", description: "The current view of a battle.",
    inputSchema: { type: "object", properties: { battleId: { type: "string" } }, required: ["battleId"] } },
  { name: "broadcasts", scope: "query", description: "List public matches.", inputSchema: { type: "object", properties: {} } },
  { name: "broadcast", scope: "query", description: "Read the latest settled rounds of a public match.",
    inputSchema: { type: "object", properties: { replayId: { type: "string" }, afterRound: { type: "integer" } }, required: ["replayId"] } },
];
const MCP_SERVER = { name: "duel-example", version: "0.1.0", instructions: "Walk the training yard and fight battles." };

function readRoute(value: unknown): Cell[] {
  if (!Array.isArray(value) || !value.every((cell) => Array.isArray(cell) && cell.length === 2 && cell.every(Number.isInteger))) {
    throw new PlayerError("A route is a list of [x, y] cells.");
  }
  return value as Cell[];
}

const publicPlayer = (entry: DuelEntry) => ({ accountId: entry.player.accountId, name: entry.player.name, ...entry.player.state });

/** The sample game on the engine host: persistence, roles, presence, chat, battles and the AI entry points. */
export function createDuelGame(host: GameHost<DuelPlayer, DuelEntry>): { runtime: GameRuntime<DuelPlayer, DuelEntry, PlayerState>; battles: DuelBattles } {
  const database = host.database;
  const feed = process.env.DUEL_BROADCAST_DIR ? createReplayFeed(process.env.DUEL_BROADCAST_DIR) : undefined;
  const battles = createDuelBattles({
    database, feed,
    isAi: (accountId) => host.aiAccountIds.has(accountId),
    playerName: (accountId) => host.entry(accountId)?.player.name ?? accountId,
    finished(session) {
      for (const [side, accountId] of Object.entries(session.accountIds)) {
        const entry = accountId ? host.entry(accountId) : undefined;
        if (!entry || session.outcome?.winner === "draw") continue;
        if (session.outcome?.winner === side) entry.player.state.wins++;
        else entry.player.state.losses++;
        void host.persist(entry.player.accountId);
      }
    },
  });
  const { kernel } = battles;

  const chat = createChatStore<Channel>(CHAT_POLICY, { system: { channel: "system", author: "Yard" } }, (message) => {
    const sender = message.accountId ? host.entry(message.accountId) : undefined;
    for (const other of host.entries()) {
      if (message.channel === "local" && !(other.area && sender?.area?.keys.includes(other.area.key))) continue;
      host.send(other.connection, { type: "chat", message });
    }
  });

  /** Subscribes a connection to battle pushes; each connection keeps one subscription per battle. */
  function follow(connection: HostConnection | undefined, battleId: string, accountId: string): void {
    if (!connection || connection.subscriptions.has(battleId)) return;
    connection.subscriptions.set(battleId, kernel.subscribe(battleId,
      (battle) => connection.send({ type: "battleUpdate", battle }), battles.tokenFor(battleId, accountId)));
  }

  /** One request of an entered account. The WebSocket path and both AI entry points all call this. */
  async function perform(entry: DuelEntry, action: string, args: Record<string, unknown>, connection?: HostConnection): Promise<object> {
    const accountId = entry.player.accountId;
    const battleId = String(args.battleId ?? "");
    const round = args.round === undefined ? undefined : Number(args.round);
    const found = <T>(value: T | undefined): T => {
      if (value === undefined) throw new PlayerError("Battle not found.");
      return value;
    };
    switch (action) {
      case "state":
        return { player: publicPlayer(entry), battleId: kernel.activeBattleId(accountId) ?? null };
      case "walk": {
        const route = readRoute(args.route);
        const { state } = entry.player;
        if (!isValidRoute(YARD, [state.x, state.y], route, hasLineOfSight)) throw new ActionDeniedError("ROUTE_BLOCKED", "That route is blocked.");
        // The sample walks instantly: the player stands at the route's end as soon as the walk is accepted.
        [state.x, state.y] = route.at(-1)!;
        await host.persist(accountId);
        host.reconcilePresence(accountId, "move");
        return { player: publicPlayer(entry) };
      }
      case "chat": {
        const message = chat.sendPlayerMessage(args.channel, args.content, { author: entry.player.name, accountId, mapId: YARD.id });
        return { messageId: message.id };
      }
      case "startBattle": {
        const battle = battles.start(accountId, (args.mode === "pvp" ? "pvp" : "pve") satisfies BattleMode);
        follow(connection, battle.battleId, accountId);
        return { battle };
      }
      case "joinBattle": {
        const battle = battles.join(battleId, accountId);
        follow(connection, battleId, accountId);
        return { battle };
      }
      case "orders":
        return { battle: found(kernel.finishPlanning(battleId, args.orders, undefined, round, battles.tokenFor(battleId, accountId))) };
      case "presented":
        return { battle: found(kernel.completePresentation(battleId, round, battles.tokenFor(battleId, accountId))) };
      case "battle":
        return { battle: found(kernel.get(battleId, battles.tokenFor(battleId, accountId))) };
      case "spectate": {
        const battle = kernel.spectate(accountId, String(args.playerId));
        if (connection) {
          connection.subscriptions.get("spectate")?.();
          connection.subscriptions.set("spectate", kernel.subscribeSpectator(accountId, (view) => connection.send({ type: "spectateUpdate", battle: view })));
        }
        return { battle };
      }
      case "broadcasts":
        return feed ? feed.list() : { replays: [] };
      case "broadcast":
        if (!feed) throw new PlayerError("Broadcasts are disabled.");
        return feed.get(args.replayId, args.afterRound);
      case "replays":
        return { replays: await listReplays(database, accountId, REPLAY_LABEL, {}, serverNow()) };
      case "replay": {
        const stored = await getReplay(database, accountId, String(args.replayId), REPLAY_LABEL, serverNow());
        if (!stored) throw new PlayerError("Replay not found.");
        const replay = decodeReplay<DuelReplay>(stored.body);
        return { summary: stored.summary, replay, ...(args.verify ? { verification: verifyDuelReplay(replay) } : {}) };
      }
      default:
        throw new Error(`Unknown request type: ${action}.`);
    }
  }

  const runtime: GameRuntime<DuelPlayer, DuelEntry, PlayerState> = {
    async load(accountId, _username, playerName) {
      const row = (await database.query("SELECT x, y, wins, losses FROM duel_players WHERE account_id = $1", [accountId])).rows[0];
      if (!row) throw new Error(`Account ${accountId} has no player row.`);
      const state: PlayerState = { x: row.x, y: row.y, wins: row.wins, losses: row.losses };
      return { player: { accountId, name: playerName, state }, writer: createSectionWriter<PlayerState, never>(database, accountId, state, [PLAYER_SECTION]) };
    },
    save: (entry) => entry.writer.save(entry.player.state),
    roles: {
      rules: {
        maxRoles: 3,
        randomName: () => `Wanderer ${serverRandomInt(100, 1000)}`,
        async initialize(client, accountId, state) {
          await client.query("INSERT INTO duel_players (account_id, x, y, wins, losses) VALUES ($1, $2, $3, $4, $5)",
            [accountId, state.x, state.y, state.wins, state.losses]);
        },
      },
      initialState: () => ({ x: SPAWN[0], y: SPAWN[1], wins: 0, losses: 0 }),
      readPlayerName(value) {
        if (typeof value !== "string" || !/^[A-Za-z0-9 ]{3,16}$/.test(value)) throw new PlayerError("A player name is 3 to 16 letters, digits or spaces.");
        return value;
      },
      list: async (db, loginId) => (await db.query(
        `SELECT a.account_id::text AS "playerId", a.player_name AS "playerName", p.wins, p.losses
         FROM accounts a JOIN duel_players p USING (account_id) WHERE a.login_id = $1 ORDER BY a.account_id`, [loginId])).rows,
    },
    presence: {
      accountId: (entry) => entry.player.accountId,
      area: (entry) => areaOf(YARD.id, YARD_SECTORS, [entry.player.state.x, entry.player.state.y]),
      presence: (entry) => ({ accountId: entry.player.accountId, name: entry.player.name, x: entry.player.state.x, y: entry.player.state.y }),
      routeRow: (entry) => [entry.player.accountId, entry.player.state.x, entry.player.state.y],
      // Walks are instant, so a walk never crosses a sector boundary while in progress.
      watchCrossings: () => undefined,
      keepOffline: () => false,
    },
    welcome(entry, connection, requestId) {
      const area = areaOf(YARD.id, YARD_SECTORS, [entry.player.state.x, entry.player.state.y]);
      connection.send({
        requestId, type: "welcome", player: publicPlayer(entry),
        map: { id: YARD.id, name: YARD.name, columns: YARD.columns, rows: YARD.rows, walkable: YARD.walkable },
        nearby: host.nearby(area, (other) => other === entry),
      });
    },
    async dispatch(entry, message, connection, request) {
      const { type, requestId: _requestId, ...args } = message;
      connection.send({ requestId: request.requestId, type, ...(await perform(entry, type, args, connection)) });
    },
    disconnected: (entry) => kernel.leaveSpectate(entry.player.accountId),
    async aiRequest(entry, { request, response, url, body, reply }) {
      if (request.method === "GET" && url.pathname === "/api/ai/tools") return reply(200, { tools: AI_TOOLS });
      const runTool = (action: string, args: Record<string, unknown>) => {
        if (!AI_TOOLS.some((tool) => tool.name === action)) throw new ActionDeniedError("NOT_AN_AI_TOOL", `${action} is not an AI tool.`, undefined, 403);
        return perform(entry, action, args);
      };
      if (request.method === "POST" && url.pathname === "/api/ai/actions") {
        const args = body.args && typeof body.args === "object" ? body.args as Record<string, unknown> : {};
        return reply(200, await runTool(String(body.action), args));
      }
      if (request.method === "POST" && url.pathname === "/api/ai/mcp") {
        const mcp = await resolveMcpRequest(body, MCP_SERVER, AI_TOOLS, runTool);
        if (mcp.body) return reply(mcp.status, mcp.body);
        response.writeHead(mcp.status);
        response.end();
        return;
      }
      reply(404, { error: "Unknown AI endpoint." });
    },
  };
  return { runtime, battles };
}
