import { realpathSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BATTLE_HISTORY_SCHEMA } from "../../server/battle-history-repository";
import { openDatabase } from "../../server/database";
import { attachGameHost, type GameRuntime } from "../../server/game-host";
import { closeDatabaseWith, listen, selectRuntime, serveHttp, type AgentOptions } from "../../server/http";
import { REPLAY_ACCESS_SCHEMA, REPLAY_TABLE_SCHEMA } from "../../server/replay-repository";
import { REPLAY_LABEL, type DuelBattles } from "./battle";
import { createDuelGame, PLAYER_SCHEMA, type DuelEntry, type DuelPlayer, type PlayerState } from "./game";

export const DEFAULT_DATABASE_URL = "postgres://engine:engine@127.0.0.1:55494/engine";

/** Engine tables first, then the sample's replay label column and its own player table. */
const SCHEMA = BATTLE_HISTORY_SCHEMA + REPLAY_TABLE_SCHEMA
  + `ALTER TABLE replays ADD COLUMN IF NOT EXISTS ${REPLAY_LABEL.column} text;\n`
  + REPLAY_ACCESS_SCHEMA + PLAYER_SCHEMA;

export interface DuelServerOptions {
  databaseUrl: string;
  /** 0 (the default) lets the OS pick a free port. */
  port?: number;
  /** Agent mode: seeded randomness and a clock that only moves through POST /api/agent/clock/advance. */
  agent?: AgentOptions;
  /** Tests only: the optional sign-in hook of the game runtime. */
  authenticate?: GameRuntime<DuelPlayer, DuelEntry, PlayerState>["authenticate"];
}

/** Boots the sample: WebSocket on /ws, AI HTTP under /api/ai/, health on /api/health. */
export async function startDuelServer(options: DuelServerOptions) {
  // The runtime must be chosen before anything reads time or randomness.
  const agent = selectRuntime(options.agent);
  const database = await openDatabase(options.databaseUrl, { max: 5, schema: SCHEMA });
  const server = createServer();
  let battles!: DuelBattles;
  const { handleAiRequest, closeConnections } = attachGameHost<DuelPlayer, DuelEntry, PlayerState>(server, database, (host) => {
    const game = createDuelGame(host);
    battles = game.battles;
    return options.authenticate ? { ...game.runtime, authenticate: options.authenticate } : game.runtime;
  });
  serveHttp(server, { service: "duel-example", agent, handleAiRequest });
  let connectionsClosed = Promise.resolve();
  const databaseClosed = closeDatabaseWith(server, database, async () => {
    await connectionsClosed;
    await battles.kernel.flushReplays();
    await battles.kernel.flushHistory().catch((error) => console.error("Battle history was not saved:", error));
  });
  await listen(server, options.port ?? 0);
  return {
    server,
    port: (server.address() as AddressInfo).port,
    /** Stops accepting connections, closes open ones with 1001, flushes pending writes and ends the pool. */
    async close(): Promise<void> {
      const serverClosed = new Promise<void>((done, fail) => server.close((error) => (error ? fail(error) : done())));
      connectionsClosed = closeConnections();
      await connectionsClosed;
      await serverClosed;
      await databaseClosed;
    },
  };
}

if (process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  const running = await startDuelServer({
    databaseUrl: process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL,
    port: Number(process.env.PORT ?? 4310),
  });
  console.log(`Duel example listening on http://127.0.0.1:${running.port} (WebSocket /ws)`);
  const stop = () => void running.close();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
