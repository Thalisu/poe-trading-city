// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { REFRESH_INTERVAL_MS, syncRealms } from "@/lib/sync/sync-realms";
import { connectStore } from "@/lib/store/league-store";
import {
  currencyEconomy,
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import { byHistoryKey, servedHistory } from "@/test/factories/served-history";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { storedLeagues } from "@/test/helpers/stored-leagues";
import {
  storedHistory,
  storedHistoryRowCount,
  storedItemIds,
} from "@/test/helpers/stored-rows";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("stores the history of every item each type of the realm's list serves, core items included", async () => {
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
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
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
});

test("running the same sync twice stores each history row of a league, item, pair and day once, the second run's served values kept", async () => {
  const realm: Realm = "poe1";
  const types = REALM_TYPES[realm];
  const indexState = {
    economyLeagues: [indexStateLeague(realm, "Covens")],
    oldEconomyLeagues: [],
    buildLeagues: [],
  };
  const firstEconomy = leagueEconomy(realm, types, {
    firstDay: "2026-11-20",
    days: 3,
  });
  const refreshedDay = "2026-11-22";
  const secondEconomy = leagueEconomy(realm, types, {
    firstDay: "2026-11-20",
    days: 4,
  });
  for (const { details } of Object.values(secondEconomy)) {
    for (const { pairs } of Object.values(details)) {
      for (const pair of pairs) {
        for (const point of pair.history) {
          if (point.timestamp.startsWith(refreshedDay)) point.rate *= 1.5;
        }
      }
    }
  }

  for (const [run, economy] of [firstEconomy, secondEconomy].entries()) {
    const clock = fakeClock(
      Date.parse("2026-12-05T12:00:00Z") + run * REFRESH_INTERVAL_MS,
    );
    const poeNinja = fakePoeNinjaFetch({
      scenario: { [realm]: { indexState, economies: { Covens: economy } } },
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
  }

  const stored = await storedHistory({ realm, name: "Covens" });
  const expected = servedHistory(secondEconomy, types);
  expect(expected.some(({ day }) => day === "2026-11-23")).toBe(true);
  expect([...stored].sort(byHistoryKey)).toEqual(expected.sort(byHistoryKey));
  expect(await storedHistoryRowCount()).toBe(expected.length);

  const leagues = await storedLeagues([realm]);
  expect(leagues.map(({ name }) => ({ realm, name }))).toEqual([
    { realm, name: "Covens" },
  ]);
  const items = await storedItemIds(realm);
  const servedItemIds = [
    ...new Set(expected.map(({ itemId }) => itemId)),
  ].sort();
  expect(items.sort()).toEqual(servedItemIds);
});

test("within each league, every Currency request, overview and details, reaches poe.ninja before any request of another type", async () => {
  const leaguesByRealm: Record<Realm, string[]> = {
    poe1: ["Covens", "Hardcore Covens"],
    poe2: ["Runes of Aldur", "HC Runes of Aldur"],
  };
  const scenario: PoeNinjaScenario = {};
  for (const realm of ["poe1", "poe2"] as const) {
    const currencyLast = [
      ...REALM_TYPES[realm].filter((type) => type !== "Currency"),
      "Currency",
    ];
    scenario[realm] = {
      indexState: {
        economyLeagues: leaguesByRealm[realm].map((name) =>
          indexStateLeague(realm, name, { hardcore: name.startsWith("H") }),
        ),
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: Object.fromEntries(
        leaguesByRealm[realm].map((name) => [
          name,
          leagueEconomy(realm, currencyLast),
        ]),
      ),
    };
  }
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await syncRealms({
      realms: ["poe1", "poe2"],
      fetch: poeNinja.fetch,
      clock,
      store,
    });
  } finally {
    await store.close();
  }

  for (const realm of ["poe1", "poe2"] as const) {
    for (const league of leaguesByRealm[realm]) {
      const leagueRequests = poeNinja.requests
        .map(({ url }) => new URL(url))
        .filter(
          (url) =>
            url.pathname.startsWith(`/${realm}/`) &&
            url.searchParams.get("league") === league,
        )
        .map((url) => ({
          type: url.searchParams.get("type"),
          route: url.pathname.split("/").pop(),
        }));
      const currency = leagueRequests.filter(({ type }) => type === "Currency");
      const others = leagueRequests.filter(({ type }) => type !== "Currency");
      expect(new Set(currency.map(({ route }) => route))).toEqual(
        new Set(["overview", "details"]),
      );
      expect(others.length).toBeGreaterThan(0);
      expect(leagueRequests, `${realm}/${league}`).toEqual([
        ...currency,
        ...others,
      ]);
    }
  }
});

test("stores a PoE 1 league's Exalted Orb history, every pair and day, as an ordinary Currency item outside the Core pair", async () => {
  const realm: Realm = "poe1";
  const economy = {
    ...leagueEconomy(realm, REALM_TYPES[realm]),
    ...currencyEconomy(realm, {
      extraItems: [
        { id: "exalted", name: "Exalted Orb", detailsId: "exalted-orb" },
      ],
    }),
  };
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
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await syncRealms({ realms: [realm], fetch: poeNinja.fetch, clock, store });
  } finally {
    await store.close();
  }

  const stored = (await storedHistory({ realm, name: "Covens" })).filter(
    ({ itemId }) => itemId === "exalted",
  );
  const expected = servedHistory(economy, ["Currency"]).filter(
    ({ itemId }) => itemId === "exalted",
  );
  expect(new Set(expected.map(({ pair }) => pair))).toEqual(
    new Set(["chaos", "divine"]),
  );
  expect([...stored].sort(byHistoryKey)).toEqual(expected.sort(byHistoryKey));
});
