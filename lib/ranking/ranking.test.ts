// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay, volume } from "@/lib/economy/types";
import { readRanking } from "@/lib/ranking/ranking";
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

test("answers that nothing is selected when the query selects no League", async () => {
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const answer = await readRanking({
      reader,
      query: {
        realm: "poe2",
        base: "divine",
        type: "Currency",
        leagues: { kind: "none" },
        upTo: leagueDay(7),
        lowVolume: "hidden",
        volumeFloor: volume(0),
      },
    });

    expect(answer).toEqual({ kind: "nothing-selected" });
  } finally {
    await reader.close();
  }
});

test("answers that none are synced when the Rank by League holds no synced item of the chosen type", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const economy = leagueEconomy(realm, REALM_TYPES[realm]);
  const runes = economy[type];
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: { ...economy, [type]: { overview: { ...runes.overview, lines: [], items: [] }, details: {} } },
      },
    },
  };

  const clock = fakeClock();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({ realms: [realm], fetch: fakePoeNinjaFetch({ scenario, clock }).fetch, clock, store });
    const dawn = (await store.leagueStates({ realm })).find(({ league }) => league.name === "Dawn");
    if (dawn === undefined) throw new Error("expected Dawn to be stored");
    expect(dawn.start.kind).toBe("known");

    const answer = await readRanking({
      reader,
      query: {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn.league.name, others: [] },
        upTo: leagueDay(7),
        lowVolume: "hidden",
        volumeFloor: volume(0),
      },
    });

    expect(answer).toEqual({ kind: "none-synced", league: "Dawn", type: "Runes" });
  } finally {
    await reader.close();
    await store.close();
  }
});
