// @vitest-environment node
import { afterAll, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { connectStore } from "@/lib/store/league-store";
import { syncRealms } from "@/lib/sync/sync-realms";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import {
  closeLocalDatabase,
  localDatabase,
  localUnitDatabaseUrl,
  prepareLocalDatabase,
} from "@/test/helpers/local-database";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";

afterAll(closeLocalDatabase);

async function storedLeagueNames(databaseUrl: string): Promise<string[]> {
  const reader = connectStore({ databaseUrl });
  try {
    const states = await reader.leagueStates({ realm: "poe1" });
    return states.map(({ league }) => league.name);
  } finally {
    await reader.close();
  }
}

test("two Stryker workers get separate unit-test databases, so a League one stores is not read back from the other's", async () => {
  const firstWorker = localUnitDatabaseUrl("901");
  const secondWorker = localUnitDatabaseUrl("902");
  for (const url of [firstWorker, secondWorker]) {
    await prepareLocalDatabase(url);
    await localDatabase(
      url,
    )`truncate item_history, items, leagues, realm_listings cascade`;
  }
  const scenario: PoeNinjaScenario = {
    poe1: {
      indexState: {
        economyLeagues: [indexStateLeague("poe1", "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Covens: leagueEconomy("poe1", REALM_TYPES.poe1) },
    },
  };
  const clock = fakeClock();
  const store = connectStore({ databaseUrl: firstWorker });

  try {
    await syncRealms({
      realms: ["poe1"],
      fetch: fakePoeNinjaFetch({ scenario, clock }).fetch,
      clock,
      store,
    });
  } finally {
    await store.close();
  }

  expect(await storedLeagueNames(firstWorker)).toEqual(["Covens"]);
  expect(await storedLeagueNames(secondWorker)).toEqual([]);
});
