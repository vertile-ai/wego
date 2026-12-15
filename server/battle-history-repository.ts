import type { Database } from "./database";
import { transaction } from "./database";
import { BATTLE_HISTORY_RETENTION_MS, type BattleHistoryRecord } from "./battle-kernel";

/**
 * Tables written by `saveBattleHistory`: one row per battle with both sides' latest snapshots, and one row per round
 * and side with the submitted and effective orders. Append it to the schema passed to `openDatabase`.
 */
export const BATTLE_HISTORY_SCHEMA = `
CREATE TABLE IF NOT EXISTS battle_sessions (
  battle_id text PRIMARY KEY,
  mode text NOT NULL CHECK (mode IN ('pve', 'pvp')),
  current_round integer NOT NULL CHECK (current_round >= 1),
  phase text NOT NULL CHECK (phase IN ('planning', 'presenting', 'finished')),
  account_ids jsonb NOT NULL,
  snapshots jsonb NOT NULL,
  started_at_ms bigint NOT NULL,
  updated_at_ms bigint NOT NULL,
  finished_at_ms bigint,
  expires_at_ms bigint,
  CHECK ((finished_at_ms IS NULL) = (expires_at_ms IS NULL))
);
CREATE INDEX IF NOT EXISTS battle_sessions_expiration ON battle_sessions (expires_at_ms)
  WHERE expires_at_ms IS NOT NULL;

CREATE TABLE IF NOT EXISTS battle_commands (
  battle_id text NOT NULL REFERENCES battle_sessions (battle_id) ON DELETE CASCADE,
  round integer NOT NULL CHECK (round >= 1),
  side text NOT NULL CHECK (side IN ('ours', 'enemy')),
  account_id text,
  source text NOT NULL CHECK (source IN ('player', 'timeout', 'server')),
  accepted_at_ms bigint NOT NULL,
  submitted_orders jsonb,
  effective_orders jsonb NOT NULL,
  resolved_at_ms bigint,
  PRIMARY KEY (battle_id, round, side)
);
CREATE INDEX IF NOT EXISTS battle_commands_account_history ON battle_commands (account_id, battle_id, round)
  WHERE account_id IS NOT NULL;
`;

export async function saveBattleHistory(database: Database, record: BattleHistoryRecord<unknown, unknown>): Promise<void> {
  const expiresAtMs = record.finishedAtMs === null
    ? null
    : record.finishedAtMs + BATTLE_HISTORY_RETENTION_MS;

  await transaction(database, async (client) => {
    await client.query(
      `INSERT INTO battle_sessions
        (battle_id, mode, current_round, phase, account_ids, snapshots, started_at_ms, updated_at_ms, finished_at_ms, expires_at_ms)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (battle_id) DO UPDATE SET
         mode = EXCLUDED.mode,
         current_round = EXCLUDED.current_round,
         phase = EXCLUDED.phase,
         account_ids = EXCLUDED.account_ids,
         snapshots = EXCLUDED.snapshots,
         updated_at_ms = EXCLUDED.updated_at_ms,
         finished_at_ms = EXCLUDED.finished_at_ms,
         expires_at_ms = EXCLUDED.expires_at_ms`,
      [
        record.battleId,
        record.mode,
        record.round,
        record.phase,
        JSON.stringify(record.accountIds),
        JSON.stringify(record.snapshots),
        record.startedAtMs,
        record.updatedAtMs,
        record.finishedAtMs,
        expiresAtMs,
      ],
    );

    for (const command of record.commands) {
      await client.query(
        `INSERT INTO battle_commands
          (battle_id, round, side, account_id, source, accepted_at_ms, submitted_orders, effective_orders, resolved_at_ms)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (battle_id, round, side) DO UPDATE SET
           account_id = EXCLUDED.account_id,
           source = EXCLUDED.source,
           accepted_at_ms = EXCLUDED.accepted_at_ms,
           submitted_orders = EXCLUDED.submitted_orders,
           effective_orders = EXCLUDED.effective_orders,
           resolved_at_ms = EXCLUDED.resolved_at_ms`,
        [
          record.battleId,
          command.round,
          command.side,
          command.accountId ?? null,
          command.source,
          command.acceptedAtMs,
          command.submittedOrders === null ? null : JSON.stringify(command.submittedOrders),
          JSON.stringify(command.effectiveOrders),
          command.resolvedAtMs,
        ],
      );
    }
  });
}
