// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { readSelection } from "@/lib/ranking/selection";
import { syncRealms } from "@/lib/sync/sync-realms";
import { connectReader, connectStore } from "@/lib/store/league-store";
import { indexStateLeague, leagueEconomy, type PoeNinjaScenario, type Realm } from "@/test/factories/poe-ninja";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import { closeLocalDatabase, emptyLeagueTables, localSupabaseDatabaseUrl } from "@/test/helpers/local-database";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("reads an address with no selections as PoE 1, Divine, Currency, the current League plus the previous ended one, ranked by the current League, up to League day 3", async () => {
  const realm: Realm = "poe1";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [indexStateLeague(realm, "Mirage")],
        buildLeagues: [],
      },
      economies: {
        Covens: leagueEconomy(realm, REALM_TYPES[realm]),
        Mirage: leagueEconomy(realm, REALM_TYPES[realm]),
      },
    },
  };

  const clock = fakeClock();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({ realms: [realm], fetch: fakePoeNinjaFetch({ scenario, clock }).fetch, clock, store });
    const states = await store.leagueStates({ realm });
    for (const name of ["Covens", "Mirage"]) {
      const stored = states.find(({ league }) => league.name === name);
      if (stored === undefined) throw new Error(`expected ${name} to be stored`);
      expect(stored.start.kind).toBe("known");
    }

    const { query } = await readSelection({ reader, params: {} });

    expect({
      realm: query.realm,
      base: query.base,
      type: query.type,
      leagues: query.leagues,
      upTo: query.upTo,
    }).toEqual({
      realm: "poe1",
      base: "divine",
      type: "Currency",
      leagues: { kind: "some", rankBy: "Covens", others: ["Mirage"] },
      upTo: 3,
    });
  } finally {
    await reader.close();
    await store.close();
  }
});
