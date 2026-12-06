// @vitest-environment node
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import type { RankingQuery } from "@/lib/ranking/contract";
import { leagueDay } from "@/lib/economy/types";
import {
  defaultLeagues,
  readSelection,
  selectionHref,
  type AddressParams,
  type RankingSelection,
  type SelectionChange,
} from "@/lib/ranking/selection";
import { readRanking } from "@/lib/ranking/ranking";
import { syncRealms } from "@/lib/sync/sync-realms";
import { connectReader, connectStore } from "@/lib/store/league-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";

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
        Covens: leagueEconomy(realm, REALM_TYPES[realm], { days: 4 }),
        Mirage: leagueEconomy(realm, REALM_TYPES[realm], { days: 4 }),
      },
    },
  };

  const clock = fakeClock();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({
      realms: [realm],
      fetch: fakePoeNinjaFetch({ scenario, clock }).fetch,
      clock,
      store,
    });
    const states = await store.leagueStates({ realm });
    for (const name of ["Covens", "Mirage"]) {
      const stored = states.find(({ league }) => league.name === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored`);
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

describe("takes as the default Leagues the current League without the Realm's hardcore marker and the ended League without the marker with the latest Day 0", () => {
  test.each([
    {
      realm: "poe1" as const,
      current: { softcore: "Keepers", hardcore: "Hardcore Keepers" },
      ended: {
        latest: "Mercenaries",
        older: "Affliction",
        hardcore: "Hardcore Mercenaries",
      },
    },
    {
      realm: "poe2" as const,
      current: { softcore: "Runes of Aldur", hardcore: "HC Runes of Aldur" },
      ended: {
        latest: "Rise of the Abyssal",
        older: "Dawn of the Hunt",
        hardcore: "HC Rise of the Abyssal",
      },
    },
  ])("in $realm", async ({ realm, current, ended }) => {
    const firstDays: Record<string, string> = {
      [current.softcore]: "2026-11-20",
      [current.hardcore]: "2026-11-20",
      [ended.latest]: "2026-06-01",
      [ended.older]: "2026-01-10",
      [ended.hardcore]: "2026-07-15",
    };
    const economies = Object.fromEntries(
      Object.entries(firstDays).map(([name, firstDay]) => [
        name,
        leagueEconomy(realm, REALM_TYPES[realm], { firstDay }),
      ]),
    );
    const scenario: PoeNinjaScenario = {
      [realm]: {
        indexState: {
          economyLeagues: [
            indexStateLeague(realm, current.hardcore),
            indexStateLeague(realm, current.softcore),
          ],
          oldEconomyLeagues: [ended.hardcore, ended.older, ended.latest].map(
            (name) => indexStateLeague(realm, name),
          ),
          buildLeagues: [],
        },
        economies,
      },
    };

    const clock = fakeClock();
    const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
    try {
      await syncRealms({
        realms: [realm],
        fetch: fakePoeNinjaFetch({ scenario, clock }).fetch,
        clock,
        store,
      });
      const reports = await store.leagueReports({ realm });
      for (const [name, firstDay] of Object.entries(firstDays)) {
        const stored = reports.find(({ league }) => league.name === name);
        if (stored === undefined)
          throw new Error(`expected ${name} to be stored`);
        expect(stored.start).toMatchObject({
          kind: "known",
          dayZero: firstDay,
        });
      }

      expect(defaultLeagues({ realm, reports })).toEqual({
        kind: "some",
        rankBy: current.softcore,
        others: [ended.latest],
      });
    } finally {
      await store.close();
    }
  });
});

test('lists a Realm\'s Leagues in a "Current" group and an "Ended" group, each hardcore challenge League as its own entry', async () => {
  const realm: Realm = "poe1";
  const firstDays: Record<string, string> = {
    Keepers: "2026-11-20",
    "Hardcore Keepers": "2026-11-20",
    Mercenaries: "2026-06-01",
    "Hardcore Mercenaries": "2026-06-01",
    Settlers: "2025-08-01",
    Affliction: "2026-01-10",
  };
  const economies = Object.fromEntries(
    Object.entries(firstDays).map(([name, firstDay]) => [
      name,
      leagueEconomy(realm, REALM_TYPES[realm], { firstDay }),
    ]),
  );
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [
          indexStateLeague(realm, "Hardcore Keepers"),
          indexStateLeague(realm, "Keepers"),
        ],
        oldEconomyLeagues: [
          "Affliction",
          "Hardcore Mercenaries",
          "Settlers",
          "Mercenaries",
        ].map((name) => indexStateLeague(realm, name)),
        buildLeagues: [],
      },
      economies,
    },
  };

  const clock = fakeClock();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({
      realms: [realm],
      fetch: fakePoeNinjaFetch({ scenario, clock }).fetch,
      clock,
      store,
    });
    const reports = await store.leagueReports({ realm });
    for (const [name, firstDay] of Object.entries(firstDays)) {
      const stored = reports.find(({ league }) => league.name === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored`);
      expect(stored.start).toMatchObject({ kind: "known", dayZero: firstDay });
    }

    const { leagues } = await readSelection({ reader, params: {} });

    expect(leagues).toEqual({
      current: [
        { name: "Keepers", checked: true },
        { name: "Hardcore Keepers", checked: false },
      ],
      ended: [
        { name: "Mercenaries", checked: true },
        { name: "Hardcore Mercenaries", checked: false },
        { name: "Affliction", checked: false },
        { name: "Settlers", checked: false },
      ],
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

function addressParams(href: string): AddressParams {
  const search = new URLSearchParams(href.slice(href.indexOf("?") + 1));
  const params: Record<string, string | readonly string[]> = {};
  for (const key of new Set(search.keys())) {
    const values = search.getAll(key);
    params[key] = values.length === 1 ? values[0] : values;
  }
  return params;
}

function withOthersAsSet(query: RankingQuery): RankingQuery {
  if (query.leagues.kind === "none") return query;
  return {
    ...query,
    leagues: { ...query.leagues, others: [...query.leagues.others].sort() },
  };
}

test('reopens the same Realm, Base currency, type, Leagues, "Rank by" League and League day N from the address written for a selection', async () => {
  const realm: Realm = "poe1";
  const firstDays: Record<string, string> = {
    Covens: "2026-11-20",
    Mirage: "2026-06-01",
    Affliction: "2026-01-10",
  };
  const economies = Object.fromEntries(
    Object.entries(firstDays).map(([name, firstDay]) => [
      name,
      leagueEconomy(realm, REALM_TYPES[realm], { firstDay, days: 10 }),
    ]),
  );
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [
          indexStateLeague(realm, "Affliction"),
          indexStateLeague(realm, "Mirage"),
        ],
        buildLeagues: [],
      },
      economies,
    },
  };

  const clock = fakeClock();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({
      realms: [realm],
      fetch: fakePoeNinjaFetch({ scenario, clock }).fetch,
      clock,
      store,
    });
    const reports = await store.leagueReports({ realm });
    for (const [name, firstDay] of Object.entries(firstDays)) {
      const stored = reports.find(({ league }) => league.name === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored`);
      expect(stored.start).toMatchObject({ kind: "known", dayZero: firstDay });
    }

    const reopen = async (
      selection: RankingSelection,
      change: SelectionChange,
    ): Promise<RankingSelection> =>
      readSelection({
        reader,
        params: addressParams(selectionHref({ selection, change })),
      });

    let selection = await readSelection({ reader, params: {} });
    const unselected = [
      ...selection.leagues.current,
      ...selection.leagues.ended,
    ].find(({ checked }) => !checked);
    if (unselected === undefined)
      throw new Error("expected a League left out of the default selection");
    if (selection.query.leagues.kind === "none")
      throw new Error("expected default Leagues to be selected");
    const { rankBy: defaultRankBy, others: defaultOthers } =
      selection.query.leagues;

    const steps: readonly {
      change: SelectionChange;
      applied: Partial<RankingQuery>;
    }[] = [
      { change: { kind: "base", base: "chaos" }, applied: { base: "chaos" } },
      {
        change: { kind: "type", type: "Essence" },
        applied: { type: "Essence" },
      },
      {
        change: { kind: "check", league: unselected.name },
        applied: {
          leagues: {
            kind: "some",
            rankBy: defaultRankBy,
            others: [...defaultOthers, unselected.name],
          },
        },
      },
      {
        change: { kind: "rank-by", league: unselected.name },
        applied: {
          leagues: {
            kind: "some",
            rankBy: unselected.name,
            others: [...defaultOthers, defaultRankBy],
          },
        },
      },
      {
        change: { kind: "up-to", day: leagueDay(7) },
        applied: { upTo: leagueDay(7) },
      },
      {
        change: { kind: "low-volume", lowVolume: "shown" },
        applied: { lowVolume: "shown" },
      },
    ];
    for (const { change, applied } of steps) {
      const previous = selection.query;
      selection = await reopen(selection, change);
      expect(withOthersAsSet(selection.query), change.kind).toEqual(
        withOthersAsSet({ ...previous, ...applied }),
      );
    }
  } finally {
    await reader.close();
    await store.close();
  }
});

async function syncBothRealms(
  store: ReturnType<typeof connectStore>,
): Promise<void> {
  const realmLeagues = {
    poe1: { current: ["Covens"], ended: ["Affliction", "Mirage"] },
    poe2: {
      current: ["HC Runes of Aldur", "Runes of Aldur"],
      ended: ["Dawn of the Hunt", "Rise of the Abyssal"],
    },
  } as const;
  const firstDays: Record<Realm, Record<string, string>> = {
    poe1: {
      Covens: "2026-11-20",
      Mirage: "2026-06-01",
      Affliction: "2026-01-10",
    },
    poe2: {
      "Runes of Aldur": "2026-11-20",
      "HC Runes of Aldur": "2026-11-20",
      "Rise of the Abyssal": "2026-06-01",
      "Dawn of the Hunt": "2026-01-10",
    },
  };
  const realms: readonly Realm[] = ["poe1", "poe2"];
  const scenario: PoeNinjaScenario = Object.fromEntries(
    realms.map((realm) => [
      realm,
      {
        indexState: {
          economyLeagues: realmLeagues[realm].current.map((name) =>
            indexStateLeague(realm, name),
          ),
          oldEconomyLeagues: realmLeagues[realm].ended.map((name) =>
            indexStateLeague(realm, name),
          ),
          buildLeagues: [],
        },
        economies: Object.fromEntries(
          Object.entries(firstDays[realm]).map(([name, firstDay]) => [
            name,
            leagueEconomy(realm, REALM_TYPES[realm], { firstDay }),
          ]),
        ),
      },
    ]),
  );

  const clock = fakeClock();
  await syncRealms({
    realms: [...realms],
    fetch: fakePoeNinjaFetch({ scenario, clock }).fetch,
    clock,
    store,
  });
  for (const realm of realms) {
    const reports = await store.leagueReports({ realm });
    for (const [name, firstDay] of Object.entries(firstDays[realm])) {
      const stored = reports.find(({ league }) => league.name === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored in ${realm}`);
      expect(stored.start).toMatchObject({ kind: "known", dayZero: firstDay });
    }
  }
}

