import { gzipSync, gunzipSync } from "node:zlib";
import type { Database } from "./database";
import { transaction } from "./database";
import { PlayerError } from "../player-error";
import type { SideId } from "../battle/side";
import { REPLAY_FAVORITE_LIMIT, REPLAY_RETENTION_MS, replaySearchText, type FinishedReplay, type ReplayFile, type ReplaySide } from "./replay-recorder";

/**
 * Server-side replays: the whole replay file is gzipped into replays.body; who may view, favorite or hide it lives in
 * replay_access, one row per participating account.
 */

/**
 * A game-defined text label of the replay's battle (for example a difficulty tier): read from `replay.battle[key]`,
 * stored in `replays.<column>` and reported in summaries under `key`, after `activityId`.
 */
export interface ReplayLabelColumn {
  key: string;
  column: string;
}

/**
 * Table `replays`: one gzipped replay file per battle. The game adds its `ReplayLabelColumn` column itself, e.g.
 * `ALTER TABLE replays ADD COLUMN IF NOT EXISTS <column> text;` after this fragment. Append both replay fragments to
 * the schema passed to `openDatabase`.
 */
export const REPLAY_TABLE_SCHEMA = `
CREATE TABLE IF NOT EXISTS replays (
  replay_id text PRIMARY KEY,
  battle_id text NOT NULL UNIQUE,
  format_version integer NOT NULL,
  build_commit text,
  mode text NOT NULL CHECK (mode IN ('pve', 'pvp')),
  category text NOT NULL,
  activity_id text,
  reason text NOT NULL,
  winner_side text,
  outcome_reason text,
  rounds integer NOT NULL,
  started_at_ms bigint NOT NULL,
  finished_at_ms bigint NOT NULL,
  expires_at_ms bigint NOT NULL,
  public boolean NOT NULL DEFAULT false,
  byte_size integer NOT NULL,
  body bytea NOT NULL,
  sides jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS replays_expiration ON replays (expires_at_ms);
CREATE INDEX IF NOT EXISTS replays_public ON replays (finished_at_ms DESC) WHERE public;
`;

/** Table `replay_access`: one row per participating account, with its favorite and hidden flags. */
export const REPLAY_ACCESS_SCHEMA = `
CREATE TABLE IF NOT EXISTS replay_access (
  replay_id text NOT NULL REFERENCES replays (replay_id) ON DELETE CASCADE,
  account_id text NOT NULL,
  side text NOT NULL CHECK (side IN ('ours', 'enemy')),
  won boolean NOT NULL,
  favorite_at_ms bigint,
  hidden_at_ms bigint,
  PRIMARY KEY (replay_id, account_id)
);
CREATE INDEX IF NOT EXISTS replay_access_account ON replay_access (account_id, replay_id);
CREATE INDEX IF NOT EXISTS replay_access_favorites ON replay_access (account_id) WHERE favorite_at_ms IS NOT NULL;
`;

export interface ReplaySummary {
  replayId: string;
  battleId: string;
  formatVersion: number;
  mode: "pve" | "pvp";
  category: string;
  activityId: string | null;
  winnerSide: string | null;
  outcomeReason: string | null;
  rounds: number;
  startedAtMs: number;
  finishedAtMs: number;
  /** null once favorited (kept forever). */
  expiresAtMs: number | null;
  public: boolean;
  byteSize: number;
  participants: Array<{ accountId: string; side: string; won: boolean; playerName: string | null }>;
  /** Names, controllers and lineups of both sides. */
  sides: Partial<Record<SideId, ReplaySide>>;
  /** The viewer's own flags; null when the viewer did not take part. */
  mine: { side: string; won: boolean; favorite: boolean; hidden: boolean } | null;
}

export function encodeReplay(replay: ReplayFile): Buffer {
  return gzipSync(Buffer.from(JSON.stringify(replay), "utf8"));
}

export function decodeReplay<File extends ReplayFile = ReplayFile>(body: Buffer): File {
  return JSON.parse(gunzipSync(body).toString("utf8")) as File;
}

