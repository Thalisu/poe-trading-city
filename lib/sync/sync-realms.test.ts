// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import { REFRESH_INTERVAL_MS, syncRealms } from "@/lib/sync/sync-realms";
import type { LeagueProgress } from "@/lib/store/contract";
import { connectStore } from "@/lib/store/league-store";
import {
  currencyEconomy,
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
  type TypeEconomy,
} from "@/test/factories/poe-ninja";
import { fakeClock } from "@/test/mocks/clock";
import {
  etagFor,
  fakePoeNinjaFetch,
  type Interruption,
} from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localDatabase,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

function economiesFor(realm: Realm, names: string[]) {
  return Object.fromEntries(
    names.map((name) => [name, leagueEconomy(realm, REALM_TYPES[realm])]),
  );
}

test("stores each realm's economy and old economy leagues, hardcore challenge leagues included, without Standard, Hardcore or private leagues", async () => {
  const poe1Private = "Covens Gauntlet (PL51234)";
  const poe2Private = "Rune Rush (PL60001)";
  const scenario: PoeNinjaScenario = {
    poe1: {
      indexState: {
        economyLeagues: [
          indexStateLeague("poe1", "Covens"),
          indexStateLeague("poe1", "Hardcore Covens"),
          indexStateLeague("poe1", "Standard"),
          indexStateLeague("poe1", "Hardcore"),
          indexStateLeague("poe1", poe1Private, { isPrivate: true }),
        ],
        oldEconomyLeagues: [
          indexStateLeague("poe1", "Mirage"),
          indexStateLeague("poe1", "Hardcore Mirage"),
        ],
        buildLeagues: [indexStateLeague("poe1", "Covens")],
      },
      economies: economiesFor("poe1", [
        "Covens",
        "Hardcore Covens",
        "Standard",
        "Hardcore",
        poe1Private,
        "Mirage",
        "Hardcore Mirage",
      ]),
    },
    poe2: {
      indexState: {
        economyLeagues: [
          indexStateLeague("poe2", "Runes of Aldur"),
          indexStateLeague("poe2", "HC Runes of Aldur", { hardcore: true }),
          indexStateLeague("poe2", "Standard"),
          indexStateLeague("poe2", "Hardcore", { hardcore: true }),
          indexStateLeague("poe2", poe2Private, { isPrivate: true }),
        ],
        oldEconomyLeagues: [],
        buildLeagues: [indexStateLeague("poe2", "Runes of Aldur")],
      },
      economies: economiesFor("poe2", [
        "Runes of Aldur",
        "HC Runes of Aldur",
        "Standard",
        "Hardcore",
        poe2Private,
      ]),
    },
  };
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

  const stored = await localDatabase()<{ realm: string; name: string }[]>`
    select realm, name from leagues
  `;
  expect(stored.map(({ realm, name }) => `${realm}/${name}`).sort()).toEqual(
    [
      "poe1/Covens",
      "poe1/Hardcore Covens",
      "poe1/Hardcore Mirage",
      "poe1/Mirage",
      "poe2/HC Runes of Aldur",
      "poe2/Runes of Aldur",
    ].sort(),
  );
});

