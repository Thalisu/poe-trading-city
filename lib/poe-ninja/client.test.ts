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

test("sends poe.ninja one request at a time, each starting at least one second after the previous one started", async () => {
  const realm: Realm = "poe1";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Covens: leagueEconomy(realm, REALM_TYPES[realm]) },
    },
  };
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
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

test("a request poe.ninja answers 429 or 5xx is retried after waits that start at two seconds and at least double each time, and the retried answer is stored", async () => {
  const realm: Realm = "poe1";
  const economy = leagueEconomy(realm, REALM_TYPES[realm]);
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
  const rateLimitedPath = `/${realm}/api/economy/exchange/current/overview`;
  const unavailableDetailsId = economy.Currency.overview.items[0].detailsId;
  const interruptions: Interruption[] = [
    {
      matches: (url) =>
        url.pathname === rateLimitedPath &&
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
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock, interruptions });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await syncRealms({ realms: [realm], fetch: poeNinja.fetch, clock, store });
  } finally {
    await store.close();
  }

  const stored = await storedHistory({ realm, name: "Covens" });
  const expected = servedHistory(economy, REALM_TYPES[realm]);
  expect(expected.length).toBeGreaterThan(0);
  expect([...stored].sort(byHistoryKey)).toEqual(expected.sort(byHistoryKey));

  for (const { matches, status, times } of interruptions) {
    const attempts = poeNinja.requests.filter(({ url }) =>
      matches(new URL(url)),
    );
    expect(attempts, `attempts of the URL answered ${status}`).toHaveLength(
      times + 1,
    );
    const waits = attempts
      .slice(1)
      .map(({ startedAt }, index) => startedAt - attempts[index].startedAt);
    expect(waits[0], `first wait after ${status}`).toBeGreaterThanOrEqual(2000);
    const shortWaits = waits
      .slice(1)
      .filter((wait, index) => wait < 2 * waits[index]);
    expect(shortWaits, `waits after ${status}: ${waits.join(", ")}`).toEqual(
      [],
    );
  }
});

const retryAfterStart = Date.parse("2026-12-05T12:00:00Z");

test.each([
  {
    form: "delta-seconds",
    status: 429,
    retryAfter: "30",
    earliestRetry: (failedAt: number) => failedAt + 30_000,
  },
  {
    form: "HTTP-date",
    status: 503,
    retryAfter: new Date(retryAfterStart + 45_000).toUTCString(),
    earliestRetry: () => retryAfterStart + 45_000,
  },
])(
  "a $status answer whose Retry-After names a wait as $form is retried no earlier than that wait, and the retried answer is stored",
  async ({ status, retryAfter, earliestRetry }) => {
    const realm: Realm = "poe1";
    const economy = leagueEconomy(realm, REALM_TYPES[realm]);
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
    const interruption: Interruption = {
      matches: (url) => url.pathname === `/${realm}/api/data/index-state`,
      status,
      headers: { "retry-after": retryAfter },
      times: 1,
    };
    const clock = fakeClock(retryAfterStart);
    const poeNinja = fakePoeNinjaFetch({
      scenario,
      clock,
      interruptions: [interruption],
    });
    const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

    try {
      await syncRealms({
        realms: [realm],
        fetch: poeNinja.fetch,
        clock,
        store,
      });
    } finally {
      await store.close();
    }

    const attempts = poeNinja.requests.filter(({ url }) =>
      interruption.matches(new URL(url)),
    );
    expect(attempts, `attempts of the URL answered ${status}`).toHaveLength(2);
    expect(
      attempts[1].startedAt,
      `retry start after Retry-After: ${retryAfter}`,
    ).toBeGreaterThanOrEqual(earliestRetry(attempts[0].startedAt));

    const stored = await storedHistory({ realm, name: "Covens" });
    const expected = servedHistory(economy, REALM_TYPES[realm]);
    expect(expected.length).toBeGreaterThan(0);
    expect([...stored].sort(byHistoryKey)).toEqual(expected.sort(byHistoryKey));
  },
);