export async function saveReplay(database: Database, finished: FinishedReplay<ReplayFile>, label: ReplayLabelColumn): Promise<void> {
  const { replay } = finished;
  const body = encodeReplay(replay);
  await transaction(database, async (client) => {
    const inserted = await client.query(
      `INSERT INTO replays
        (replay_id, battle_id, format_version, build_commit, mode, category, activity_id, ${label.column}, reason,
         winner_side, outcome_reason, rounds, started_at_ms, finished_at_ms, expires_at_ms, byte_size, body, sides, search_text)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
       ON CONFLICT (battle_id) DO NOTHING`,
      [
        replay.replayId, replay.battle.battleId, replay.formatVersion, replay.build.server, replay.battle.mode, replay.battle.category,
        replay.battle.activityId ?? null, (replay.battle as Record<string, unknown>)[label.key] ?? null, finished.decision.reason,
        replay.result?.winner ?? null, replay.result?.reason ?? null, replay.rounds.length,
        replay.battle.startedAtMs, replay.battle.finishedAtMs, replay.battle.finishedAtMs + REPLAY_RETENTION_MS, body.length, body,
        JSON.stringify(replay.battle.sides ?? {}), replaySearchText(replay),
      ],
    );
    if (!inserted.rowCount) return;
    for (const [side, accountId] of Object.entries(replay.battle.accountIds)) {
      if (!accountId) continue;
      await client.query(
        `INSERT INTO replay_access (replay_id, account_id, side, won) VALUES ($1, $2, $3, $4)
         ON CONFLICT (replay_id, account_id) DO NOTHING`,
        [replay.replayId, accountId, side, replay.result?.winner === side],
      );
    }
  });
}

const summaryColumns = (label: ReplayLabelColumn) => `
  r.replay_id, r.battle_id, r.format_version, r.mode, r.category, r.activity_id, r.${label.column} AS label_value, r.winner_side, r.outcome_reason,
  r.rounds, r.started_at_ms, r.finished_at_ms, r.public, r.byte_size, r.sides,
  CASE WHEN EXISTS (SELECT 1 FROM replay_access f WHERE f.replay_id = r.replay_id AND f.favorite_at_ms IS NOT NULL)
    THEN NULL ELSE r.expires_at_ms END AS expires_at_ms,
  (SELECT coalesce(jsonb_agg(jsonb_build_object('accountId', p.account_id, 'side', p.side, 'won', p.won, 'playerName', a.player_name)
     ORDER BY p.side), '[]'::jsonb)
   FROM replay_access p LEFT JOIN accounts a ON a.account_id::text = p.account_id
   WHERE p.replay_id = r.replay_id) AS participants`;

interface SummaryRow {
  replay_id: string; battle_id: string; format_version: number; mode: "pve" | "pvp"; category: string; activity_id: string | null;
  label_value: string | null; winner_side: string | null; outcome_reason: string | null; rounds: number; started_at_ms: number;
  finished_at_ms: number; public: boolean; byte_size: number; expires_at_ms: number | null;
  participants: ReplaySummary["participants"];
  sides: ReplaySummary["sides"];
  my_side: string | null; my_won: boolean | null; my_favorite_at_ms: number | null; my_hidden_at_ms: number | null;
}

function summaryOf(row: SummaryRow, label: ReplayLabelColumn): ReplaySummary {
  return {
    replayId: row.replay_id, battleId: row.battle_id, formatVersion: row.format_version, mode: row.mode, category: row.category,
    activityId: row.activity_id, [label.key]: row.label_value, winnerSide: row.winner_side, outcomeReason: row.outcome_reason,
    rounds: row.rounds, startedAtMs: row.started_at_ms, finishedAtMs: row.finished_at_ms, expiresAtMs: row.expires_at_ms,
    public: row.public, byteSize: row.byte_size, participants: row.participants, sides: row.sides ?? {},
    mine: row.my_side === null ? null : { side: row.my_side, won: row.my_won === true, favorite: row.my_favorite_at_ms !== null, hidden: row.my_hidden_at_ms !== null },
  };
}

export interface ReplayListQuery {
  /** mine: battles the viewer took part in (hidden ones only with includeHidden); favorites: the viewer's favorites; public: public replays. */
  scope?: "mine" | "favorites" | "public";
  category?: string;
  mode?: "pve" | "pvp";
  /** Only wins or only losses of the viewer (for public replays, judged by the ours side). */
  result?: "win" | "loss";
  /** Search by side names and lineups. */
  search?: string;
  includeHidden?: boolean;
  /** Only replays finished before this time, for paging. */
  beforeMs?: number;
  limit?: number;
}

