import pg from "pg";

export type Database = pg.Pool;
export type DatabaseClient = pg.PoolClient;

export async function transaction<T>(database: Database, work: (client: DatabaseClient) => Promise<T>): Promise<T> {
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// Postgres returns bigint as strings by default; every bigint the engine stores fits in a JS number.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));

/**
 * Engine-owned tables: logins (username, password hash, account type) and accounts (the playable roles under a
 * login; account_id is the player id every game table keys on). A game appends its own schema after this one.
 */
export const ACCOUNT_SCHEMA = `
-- Logins: username, password hash and account type. One login may own several accounts.
CREATE TABLE IF NOT EXISTS logins (
  login_id bigint GENERATED ALWAYS AS IDENTITY (START WITH 1 INCREMENT BY 1) PRIMARY KEY,
  username text NOT NULL CHECK (length(username) BETWEEN 3 AND 20),
  password_hash text NOT NULL,
  account_type text NOT NULL DEFAULT 'human' CHECK (account_type IN ('human', 'ai')),
  ai_access_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS logins_username_key ON logins (lower(username));

CREATE TABLE IF NOT EXISTS accounts (
  -- An account is one playable role; its id is the player id. Type and AI access are copied from the login on creation.
  account_id bigint GENERATED ALWAYS AS IDENTITY (START WITH 1 INCREMENT BY 1) PRIMARY KEY,
  login_id bigint NOT NULL REFERENCES logins (login_id) ON DELETE CASCADE,
  -- Player names are unique server-wide.
  player_name text NOT NULL,
  account_type text NOT NULL DEFAULT 'human' CHECK (account_type IN ('human', 'ai')),
  ai_access_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_player_name_key ON accounts (lower(player_name));
CREATE INDEX IF NOT EXISTS accounts_login_id_idx ON accounts (login_id);
`;

export interface OpenDatabaseOptions {
  /** Pool size. */
  max: number;
  /** Runs before the schema; throw to refuse the database. */
  beforeSchema?(database: Database): Promise<void>;
  /** The game's schema, run in the same statement batch right after the engine's account schema. */
  schema: string;
  afterSchema?(database: Database): Promise<void>;
}

/** Opens a pool and applies the schema; on failure the pool is closed and the error names the URL. */
export async function openDatabase(url: string, options: OpenDatabaseOptions): Promise<Database> {
  const pool = new pg.Pool({ connectionString: url, max: options.max });
  // An idle connection dropped by the server makes the pool emit "error"; without a listener the process would crash.
  // The pool discards that connection and reconnects on the next query, so only log it.
  pool.on("error", error => console.error("[数据库] 空闲连接被断开：", error.message));
  try {
    await options.beforeSchema?.(pool);
    await pool.query(ACCOUNT_SCHEMA + options.schema);
    await options.afterSchema?.(pool);
  } catch (error) {
    await pool.end();
    throw new Error(`位于 ${url} 的 Postgres 尚未就绪：${error instanceof Error ? error.message : String(error)}`);
  }
  return pool;
}

/** Multi-row INSERT with positional parameters; no-op for an empty row list. */
export async function insertRows(
  client: DatabaseClient,
  table: string,
  columns: readonly string[],
  rows: readonly (readonly unknown[])[],
): Promise<void> {
  if (rows.length === 0) return;
  const values: unknown[] = [];
  const tuples = rows.map((row) => `(${row.map((value) => {
    values.push(value);
    return `$${values.length}`;
  }).join(", ")})`);
  await client.query(`INSERT INTO ${table} (${columns.join(", ")}) VALUES ${tuples.join(", ")}`, values);
}
