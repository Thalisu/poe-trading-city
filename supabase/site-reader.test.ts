// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { runSync } from "@/worker/run-sync";
import { indexStateLeague, leagueEconomy, type PoeNinjaScenario } from "@/test/factories/poe-ninja";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localDatabase,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";

const STORE_TABLES = ["leagues", "items", "item_history", "realm_listings", "type_cursors"] as const;

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

async function rowCounts(asSiteReader: boolean): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  await localDatabase().begin(async (transaction) => {
    if (asSiteReader) await transaction`set local role site_reader`;
    for (const table of STORE_TABLES) {
      const [row] = await transaction<{ count: number }[]>`select count(*)::int as count from ${transaction(table)}`;
      counts[table] = row.count;
    }
  });
  return counts;
}

test("the site_reader role reads every row of the leagues, items, item history and sync progress tables", async () => {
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
  await runSync({ env: { DATABASE_URL: localSupabaseDatabaseUrl }, fetch: poeNinja.fetch, clock });

  const stored = await rowCounts(false);
  for (const table of STORE_TABLES) expect(stored[table], table).toBeGreaterThan(0);

  expect(await rowCounts(true)).toEqual(stored);
});
