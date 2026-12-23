import { afterEach, expect, it } from "vitest";
import { createAccount, type RoleRules } from "../server/accounts";
import { openDatabase, type Database } from "../server/database";
import { startTestServer, stopEverything } from "./support";

let database: Database | undefined;
afterEach(async () => {
  await database?.end();
  database = undefined;
  await stopEverything();
});

async function open(): Promise<Database> {
  const server = await startTestServer();
  return database = await openDatabase(server.databaseUrl, { max: 4, schema: "" });
}

/**
 * Rules whose initializer holds the first registration's transaction open until the second one waits on its
 * uncommitted row, so both have picked their names before either commits.
 */
function racingRules(pool: Database, names: string[]): RoleRules<null> {
  let first = true;
  return {
    maxRoles: 6,
    randomName: () => names.shift()!,
    async initialize() {
      if (!first) return;
      first = false;
      for (let attempt = 0; attempt < 100; attempt++) {
        const { rows } = await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
        if (rows.length > 0) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error("The second registration never waited on the first.");
    },
  };
}

it("draws another random name when a concurrent registration takes the first one", async () => {
  const pool = await open();
  const rules = racingRules(pool, ["Same", "same", "Other"]);
  const created = await Promise.all(["alice", "bobby"].map((name) => createAccount(pool, rules, name, "hash", null)));
  expect(created.every(Boolean)).toBe(true);
  const { rows } = await pool.query("SELECT player_name FROM accounts ORDER BY account_id");
  expect(rows.map((row) => row.player_name).sort()).toEqual(["Other", expect.stringMatching(/^same$/i)]);
});

it("reports a chosen player name as taken when a concurrent registration wins it", async () => {
  const pool = await open();
  const rules = racingRules(pool, []);
  const results = await Promise.allSettled(["alice", "bobby"].map((name) => createAccount(pool, rules, name, "hash", null, "human", "Same")));
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results.find((result) => result.status === "rejected")).toMatchObject({ reason: { message: "角色名已存在，请重新填写。" } });
  expect((await pool.query("SELECT 1 FROM logins")).rowCount).toBe(1);
});

it("reports a username as taken when a concurrent registration wins it", async () => {
  const pool = await open();
  const rules = racingRules(pool, ["One", "Two"]);
  const created = await Promise.all(["alice", "ALICE"].map((name) => createAccount(pool, rules, name, "hash", null)));
  expect(created.filter((accountId) => accountId === undefined)).toHaveLength(1);
});
