// @vitest-environment node
import postgres from "postgres";
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { runSync } from "@/worker/run-sync";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localDatabase,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";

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

async function syncBothRealms(): Promise<void> {
  const scenario: PoeNinjaScenario = {
    poe1: {
      indexState: {
        economyLeagues: [indexStateLeague("poe1", "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Covens: leagueEconomy("poe1", REALM_TYPES.poe1) },
    },
    poe2: {
      indexState: {
        economyLeagues: [indexStateLeague("poe2", "Runes of Aldur")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { "Runes of Aldur": leagueEconomy("poe2", REALM_TYPES.poe2) },
    },
  };
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  await runSync({
    env: { DATABASE_URL: localSupabaseDatabaseUrl },
    fetch: poeNinja.fetch,
    clock,
  });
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
  await syncBothRealms();

  const stored = await rowCounts(false);
  for (const table of STORE_TABLES)
    expect(stored[table], table).toBeGreaterThan(0);

  expect(await rowCounts(true)).toEqual(stored);
});

test("the site_reader role is refused every insert, update and delete on the store's tables", async () => {
  await syncBothRealms();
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
