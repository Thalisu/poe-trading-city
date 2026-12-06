// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { REFRESH_INTERVAL_MS, syncRealms } from "@/lib/sync/sync-realms";
import { connectStore } from "@/lib/store/league-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
  type TypeEconomy,
} from "@/test/factories/poe-ninja";
import { byHistoryKey, servedHistory } from "@/test/factories/served-history";
import { fakeClock } from "@/test/mocks/clock";
import { etagFor, fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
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

test("a request whose answer was stored before sends If-None-Match with its ETag, and a 304 answer leaves every stored history row and Day 0 as they were", async () => {
  const realm: Realm = "poe1";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Covens: leagueEconomy(realm, REALM_TYPES[realm], {
          firstDay: "2026-11-20",
        }),
      },
    },
  };
  const storedState = async () => ({
    leagues: (await storedLeagues([realm])).map(({ realm, name, dayZero }) => ({
      realm,
      name,
      dayZero,
    })),
    history: (await storedHistory({ realm, name: "Covens" })).sort(
      byHistoryKey,
    ),
  });

  const runs = [];
  for (let run = 0; run < 2; run += 1) {
    const clock = fakeClock(
      Date.parse("2026-12-05T12:00:00Z") + run * REFRESH_INTERVAL_MS,
    );
    const poeNinja = fakePoeNinjaFetch({ scenario, clock, etags: true });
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
    runs.push({ requests: poeNinja.requests, stored: await storedState() });
  }
  const [first, second] = runs;

  const answeredFirst = new Set(first.requests.map(({ url }) => url));
  const revisited = second.requests.filter(({ url }) => answeredFirst.has(url));
  expect(revisited.length).toBeGreaterThan(0);
  expect(
    revisited.map(({ url, ifNoneMatch }) => ({ url, ifNoneMatch })),
  ).toEqual(revisited.map(({ url }) => ({ url, ifNoneMatch: etagFor(url) })));

  expect(first.stored.leagues).toEqual([
    { realm, name: "Covens", dayZero: "2026-11-20" },
  ]);
  expect(first.stored.history.length).toBeGreaterThan(0);
  expect(second.stored).toEqual(first.stored);
});

test("an ended league whose pass completed is never requested again, and its stored history stays as it was captured", async () => {
  const realm: Realm = "poe1";
  const types = REALM_TYPES[realm];
  const ended = "Mirage";
  const indexState = {
    economyLeagues: [indexStateLeague(realm, "Covens")],
    oldEconomyLeagues: [indexStateLeague(realm, ended)],
    buildLeagues: [indexStateLeague(realm, "Covens")],
  };
  const capturedEconomy = leagueEconomy(realm, types, {
    firstDay: "2026-08-01",
    days: 3,
  });
  const laterEconomy = leagueEconomy(realm, types, {
    firstDay: "2026-08-01",
    days: 5,
  });
  const endedHistory = async () =>
    (await storedHistory({ realm, name: ended })).sort(byHistoryKey);

  const clock = fakeClock();
  const runs = [];
  for (const endedEconomy of [capturedEconomy, laterEconomy]) {
    const poeNinja = fakePoeNinjaFetch({
      scenario: {
        [realm]: {
          indexState,
          economies: {
            Covens: leagueEconomy(realm, types),
            [ended]: endedEconomy,
          },
        },
      },
      clock,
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
    runs.push({ requests: poeNinja.requests, history: await endedHistory() });
    await clock.sleep(31 * 60_000);
  }
  const [first, second] = runs;

  const endedUrls = (requests: readonly { url: string }[]) =>
    requests
      .map(({ url }) => url)
      .filter((url) => new URL(url).searchParams.get("league") === ended);
  expect(endedUrls(first.requests).length).toBeGreaterThan(0);
  expect(first.history).toEqual(
    servedHistory(capturedEconomy, types).sort(byHistoryKey),
  );

  expect(endedUrls(second.requests)).toEqual([]);
  expect(second.history).toEqual(first.history);
});

test("a current league whose complete pass started less than 30 minutes ago is not requested, and is synced again once 30 minutes have passed since that pass started", async () => {
  const realm: Realm = "poe1";
  const types = REALM_TYPES[realm];
  const current = "Covens";
  const indexState = {
    economyLeagues: [indexStateLeague(realm, current)],
    oldEconomyLeagues: [],
    buildLeagues: [indexStateLeague(realm, current)],
  };
  const firstEconomy = leagueEconomy(realm, types, {
    firstDay: "2026-11-20",
    days: 3,
  });
  const refreshedEconomy = leagueEconomy(realm, types, {
    firstDay: "2026-11-20",
    days: 4,
  });
  const currentHistory = async () =>
    (await storedHistory({ realm, name: current })).sort(byHistoryKey);
  const leagueUrls = (requests: readonly { url: string }[]) =>
    requests
      .map(({ url }) => url)
      .filter((url) => new URL(url).searchParams.get("league") === current);

  const clock = fakeClock();
  const firstPassStart = clock.now();
  const thirtyMinutes = 30 * 60_000;
  const runAt = async (start: number, economy: Record<string, TypeEconomy>) => {
    await clock.sleep(start - clock.now());
    const poeNinja = fakePoeNinjaFetch({
      scenario: { [realm]: { indexState, economies: { [current]: economy } } },
      clock,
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
    return { requests: poeNinja.requests, history: await currentHistory() };
  };

  const first = await runAt(firstPassStart, firstEconomy);
  expect(leagueUrls(first.requests).length).toBeGreaterThan(0);
  expect(first.history).toEqual(
    servedHistory(firstEconomy, types).sort(byHistoryKey),
  );
  expect(clock.now()).toBeLessThan(firstPassStart + thirtyMinutes - 1_000);

  const tooSoon = await runAt(
    firstPassStart + thirtyMinutes - 1_000,
    refreshedEconomy,
  );
  expect(tooSoon.requests.length).toBeGreaterThan(0);
  expect(leagueUrls(tooSoon.requests)).toEqual([]);
  expect(tooSoon.history).toEqual(first.history);

  const due = await runAt(firstPassStart + thirtyMinutes, refreshedEconomy);
  expect(leagueUrls(due.requests).length).toBeGreaterThan(0);
  expect(due.history).toEqual(
    servedHistory(refreshedEconomy, types).sort(byHistoryKey),
  );
});
