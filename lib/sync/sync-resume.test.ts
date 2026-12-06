// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import { syncRealms } from "@/lib/sync/sync-realms";
import { connectStore } from "@/lib/store/league-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import { byHistoryKey, servedHistory } from "@/test/factories/served-history";
import { fakeClock } from "@/test/mocks/clock";
import {
  cutCoreSecondaryDetails,
  cutDetailsRequest,
  detailsItemId,
  detailsUrls,
  fakePoeNinjaFetch,
} from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedLeagues } from "@/test/helpers/stored-leagues";
import { storedHistory } from "@/test/helpers/stored-rows";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("a run cut short is resumed by the next run, which requests none of the items the cut run already stored and stores the rest", async () => {
  const realm: Realm = "poe1";
  const types = REALM_TYPES[realm];
  const economy = leagueEconomy(realm, types);
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Covens: economy },
    },
  };
  const cutType = types[2];
  const cutDetailsId = economy[cutType].overview.items[1].detailsId;
  const cut = cutDetailsRequest({
    league: "Covens",
    type: cutType,
    detailsId: cutDetailsId,
  });
  const itemOf = (url: string) => detailsItemId(economy, url);
  const itemIdsWithHistory = async () =>
    new Set(
      (await storedHistory({ realm, name: "Covens" })).map(
        ({ itemId }) => itemId,
      ),
    );

  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: [cut],
    etags: true,
  });
  const firstStore = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await expect(
      syncRealms({
        realms: [realm],
        fetch: poeNinja.fetch,
        clock,
        store: firstStore,
      }),
    ).rejects.toThrow(PoeNinjaError);
  } finally {
    await firstStore.close();
  }
  const storedBeforeCut = await itemIdsWithHistory();
  const cutItemId = economy[cutType].details[cutDetailsId].item.id;
  expect(storedBeforeCut.size).toBeGreaterThan(0);
  expect(storedBeforeCut.has(cutItemId)).toBe(false);

  const firstRunRequests = poeNinja.requests.length;
  const secondStore = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({
      realms: [realm],
      fetch: poeNinja.fetch,
      clock,
      store: secondStore,
    });
  } finally {
    await secondStore.close();
  }
  const resumedDetails = detailsUrls(poeNinja.requests.slice(firstRunRequests));

  expect(
    resumedDetails.filter((url) => storedBeforeCut.has(itemOf(url))),
  ).toEqual([]);
  const servedItemIds = new Set(
    servedHistory(economy, types).map(({ itemId }) => itemId),
  );
  expect(new Set(resumedDetails.map(itemOf))).toEqual(
    new Set(
      [...servedItemIds].filter((itemId) => !storedBeforeCut.has(itemId)),
    ),
  );

  const stored = await storedHistory({ realm, name: "Covens" });
  expect([...stored].sort(byHistoryKey)).toEqual(
    servedHistory(economy, types).sort(byHistoryKey),
  );
});

test("a run cut short after the Currency overview and before the Core pair item still stores the league's Day 0 on the next run", async () => {
  const realm: Realm = "poe1";
  const economy = leagueEconomy(realm, REALM_TYPES[realm], {
    firstDay: "2026-11-20",
    firstDayByItem: { alch: "2026-11-23" },
  });
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Covens: economy },
    },
  };
  const cut = cutCoreSecondaryDetails({ league: "Covens", economy });
  const storedDayZeros = async () =>
    (await storedLeagues([realm])).map(({ realm, name, dayZero }) => ({
      realm,
      name,
      dayZero,
    }));

  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: [cut],
    etags: true,
  });
  const firstStore = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await expect(
      syncRealms({
        realms: [realm],
        fetch: poeNinja.fetch,
        clock,
        store: firstStore,
      }),
    ).rejects.toThrow(PoeNinjaError);
  } finally {
    await firstStore.close();
  }
  expect(await storedDayZeros()).toEqual([
    { realm, name: "Covens", dayZero: null },
  ]);

  const secondStore = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({
      realms: [realm],
      fetch: poeNinja.fetch,
      clock,
      store: secondStore,
    });
  } finally {
    await secondStore.close();
  }

  expect(await storedDayZeros()).toEqual([
    { realm, name: "Covens", dayZero: "2026-11-20" },
  ]);
});