export async function listReplays(database: Database, accountId: string, label: ReplayLabelColumn, query: ReplayListQuery = {}, nowMs = Date.now()): Promise<ReplaySummary[]> {
  const scope = query.scope ?? "mine";
  const limit = Math.max(1, Math.min(100, Math.trunc(query.limit ?? 30)));
  const where = [`(r.expires_at_ms > $2 OR EXISTS (SELECT 1 FROM replay_access f WHERE f.replay_id = r.replay_id AND f.favorite_at_ms IS NOT NULL))`];
  const params: unknown[] = [accountId, nowMs];
  if (scope === "public") where.push("r.public");
  else where.push("me.account_id IS NOT NULL");
  if (scope === "favorites") where.push("me.favorite_at_ms IS NOT NULL");
  if (scope === "mine" && !query.includeHidden) where.push("me.hidden_at_ms IS NULL");
  if (query.category) { params.push(query.category); where.push(`r.category = $${params.length}`); }
  if (query.mode) { params.push(query.mode); where.push(`r.mode = $${params.length}`); }
  if (query.result) {
    const won = "coalesce(me.won, r.winner_side = 'ours')";
    where.push(query.result === "win" ? won : `NOT ${won}`);
  }
  if (query.search?.trim()) {
    params.push(`%${query.search.trim().toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    where.push(`r.search_text LIKE $${params.length}`);
  }
  if (query.beforeMs !== undefined) { params.push(query.beforeMs); where.push(`r.finished_at_ms < $${params.length}`); }
  params.push(limit);
  const { rows } = await database.query<SummaryRow>(
    `SELECT ${summaryColumns(label)}, me.side AS my_side, me.won AS my_won, me.favorite_at_ms AS my_favorite_at_ms, me.hidden_at_ms AS my_hidden_at_ms
     FROM replays r LEFT JOIN replay_access me ON me.replay_id = r.replay_id AND me.account_id = $1
     WHERE ${where.join(" AND ")}
     ORDER BY r.finished_at_ms DESC, r.replay_id
     LIMIT $${params.length}`,
    params,
  );
  return rows.map((row) => summaryOf(row, label));
}

/** Readable by participants, or by anyone when public; expired replays that nobody favorited do not exist. */
export async function getReplay(database: Database, accountId: string, replayId: string, label: ReplayLabelColumn, nowMs = Date.now()): Promise<{ summary: ReplaySummary; body: Buffer } | undefined> {
  const { rows } = await database.query<SummaryRow & { body: Buffer }>(
    `SELECT ${summaryColumns(label)}, r.body, me.side AS my_side, me.won AS my_won, me.favorite_at_ms AS my_favorite_at_ms, me.hidden_at_ms AS my_hidden_at_ms
     FROM replays r LEFT JOIN replay_access me ON me.replay_id = r.replay_id AND me.account_id = $1
     WHERE (r.replay_id = $2 OR r.battle_id = $2)
       AND (me.account_id IS NOT NULL OR r.public)
       AND (r.expires_at_ms > $3 OR EXISTS (SELECT 1 FROM replay_access f WHERE f.replay_id = r.replay_id AND f.favorite_at_ms IS NOT NULL))`,
    [accountId, replayId, nowMs],
  );
  const row = rows[0];
  return row ? { summary: summaryOf(row, label), body: row.body } : undefined;
}

export interface ReplayFlags {
  favorite?: boolean;
  hidden?: boolean;
  /** Any participant can turn public on or off. */
  public?: boolean;
}

/** Players can only favorite (at most 50 each), hide, or publish; only administrators delete. */
export async function updateReplayFlags(database: Database, accountId: string, replayId: string, flags: ReplayFlags, nowMs = Date.now()): Promise<void> {
  await transaction(database, async (client) => {
    const { rows } = await client.query<{ favorite_at_ms: number | null }>(
      `SELECT a.favorite_at_ms FROM replay_access a JOIN replays r ON r.replay_id = a.replay_id
       WHERE a.replay_id = $1 AND a.account_id = $2 FOR UPDATE OF a`,
      [replayId, accountId],
    );
    if (!rows[0]) throw new PlayerError("找不到这份录像，或你没有参与这场战斗。");
    if (flags.favorite === true && rows[0].favorite_at_ms === null) {
      // Serialize the favorite count per account so concurrent requests cannot exceed the limit.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('replay-favorites:' || $1))", [accountId]);
      const count = await client.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM replay_access WHERE account_id = $1 AND favorite_at_ms IS NOT NULL", [accountId]);
      if ((count.rows[0]?.count ?? 0) >= REPLAY_FAVORITE_LIMIT) throw new PlayerError(`最多收藏 ${REPLAY_FAVORITE_LIMIT} 份录像，请先取消一些收藏。`);
    }
    if (flags.favorite !== undefined) {
      await client.query("UPDATE replay_access SET favorite_at_ms = $3 WHERE replay_id = $1 AND account_id = $2",
        [replayId, accountId, flags.favorite ? (rows[0].favorite_at_ms ?? nowMs) : null]);
    }
    if (flags.hidden !== undefined) {
      await client.query("UPDATE replay_access SET hidden_at_ms = $3 WHERE replay_id = $1 AND account_id = $2",
        [replayId, accountId, flags.hidden ? nowMs : null]);
    }
    if (flags.public !== undefined) await client.query("UPDATE replays SET public = $2 WHERE replay_id = $1", [replayId, flags.public]);
  });
}

/** Administrator delete (players have no delete entry point). */
export async function deleteReplayAsAdmin(database: Database, replayId: string): Promise<boolean> {
  const result = await database.query("DELETE FROM replays WHERE replay_id = $1", [replayId]);
  return Boolean(result.rowCount);
}
