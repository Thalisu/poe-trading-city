// @vitest-environment node
import postgres from "postgres";
import { afterAll, beforeEach, expect, test } from "vitest";
import { connectStore } from "@/lib/store/league-store";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localDatabase,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { syncBothRealms } from "@/test/helpers/sync-both-realms";

const STORE_TABLES = [
  "leagues",
  "items",
  "item_history",
  "realm_listings",
  "type_cursors",
] as const;

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

async function rowCounts(
  asSiteReader: boolean,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  await localDatabase().begin(async (transaction) => {
    if (asSiteReader) await transaction`set local role site_reader`;
    for (const table of STORE_TABLES) {
      const [row] = await transaction<
        { count: number }[]
      >`select count(*)::int as count from ${transaction(table)}`;
      counts[table] = row.count;
    }
  });
  return counts;
}

async function syncBothRealmsIntoLocalStore(): Promise<void> {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);
  } finally {
    await store.close();
  }
}

async function storedRows(): Promise<Record<string, string[]>> {
  const rows: Record<string, string[]> = {};
  for (const table of STORE_TABLES) {
    const found = await localDatabase()<
      { row: string }[]
    >`select to_jsonb(t)::text as row from ${localDatabase()(table)} t`;
    rows[table] = found.map(({ row }) => row).sort();
  }
  return rows;
}

async function errorCodeAsSiteReader(statement: string): Promise<string> {
  try {
    await localDatabase().begin(async (transaction) => {
      await transaction`set local role site_reader`;
      await transaction.unsafe(statement);
    });
  } catch (error) {
    if (error instanceof postgres.PostgresError) return error.code;
    throw error;
  }
  return "accepted";
}

test("the site_reader role reads every row of the leagues, items, item history and sync progress tables", async () => {
  await syncBothRealmsIntoLocalStore();

  const stored = await rowCounts(false);
  for (const table of STORE_TABLES)
    expect(stored[table], table).toBeGreaterThan(0);

  expect(await rowCounts(true)).toEqual(stored);
});

test("the site_reader role is refused every insert, update and delete on the store's tables", async () => {
  await syncBothRealmsIntoLocalStore();
  const before = await storedRows();
  for (const table of STORE_TABLES)
    expect(before[table].length, table).toBeGreaterThan(0);

  const outcomes: Record<string, string> = {};
  const refusals: Record<string, string> = {};
  for (const table of STORE_TABLES) {
    const writes = {
      insert: `insert into ${table} select * from ${table} limit 1`,
      update: `update ${table} set realm = realm`,
      delete: `delete from ${table}`,
    };
    for (const [kind, statement] of Object.entries(writes)) {
      outcomes[`${kind} ${table}`] = await errorCodeAsSiteReader(statement);
      refusals[`${kind} ${table}`] = "42501";
    }
  }

  expect(outcomes).toEqual(refusals);
  expect(await storedRows()).toEqual(before);
});

test("the site_reader role runs every statement under a 10 second statement_timeout", async () => {
  const [role] = await localDatabase()<
    { settings: string[] }[]
  >`select coalesce(rolconfig, '{}') as settings from pg_roles where rolname = 'site_reader'`;

  expect(role.settings).toContain("statement_timeout=10s");
});
