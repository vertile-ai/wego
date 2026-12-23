import { PlayerError } from "../player-error";
import { transaction, type Database, type DatabaseClient } from "./database";

/**
 * Logins and the accounts (playable roles) under them. A login holds the credentials; each account is one role with
 * its own player id and unique player name. Game data for an account is written by the game's `initialize` hook in
 * the same transaction that creates the account.
 */

export type AccountType = "human" | "ai";

export interface LoginRecord {
  loginId: string; username: string; passwordHash: string; accountType: AccountType; aiAccessEnabled: boolean;
}

export interface RoleRules<State> {
  /** Accounts a single login may own. */
  maxRoles: number;
  /** A candidate player name when the player did not choose one. */
  randomName(): string;
  /** Writes the game's rows for a freshly inserted account. */
  initialize(client: DatabaseClient, accountId: string, initialState: State): Promise<void>;
}

export function readAccountType(value: unknown): AccountType {
  if (value === undefined || value === "human") return "human";
  if (value === "ai") return "ai";
  throw new Error("accountType 必须为 human 或 ai。");
}

export async function findLogin(database: Database, username: string): Promise<LoginRecord | undefined> {
  const row = (await database.query(
    "SELECT login_id, username, password_hash, account_type, ai_access_enabled FROM logins WHERE lower(username) = lower($1)",
    [username],
  )).rows[0];
  return row ? {
    loginId: String(row.login_id), username: row.username, passwordHash: row.password_hash,
    accountType: row.account_type, aiAccessEnabled: row.ai_access_enabled,
  } : undefined;
}

/** Registers a login without any account. Returns undefined when the username is taken. */
export async function createLogin(database: Database | DatabaseClient, username: string, passwordHash: string, accountType: AccountType = "human"): Promise<string | undefined> {
  const row = (await database.query(
    `INSERT INTO logins (username, password_hash, account_type, ai_access_enabled) VALUES ($1, $2, $3, $4)
     ON CONFLICT (lower(username)) DO NOTHING RETURNING login_id`,
    [username, passwordHash, accountType, accountType === "ai"],
  )).rows[0] as { login_id: number } | undefined;
  return row ? String(row.login_id) : undefined;
}

/** Whether the account belongs to the login; returns its name, type and AI access switch. */
export async function findRole(database: Database, loginId: string, playerId: string): Promise<{ playerName: string; accountType: AccountType; aiAccessEnabled: boolean } | undefined> {
  if (!/^[0-9]+$/.test(playerId)) return undefined;
  const row = (await database.query(
    "SELECT player_name, account_type, ai_access_enabled FROM accounts WHERE login_id = $1 AND account_id = $2",
    [loginId, playerId],
  )).rows[0];
  return row ? { playerName: row.player_name, accountType: row.account_type, aiAccessEnabled: row.ai_access_enabled } : undefined;
}

/**
 * Inserts an account under a login, inheriting the login's type and AI access, then runs the game's initializer.
 * Fails over the role limit or when the chosen name is taken; without a chosen name a free random name is used.
 */
export async function insertRole<State>(client: DatabaseClient, rules: RoleRules<State>, loginId: string, initialState: State, playerName?: string): Promise<string> {
  // Lock the login row so concurrent creations cannot exceed the limit.
  await client.query("SELECT 1 FROM logins WHERE login_id = $1 FOR UPDATE", [loginId]);
  const count = Number((await client.query("SELECT count(*) AS count FROM accounts WHERE login_id = $1", [loginId])).rows[0].count);
  if (count >= rules.maxRoles) throw new PlayerError(`每个账号最多创建${rules.maxRoles}个角色。`);
  // The unique index decides whether a name is free: a separate check could pass for two concurrent creations.
  const insert = async (name: string): Promise<string | undefined> => {
    const row = (await client.query(
      `INSERT INTO accounts (login_id, player_name, account_type, ai_access_enabled)
       SELECT login_id, $2, account_type, ai_access_enabled FROM logins WHERE login_id = $1
       ON CONFLICT (lower(player_name)) DO NOTHING RETURNING account_id`,
      [loginId, name],
    )).rows[0] as { account_id: number } | undefined;
    return row && String(row.account_id);
  };
  let accountId: string | undefined;
  if (playerName !== undefined) {
    accountId = await insert(playerName);
    if (accountId === undefined) throw new PlayerError("角色名已存在，请重新填写。");
  }
  for (let attempt = 0; accountId === undefined && attempt < 20; attempt++) accountId = await insert(rules.randomName());
  if (accountId === undefined) throw new PlayerError("暂时无法分配玩家名字，请自行填写。");
  await rules.initialize(client, accountId, initialState);
  return accountId;
}

/** Creates an account under an existing login, in its own transaction. */
export async function createRole<State>(database: Database, rules: RoleRules<State>, loginId: string, initialState: State, playerName?: string): Promise<string> {
  return transaction(database, (client) => insertRole(client, rules, loginId, initialState, playerName));
}

/** Registers a login together with its first account. Returns undefined when the username is taken. */
export async function createAccount<State>(
  database: Database,
  rules: RoleRules<State>,
  username: string,
  passwordHash: string,
  initialState: State,
  accountType: AccountType = "human",
  playerName?: string,
): Promise<string | undefined> {
  return transaction(database, async (client) => {
    const loginId = await createLogin(client, username, passwordHash, accountType);
    return loginId === undefined ? undefined : insertRole(client, rules, loginId, initialState, playerName);
  });
}