test("resets the Leagues on a Realm switch to that Realm's current League plus its previous ended one, ranked by the current one, and keeps the type when the Realm offers it", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);

    const reopen = async (
      selection: RankingSelection,
      change: SelectionChange,
    ): Promise<RankingSelection> =>
      readSelection({
        reader,
        params: addressParams(selectionHref({ selection, change })),
      });

    let selection = await readSelection({ reader, params: {} });
    const unselected = [
      ...selection.leagues.current,
      ...selection.leagues.ended,
    ].find(({ checked }) => !checked);
    if (unselected === undefined)
      throw new Error(
        "expected a PoE 1 League left out of the default selection",
      );
    selection = await reopen(selection, {
      kind: "check",
      league: unselected.name,
    });
    selection = await reopen(selection, {
      kind: "rank-by",
      league: unselected.name,
    });
    expect(selection.query).toMatchObject({
      realm: "poe1",
      type: "Currency",
      leagues: { rankBy: unselected.name },
    });

    const switched = await reopen(selection, { kind: "realm", realm: "poe2" });

    expect({
      realm: switched.query.realm,
      type: switched.query.type,
      leagues: switched.query.leagues,
    }).toEqual({
      realm: "poe2",
      type: "Currency",
      leagues: {
        kind: "some",
        rankBy: "Runes of Aldur",
        others: ["Rise of the Abyssal"],
      },
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("takes the Realm's first type on a Realm switch when the Realm does not offer the selected type", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);

    const reopen = async (
      selection: RankingSelection,
      change: SelectionChange,
    ): Promise<RankingSelection> =>
      readSelection({
        reader,
        params: addressParams(selectionHref({ selection, change })),
      });

    const essence = await reopen(await readSelection({ reader, params: {} }), {
      kind: "type",
      type: "Essence",
    });
    expect(essence.query).toMatchObject({ realm: "poe1", type: "Essence" });

    const switched = await reopen(essence, { kind: "realm", realm: "poe2" });

    expect({ realm: switched.query.realm, type: switched.query.type }).toEqual({
      realm: "poe2",
      type: "Currency",
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test('bounds "Up to day" from League day 1 to the last League day of the longest selected League', async () => {
  const realm: Realm = "poe1";
  const histories: Record<string, { firstDay: string; days: number }> = {
    Covens: { firstDay: "2026-11-20", days: 6 },
    Mirage: { firstDay: "2026-06-01", days: 12 },
    Affliction: { firstDay: "2026-01-10", days: 20 },
  };
  const economies = Object.fromEntries(
    Object.entries(histories).map(([name, history]) => [
      name,
      leagueEconomy(realm, REALM_TYPES[realm], history),
    ]),
  );
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [
          indexStateLeague(realm, "Affliction"),
          indexStateLeague(realm, "Mirage"),
        ],
        buildLeagues: [],
      },
      economies,
    },
  };

  const clock = fakeClock();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncRealms({
      realms: [realm],
      fetch: fakePoeNinjaFetch({ scenario, clock }).fetch,
      clock,
      store,
    });
    const reports = await store.leagueReports({ realm });
    for (const [name, { firstDay }] of Object.entries(histories)) {
      const stored = reports.find(({ league }) => league.name === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored`);
      expect(stored.start).toMatchObject({ kind: "known", dayZero: firstDay });
    }

    const selection = await readSelection({ reader, params: {} });
    expect(selection.query.leagues).toEqual({
      kind: "some",
      rankBy: "Covens",
      others: ["Mirage"],
    });

    expect(selection.upToRange).toEqual({
      first: leagueDay(1),
      last: leagueDay(11),
    });

    const beyond = await readSelection({ reader, params: { upTo: "40" } });

    expect(beyond.query.upTo).toBe(leagueDay(11));
  } finally {
    await reader.close();
    await store.close();
  }
});

test('moves "Rank by" to the first League still selected, in listing order, when the "Rank by" League is unchecked', async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);

    const selection = await readSelection({
      reader,
      params: {
        realm: "poe1",
        league: ["Covens", "Affliction", "Mirage"],
        rankBy: "Covens",
      },
    });
    expect(selection.query.leagues).toEqual({
      kind: "some",
      rankBy: "Covens",
      others: ["Affliction", "Mirage"],
    });
    expect(selection.leagues.ended.map(({ name }) => name)).toEqual([
      "Mirage",
      "Affliction",
    ]);
    if (selection.query.leagues.kind !== "some")
      throw new Error("expected Leagues to be selected");

    const unchecked = await readSelection({
      reader,
      params: addressParams(
        selectionHref({
          selection,
          change: { kind: "uncheck", league: selection.query.leagues.rankBy },
        }),
      ),
    });

    expect(unchecked.query.leagues).toEqual({
      kind: "some",
      rankBy: "Mirage",
      others: ["Affliction"],
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("selects no League once the last selected League is unchecked, so the ranking answers that nothing is selected", async () => {
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await syncBothRealms(store);

    const selection = await readSelection({
      reader,
      params: { realm: "poe1", league: "Mirage", rankBy: "Mirage" },
    });
    expect(selection.query.leagues).toEqual({
      kind: "some",
      rankBy: "Mirage",
      others: [],
    });
    if (selection.query.leagues.kind !== "some")
      throw new Error("expected a League to be selected");

    const unchecked = await readSelection({
      reader,
      params: addressParams(
        selectionHref({
          selection,
          change: { kind: "uncheck", league: selection.query.leagues.rankBy },
        }),
      ),
    });

    expect(unchecked.query.leagues).toEqual({ kind: "none" });
    expect(await readRanking({ reader, query: unchecked.query })).toEqual({
      kind: "nothing-selected",
    });
  } finally {
    await reader.close();
    await store.close();
  }
});