test("stores on each league its Day 0 as the first day of its Core pair history, whatever day its other items start", async () => {
  const scenario: PoeNinjaScenario = {
    poe1: {
      indexState: {
        economyLeagues: [indexStateLeague("poe1", "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Covens: leagueEconomy("poe1", REALM_TYPES.poe1, {
          firstDay: "2026-11-20",
          firstDayByItem: { alch: "2026-11-23" },
        }),
      },
    },
    poe2: {
      indexState: {
        economyLeagues: [indexStateLeague("poe2", "Runes of Aldur")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        "Runes of Aldur": leagueEconomy("poe2", REALM_TYPES.poe2, {
          firstDay: "2026-11-14",
          firstDayByItem: { exalted: "2026-11-10", alch: "2026-11-17" },
        }),
      },
    },
  };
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

  const stored = await localDatabase()<
    {
      realm: string;
      name: string;
      dayZero: string | null;
      corePrimary: string | null;
      coreSecondary: string | null;
    }[]
  >`
    select realm, name, day_zero::text as "dayZero", core_primary as "corePrimary", core_secondary as "coreSecondary"
    from leagues
    order by realm, name
  `;
  expect(stored).toEqual([
    {
      realm: "poe1",
      name: "Covens",
      dayZero: "2026-11-20",
      corePrimary: "chaos",
      coreSecondary: "divine",
    },
    {
      realm: "poe2",
      name: "Runes of Aldur",
      dayZero: "2026-11-14",
      corePrimary: "divine",
      coreSecondary: "chaos",
    },
  ]);
});

type HistoryRow = {
  itemId: string;
  pair: string;
  day: string;
  rate: number;
  volume: number;
};

function servedHistory(
  economies: Record<string, TypeEconomy>,
  types: readonly string[],
): HistoryRow[] {
  const rows = new Map<string, HistoryRow>();
  for (const type of types) {
    const { overview, details } = economies[type];
    for (const item of [...overview.items, ...overview.core.items]) {
      for (const pair of details[item.detailsId].pairs) {
        for (const point of pair.history) {
          const day = point.timestamp.slice(0, 10);
          rows.set(`${item.id}|${pair.id}|${day}`, {
            itemId: item.id,
            pair: pair.id,
            day,
            rate: point.rate,
            volume: point.volumePrimaryValue,
          });
        }
      }
    }
  }
  return [...rows.values()];
}

function byKey(a: HistoryRow, b: HistoryRow): number {
  return `${a.itemId}|${a.pair}|${a.day}`.localeCompare(
    `${b.itemId}|${b.pair}|${b.day}`,
  );
}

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

  const stored = await localDatabase()<HistoryRow[]>`
    select item_id as "itemId", pair, day::text as day, rate, volume
    from item_history
    where realm = ${realm} and league = 'Covens'
  `;
  const expected = servedHistory(economy, REALM_TYPES[realm]);
  expect(expected.length).toBeGreaterThan(0);
  expect([...stored].sort(byKey)).toEqual(expected.sort(byKey));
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

  const database = localDatabase();
  const stored = await database<HistoryRow[]>`
    select item_id as "itemId", pair, day::text as day, rate, volume
    from item_history
    where realm = ${realm} and league = 'Covens'
  `;
  const expected = servedHistory(secondEconomy, types);
  expect(expected.some(({ day }) => day === "2026-11-23")).toBe(true);
  expect([...stored].sort(byKey)).toEqual(expected.sort(byKey));
  const [{ rows }] = await database<
    { rows: number }[]
  >`select count(*)::int as rows from item_history`;
  expect(rows).toBe(expected.length);

  const leagues = await database<
    { realm: string; name: string }[]
  >`select realm, name from leagues`;
  expect(leagues).toEqual([{ realm, name: "Covens" }]);
  const items = await database<
    { itemId: string }[]
  >`select item_id as "itemId" from items where realm = ${realm}`;
  const servedItemIds = [
    ...new Set(expected.map(({ itemId }) => itemId)),
  ].sort();
  expect(items.map(({ itemId }) => itemId).sort()).toEqual(servedItemIds);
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

  const stored = await localDatabase()<HistoryRow[]>`
    select item_id as "itemId", pair, day::text as day, rate, volume
    from item_history
    where realm = ${realm} and league = 'Covens' and item_id = 'exalted'
  `;
  const expected = servedHistory(economy, ["Currency"]).filter(
    ({ itemId }) => itemId === "exalted",
  );
  expect(new Set(expected.map(({ pair }) => pair))).toEqual(
    new Set(["chaos", "divine"]),
  );
  expect([...stored].sort(byKey)).toEqual(expected.sort(byKey));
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

test("a PoE 2 league poe.ninja stops listing stays stored with its Day 0 and every history row, and now reads as ended", async () => {
  const realm: Realm = "poe2";
  const types = REALM_TYPES[realm];
  const league = "Runes of Aldur";
  const economy = leagueEconomy(realm, types, { firstDay: "2026-11-14" });
  const runs: PoeNinjaScenario[] = [
    {
      [realm]: {
        indexState: {
          economyLeagues: [
            indexStateLeague(realm, league),
            indexStateLeague(realm, "Standard"),
          ],
          oldEconomyLeagues: [],
          buildLeagues: [indexStateLeague(realm, league)],
        },
        economies: { [league]: economy, Standard: leagueEconomy(realm, types) },
      },
    },
    {
      [realm]: {
        indexState: {
          economyLeagues: [indexStateLeague(realm, "Standard")],
          oldEconomyLeagues: [],
          buildLeagues: [],
        },
        economies: { Standard: leagueEconomy(realm, types) },
      },
    },
  ];

  for (const scenario of runs) {
    const clock = fakeClock();
    const poeNinja = fakePoeNinjaFetch({ scenario, clock });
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

  const database = localDatabase();
  const leagues = await database<
    { name: string; dayZero: string | null; standing: string }[]
  >`
    select name, day_zero::text as "dayZero", standing
    from leagues
    where realm = ${realm}
  `;
  expect(leagues).toEqual([
    { name: league, dayZero: "2026-11-14", standing: "ended" },
  ]);
  const stored = await database<HistoryRow[]>`
    select item_id as "itemId", pair, day::text as day, rate, volume
    from item_history
    where realm = ${realm} and league = ${league}
  `;
  const expected = servedHistory(economy, types);
  expect(expected.length).toBeGreaterThan(0);
  expect([...stored].sort(byKey)).toEqual(expected.sort(byKey));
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

  const stored = await localDatabase()<HistoryRow[]>`
    select item_id as "itemId", pair, day::text as day, rate, volume
    from item_history
    where realm = ${realm} and league = 'Covens'
  `;
  const expected = servedHistory(economy, REALM_TYPES[realm]);
  expect(expected.length).toBeGreaterThan(0);
  expect([...stored].sort(byKey)).toEqual(expected.sort(byKey));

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

    const stored = await localDatabase()<HistoryRow[]>`
      select item_id as "itemId", pair, day::text as day, rate, volume
      from item_history
      where realm = ${realm} and league = 'Covens'
    `;
    const expected = servedHistory(economy, REALM_TYPES[realm]);
    expect(expected.length).toBeGreaterThan(0);
    expect([...stored].sort(byKey)).toEqual(expected.sort(byKey));
  },
);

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
  const database = localDatabase();
  const storedState = async () => ({
    leagues: await database<
      { realm: string; name: string; dayZero: string | null }[]
    >`
      select realm, name, day_zero::text as "dayZero" from leagues order by realm, name
    `,
    history: [
      ...(await database<HistoryRow[]>`
        select item_id as "itemId", pair, day::text as day, rate, volume
        from item_history
        where realm = ${realm} and league = 'Covens'
      `),
    ].sort(byKey),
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

function detailsItemId(
  economy: Record<string, TypeEconomy>,
  url: string,
): string {
  const { searchParams } = new URL(url);
  return economy[searchParams.get("type") ?? ""].details[
    searchParams.get("id") ?? ""
  ].item.id;
}

function detailsUrls(requests: readonly { url: string }[]): string[] {
  return requests
    .map(({ url }) => url)
    .filter((url) => new URL(url).pathname.endsWith("/details"));
}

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
  const cut: Interruption = {
    matches: (url) =>
      url.pathname.endsWith("/details") &&
      url.searchParams.get("type") === cutType &&
      url.searchParams.get("id") === cutDetailsId,
    status: 404,
    times: 1,
  };
  const itemOf = (url: string) => detailsItemId(economy, url);
  const storedItemIds = async () =>
    new Set(
      (
        await localDatabase()<{ itemId: string }[]>`
          select distinct item_id as "itemId" from item_history where realm = ${realm} and league = 'Covens'
        `
      ).map(({ itemId }) => itemId),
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
  const storedBeforeCut = await storedItemIds();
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

  const stored = await localDatabase()<HistoryRow[]>`
    select item_id as "itemId", pair, day::text as day, rate, volume
    from item_history
    where realm = ${realm} and league = 'Covens'
  `;
  expect([...stored].sort(byKey)).toEqual(
    servedHistory(economy, types).sort(byKey),
  );
});

test("answers per league how many listed items have their history stored out of the items found and when that history last changed: at the last item a cut run stored, every item once resumed, and unchanged through a refresh answered 304", async () => {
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
  const cut: Interruption = {
    matches: (url) =>
      url.pathname.endsWith("/details") &&
      url.searchParams.get("type") === cutType &&
      url.searchParams.get("id") === cutDetailsId,
    status: 404,
    times: 1,
  };
  const listedIn = (requests: readonly { url: string }[]) =>
    new Set(
      requests
        .map(({ url }) => new URL(url))
        .filter(({ pathname }) => pathname.endsWith("/overview"))
        .flatMap(({ searchParams }) => {
          const { overview } = economy[searchParams.get("type") ?? ""];
          return [...overview.items, ...overview.core.items].map(
            ({ id }) => id,
          );
        }),
    );
  const lastUpdatedAt = (progress: readonly LeagueProgress[]) => {
    const [{ lastUpdated }] = progress;
    return lastUpdated.kind === "at" ? lastUpdated.at.getTime() : Number.NaN;
  };
  const covens = { realm, name: "Covens" };

  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: [cut],
    etags: true,
  });
  const run = async (fetch: typeof poeNinja.fetch) => {
    const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
    try {
      await syncRealms({ realms: [realm], fetch, clock, store });
    } finally {
      await store.close();
    }
  };
  const reader = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const firstRunStart = clock.now();
    await expect(run(poeNinja.fetch)).rejects.toThrow(PoeNinjaError);
    const firstRun = [...poeNinja.requests];
    const cutRequest = firstRun.find(({ url }) => cut.matches(new URL(url)));
    const storedBeforeCut = new Set(
      detailsUrls(firstRun.filter((request) => request !== cutRequest)).map(
        (url) => detailsItemId(economy, url),
      ),
    );
    const listedBeforeCut = listedIn(firstRun);
    expect(storedBeforeCut.size).toBeGreaterThan(0);
    expect(storedBeforeCut.size).toBeLessThan(listedBeforeCut.size);

    const afterCut = await reader.leagueProgress({ realm });
    expect(afterCut).toEqual([
      {
        league: covens,
        standing: "current",
        items: { synced: storedBeforeCut.size, found: listedBeforeCut.size },
        lastUpdated: { kind: "at", at: expect.any(Date) },
      },
    ]);
    expect(lastUpdatedAt(afterCut)).toBeGreaterThanOrEqual(firstRunStart);
    expect(lastUpdatedAt(afterCut)).toBeLessThanOrEqual(
      cutRequest?.startedAt ?? Number.NaN,
    );

    await run(poeNinja.fetch);
    const servedItemIds = new Set(
      servedHistory(economy, types).map(({ itemId }) => itemId),
    );
    const resumed = await reader.leagueProgress({ realm });
    expect(resumed).toEqual([
      {
        league: covens,
        standing: "current",
        items: { synced: servedItemIds.size, found: servedItemIds.size },
        lastUpdated: { kind: "at", at: expect.any(Date) },
      },
    ]);
    expect(lastUpdatedAt(resumed)).toBeGreaterThan(lastUpdatedAt(afterCut));
    expect(lastUpdatedAt(resumed)).toBeLessThanOrEqual(clock.now());

    const refreshStart = poeNinja.requests.length;
    let duringRefresh: readonly LeagueProgress[] | undefined;
    const observingFetch: typeof poeNinja.fetch = async (input, init) => {
      const url = new URL(input.toString());
      if (
        duringRefresh === undefined &&
        url.pathname.endsWith("/overview") &&
        url.searchParams.get("type") === types[1]
      ) {
        duringRefresh = await reader.leagueProgress({ realm });
      }
      return poeNinja.fetch(input, init);
    };
    await clock.sleep(REFRESH_INTERVAL_MS);
    await run(observingFetch);
    const refreshRequests = poeNinja.requests.slice(refreshStart);
    expect(refreshRequests.length).toBeGreaterThan(0);
    expect(
      refreshRequests.map(({ url, ifNoneMatch }) => ({ url, ifNoneMatch })),
    ).toEqual(
      refreshRequests.map(({ url }) => ({ url, ifNoneMatch: etagFor(url) })),
    );
    expect(clock.now()).toBeGreaterThan(lastUpdatedAt(resumed));

    expect(duringRefresh).toEqual(resumed);
    expect(await reader.leagueProgress({ realm })).toEqual(resumed);
  } finally {
    await reader.close();
  }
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
  const { core } = economy.Currency.overview;
  const coreSecondaryDetailsId = core.items.find(
    ({ id }) => id === core.secondary,
  )?.detailsId;
  const cut: Interruption = {
    matches: (url) =>
      url.pathname.endsWith("/details") &&
      url.searchParams.get("type") === "Currency" &&
      url.searchParams.get("id") === coreSecondaryDetailsId,
    status: 404,
    times: 1,
  };
  const storedLeagues = () =>
    localDatabase()<{ realm: string; name: string; dayZero: string | null }[]>`
      select realm, name, day_zero::text as "dayZero" from leagues order by realm, name
    `;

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
  expect(await storedLeagues()).toEqual([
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

  expect(await storedLeagues()).toEqual([
    { realm, name: "Covens", dayZero: "2026-11-20" },
  ]);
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
    [
      ...(await localDatabase()<HistoryRow[]>`
        select item_id as "itemId", pair, day::text as day, rate, volume
        from item_history
        where realm = ${realm} and league = ${ended}
      `),
    ].sort(byKey);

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
    servedHistory(capturedEconomy, types).sort(byKey),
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
    [
      ...(await localDatabase()<HistoryRow[]>`
        select item_id as "itemId", pair, day::text as day, rate, volume
        from item_history
        where realm = ${realm} and league = ${current}
      `),
    ].sort(byKey);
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
  expect(first.history).toEqual(servedHistory(firstEconomy, types).sort(byKey));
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
    servedHistory(refreshedEconomy, types).sort(byKey),
  );
});
