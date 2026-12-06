// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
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
import { fakePoeNinjaFetch, type Interruption } from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedHistory } from "@/test/helpers/stored-rows";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

const realm: Realm = "poe1";

function covensScenario(economy: ReturnType<typeof leagueEconomy>) {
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
  return scenario;
}

test("a whole sync run, across its listing, overviews and details, sends poe.ninja one request at a time, each starting at least one second after the previous one started", async () => {
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({
    scenario: covensScenario(leagueEconomy(realm, REALM_TYPES[realm])),
    clock,
  });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await syncRealms({ realms: [realm], fetch: poeNinja.fetch, clock, store });
  } finally {
    await store.close();
  }

  const { requests } = poeNinja;
  expect(requests.length).toBeGreaterThan(2);
  expect(requests.filter(({ inFlightAtStart }) => inFlightAtStart > 0)).toEqual(
    [],
  );
  const gaps = requests.slice(1).map(({ url, startedAt }, index) => ({
    url,
    gap: startedAt - requests[index].startedAt,
  }));
  expect(gaps.filter(({ gap }) => gap < 1000)).toEqual([]);
});

test("a sync run whose listing, overview and details requests poe.ninja first answers 429 or 5xx, with or without Retry-After, stores every answer the retries bring back", async () => {
  const start = Date.parse("2026-12-05T12:00:00Z");
  const economy = leagueEconomy(realm, REALM_TYPES[realm]);
  const unavailableDetailsId = economy.Currency.overview.items[0].detailsId;
  const isIndexState = (url: URL) =>
    url.pathname === `/${realm}/api/data/index-state`;
  const interruptions: Interruption[] = [
    {
      matches: isIndexState,
      status: 429,
      headers: { "retry-after": "30" },
      times: 1,
    },
    {
      matches: isIndexState,
      status: 503,
      headers: { "retry-after": new Date(start + 45_000).toUTCString() },
      times: 1,
    },
    {
      matches: (url) =>
        url.pathname === `/${realm}/api/economy/exchange/current/overview` &&
        url.searchParams.get("type") === "Currency",
      status: 429,
      times: 3,
    },
    {
      matches: (url) =>
        url.pathname.endsWith("/details") &&
        url.searchParams.get("id") === unavailableDetailsId,
      status: 503,
      times: 2,
    },
  ];
  const clock = fakeClock(start);
  const poeNinja = fakePoeNinjaFetch({
    scenario: covensScenario(economy),
    clock,
    interruptions,
  });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await syncRealms({ realms: [realm], fetch: poeNinja.fetch, clock, store });
  } finally {
    await store.close();
  }

  const answeredUrls = poeNinja.requests.map(({ url }) => new URL(url));
  for (const { matches, status, times } of interruptions) {
    expect(
      answeredUrls.filter(matches).length,
      `requests of the URL first answered ${status}`,
    ).toBeGreaterThan(times);
  }
  const stored = await storedHistory({ realm, name: "Covens" });
  const expected = servedHistory(economy, REALM_TYPES[realm]);
  expect(expected.length).toBeGreaterThan(0);
  expect([...stored].sort(byHistoryKey)).toEqual(expected.sort(byHistoryKey));
});
