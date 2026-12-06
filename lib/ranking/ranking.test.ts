// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay, volume } from "@/lib/economy/types";
import { readRanking } from "@/lib/ranking/ranking";
import { syncRealms } from "@/lib/sync/sync-realms";
import { connectReader } from "@/lib/store/league-reader";
import { connectStore } from "@/lib/store/league-store";
import {
  currencyEconomy,
  indexStateLeague,
  leagueEconomy,
  typeEconomy,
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
        Dawn: {
          ...economy,
          [type]: {
            overview: { ...runes.overview, lines: [], items: [] },
            details: {},
          },
        },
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
    const dawn = (await store.leagueStates({ realm })).find(
      ({ league }) => league.name === "Dawn",
    );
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

    expect(answer).toEqual({
      kind: "none-synced",
      league: "Dawn",
      type: "Runes",
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("splits the type's items into Risers and Fallers by Change over the Window, an item at a Change of exactly 0 last among the Risers", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            extraItems: [
              { id: "runes-flat", name: "Flat Rune", detailsId: "flat-rune" },
              {
                id: "runes-dip",
                name: "Dipping Rune",
                detailsId: "dipping-rune",
              },
              {
                id: "runes-slump",
                name: "Slumping Rune",
                detailsId: "slumping-rune",
              },
            ],
            dailyRatesByItem: {
              "runes-first": [1, 1.1, 1.2],
              "runes-second": [1, 1, 1.5],
              "runes-flat": [2, 2.5, 2],
              "runes-dip": [1, 1, 0.9],
              "runes-slump": [1, 0.8, 0.5],
            },
          }),
        },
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
    const dawn = (await store.leagueStates({ realm })).find(
      ({ league }) => league.name === "Dawn",
    );
    if (dawn === undefined) throw new Error("expected Dawn to be stored");

    const answer = await readRanking({
      reader,
      query: {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn.league.name, others: [] },
        upTo: leagueDay(2),
        lowVolume: "shown",
        volumeFloor: volume(0),
      },
    });

    expect(answer.kind).toBe("ranked");
    if (answer.kind !== "ranked") return;
    const tables = {
      risers: answer.risers.map(({ item, rank }) => ({
        itemId: item.itemId,
        rank,
      })),
      fallers: answer.fallers.map(({ item, rank }) => ({
        itemId: item.itemId,
        rank,
      })),
    };
    expect(tables).toEqual({
      risers: [
        { itemId: "runes-second", rank: 1 },
        { itemId: "runes-first", rank: 2 },
        { itemId: "runes-flat", rank: 3 },
      ],
      fallers: [
        { itemId: "runes-slump", rank: 1 },
        { itemId: "runes-dip", rank: 2 },
      ],
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("answers an item's Change as its rate on League day N over its rate at its first data point in the Window, minus one, in the Base currency", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm], { days: 5 }),
          ...typeEconomy(realm, type, {
            days: 5,
            dailyRatesByItem: {
              "runes-first": [1, 2, 4, 3, 10],
              "runes-second": [0.5, 0.4, 0.8, 0.7, 0.2],
            },
          }),
        },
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
    const dawn = (await store.leagueStates({ realm })).find(
      ({ league }) => league.name === "Dawn",
    );
    if (dawn === undefined) throw new Error("expected Dawn to be stored");

    const answer = await readRanking({
      reader,
      query: {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn.league.name, others: [] },
        upTo: leagueDay(3),
        lowVolume: "shown",
        volumeFloor: volume(0),
      },
    });

    expect(answer.kind).toBe("ranked");
    if (answer.kind !== "ranked") return;
    const changeOf = (itemId: string) =>
      [...answer.risers, ...answer.fallers].find(
        ({ item }) => item.itemId === itemId,
      )?.change;
    expect(changeOf("runes-first")).toBeCloseTo(2);
    expect(changeOf("runes-second")).toBeCloseTo(0.4);
  } finally {
    await reader.close();
    await store.close();
  }
});

test("converts every rate to the Base currency through the Pivot currency with same-day rates, never through a direct pair the item holds with the Base currency", async () => {
  const realm: Realm = "poe1";
  const type = "Fossil";
  const divineInChaos = [100, 150, 200];
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm], {
            dailyRatesByItem: { divine: divineInChaos },
          }),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: {
              divine: divineInChaos,
              "fossil-first": {
                byPair: { chaos: [10, 30, 40], divine: [0.5, 0.6, 0.7] },
              },
            },
          }),
        },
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
    const dawn = (await store.leagueStates({ realm })).find(
      ({ league }) => league.name === "Dawn",
    );
    if (dawn === undefined) throw new Error("expected Dawn to be stored");

    const answer = await readRanking({
      reader,
      query: {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn.league.name, others: [] },
        upTo: leagueDay(2),
        lowVolume: "shown",
        volumeFloor: volume(0),
      },
    });

    expect(answer.kind).toBe("ranked");
    if (answer.kind !== "ranked") return;
    const row = [...answer.risers, ...answer.fallers].find(
      ({ item }) => item.itemId === "fossil-first",
    );
    expect({
      change: row?.change,
      series: row?.series.map((point) =>
        point.kind === "rate" ? point.rate : point.kind,
      ),
    }).toEqual({
      change: expect.closeTo(1),
      series: [expect.closeTo(0.1), expect.closeTo(0.2), expect.closeTo(0.2)],
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("leaves items under the Volume floor out of both tables by default, and with low volume shown places them at their rank, flagged low volume", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const busy = [10, 10, 10];
  const thin = [1, 1, 1];
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            extraItems: [
              {
                id: "runes-thin-up",
                name: "Thin Rising Rune",
                detailsId: "thin-rising-rune",
              },
              {
                id: "runes-at-floor",
                name: "Floor Rune",
                detailsId: "floor-rune",
              },
              {
                id: "runes-dip",
                name: "Dipping Rune",
                detailsId: "dipping-rune",
              },
              {
                id: "runes-slump",
                name: "Slumping Rune",
                detailsId: "slumping-rune",
              },
              {
                id: "runes-thin-down",
                name: "Thin Falling Rune",
                detailsId: "thin-falling-rune",
              },
            ],
            dailyRatesByItem: {
              "runes-first": { rates: [1, 1, 1.5], volumes: busy },
              "runes-thin-up": { rates: [1, 1, 1.3], volumes: thin },
              "runes-at-floor": { rates: [1, 1, 1.2], volumes: [4, 5, 6] },
              "runes-second": { rates: [1, 1, 1.1], volumes: busy },
              "runes-dip": { rates: [1, 1, 0.9], volumes: busy },
              "runes-slump": { rates: [1, 1, 0.8], volumes: busy },
              "runes-thin-down": { rates: [1, 1, 0.6], volumes: thin },
            },
          }),
        },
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
    const dawn = (await store.leagueStates({ realm })).find(
      ({ league }) => league.name === "Dawn",
    );
    if (dawn === undefined) throw new Error("expected Dawn to be stored");

    const tablesWith = async (lowVolume: "hidden" | "shown") => {
      const answer = await readRanking({
        reader,
        query: {
          realm,
          base: "divine",
          type,
          leagues: { kind: "some", rankBy: dawn.league.name, others: [] },
          upTo: leagueDay(2),
          lowVolume,
          volumeFloor: volume(5),
        },
      });
      if (answer.kind !== "ranked") return answer;
      return {
        risers: answer.risers.map(({ item, rank, mark }) => ({
          itemId: item.itemId,
          rank,
          mark: mark.kind,
        })),
        fallers: answer.fallers.map(({ item, rank, mark }) => ({
          itemId: item.itemId,
          rank,
          mark: mark.kind,
        })),
      };
    };

    expect({
      hidden: await tablesWith("hidden"),
      shown: await tablesWith("shown"),
    }).toEqual({
      hidden: {
        risers: [
          { itemId: "runes-first", rank: 1, mark: "normal" },
          { itemId: "runes-at-floor", rank: 2, mark: "normal" },
          { itemId: "runes-second", rank: 3, mark: "normal" },
        ],
        fallers: [
          { itemId: "runes-slump", rank: 1, mark: "normal" },
          { itemId: "runes-dip", rank: 2, mark: "normal" },
        ],
      },
      shown: {
        risers: [
          { itemId: "runes-first", rank: 1, mark: "normal" },
          { itemId: "runes-thin-up", rank: 2, mark: "low" },
          { itemId: "runes-at-floor", rank: 3, mark: "normal" },
          { itemId: "runes-second", rank: 4, mark: "normal" },
        ],
        fallers: [
          { itemId: "runes-thin-down", rank: 1, mark: "low" },
          { itemId: "runes-slump", rank: 2, mark: "normal" },
          { itemId: "runes-dip", rank: 3, mark: "normal" },
        ],
      },
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("starts a late item's Change and sparkline at its first data point, answering the League days before it as no data, and carries its first League day", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm], { days: 5 }),
          ...typeEconomy(realm, type, {
            days: 5,
            firstDayByItem: { "runes-second": "2026-11-22" },
            dailyRatesByItem: {
              "runes-first": [1, 1, 1, 1, 2],
              "runes-second": [2, 3, 5],
            },
          }),
        },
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
    const dawn = (await store.leagueStates({ realm })).find(
      ({ league }) => league.name === "Dawn",
    );
    if (dawn === undefined) throw new Error("expected Dawn to be stored");

    const answer = await readRanking({
      reader,
      query: {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn.league.name, others: [] },
        upTo: leagueDay(4),
        lowVolume: "shown",
        volumeFloor: volume(0),
      },
    });

    expect(answer.kind).toBe("ranked");
    if (answer.kind !== "ranked") return;
    const rowOf = (itemId: string) => {
      const row = [...answer.risers, ...answer.fallers].find(
        ({ item }) => item.itemId === itemId,
      );
      return (
        row && { start: row.start, change: row.change, series: row.series }
      );
    };
    expect({
      late: rowOf("runes-second"),
      fromDayZero: rowOf("runes-first")?.start,
    }).toEqual({
      late: {
        start: { kind: "late", first: 2 },
        change: expect.closeTo(1.5),
        series: [
          { kind: "no-data", day: 0 },
          { kind: "no-data", day: 1 },
          { kind: "rate", day: 2, rate: expect.closeTo(2) },
          { kind: "rate", day: 3, rate: expect.closeTo(3) },
          { kind: "rate", day: 4, rate: expect.closeTo(5) },
        ],
      },
      fromDayZero: { kind: "day-zero" },
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("ranks a Rank by League with fewer League days than N on its last League day and reports it as day {last} of {N}, and as full when it reaches N", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm], { days: 3 }),
          ...typeEconomy(realm, type, {
            days: 3,
            dailyRatesByItem: {
              "runes-first": [1, 2, 4],
              "runes-second": [1, 1, 0.5],
            },
          }),
        },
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
    const dawn = (await store.leagueStates({ realm })).find(
      ({ league }) => league.name === "Dawn",
    );
    if (dawn === undefined) throw new Error("expected Dawn to be stored");

    const rankingUpTo = async (day: number) => {
      const answer = await readRanking({
        reader,
        query: {
          realm,
          base: "divine",
          type,
          leagues: { kind: "some", rankBy: dawn.league.name, others: [] },
          upTo: leagueDay(day),
          lowVolume: "shown",
          volumeFloor: volume(0),
        },
      });
      if (answer.kind !== "ranked") return answer;
      const changeOf = (itemId: string) =>
        [...answer.risers, ...answer.fallers].find(
          ({ item }) => item.itemId === itemId,
        )?.change;
      return {
        leagues: answer.leagues,
        changes: {
          first: changeOf("runes-first"),
          second: changeOf("runes-second"),
        },
      };
    };

    expect({
      young: await rankingUpTo(5),
      reached: await rankingUpTo(2),
    }).toEqual({
      young: {
        leagues: [
          { league: "Dawn", reach: { kind: "capped", last: 2, of: 5 } },
        ],
        changes: { first: expect.closeTo(3), second: expect.closeTo(-0.5) },
      },
      reached: {
        leagues: [{ league: "Dawn", reach: { kind: "full" } }],
        changes: { first: expect.closeTo(3), second: expect.closeTo(-0.5) },
      },
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("carries on each row one rank chip per other selected League, in their order, with the item's rank and table there, or not traded there", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const loneRune = {
    id: "runes-lone",
    name: "Lone Rune",
    detailsId: "lone-rune",
  };
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [
          indexStateLeague(realm, "Ember"),
          indexStateLeague(realm, "Frost"),
        ],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            extraItems: [loneRune],
            dailyRatesByItem: {
              "runes-first": [1, 1, 2],
              "runes-second": [1, 1, 0.5],
              "runes-lone": [1, 1, 1.5],
            },
          }),
        },
        Ember: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: {
              "runes-first": [1, 1, 0.5],
              "runes-second": [1, 1, 3],
            },
          }),
        },
        Frost: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            extraItems: [loneRune],
            dailyRatesByItem: {
              "runes-first": [1, 1, 1.2],
              "runes-second": [1, 1, 1.5],
              "runes-lone": [1, 1, 0.9],
            },
          }),
        },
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
    const leagues = (await store.leagueStates({ realm })).map(
      ({ league }) => league.name,
    );
    expect(leagues).toEqual(expect.arrayContaining(["Dawn", "Ember", "Frost"]));
    const [dawn, ember, frost] = ["Dawn", "Ember", "Frost"].map((name) => {
      const stored = leagues.find((league) => league === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored`);
      return stored;
    });
    if (dawn === undefined || ember === undefined || frost === undefined)
      throw new Error("expected three leagues");

    const answer = await readRanking({
      reader,
      query: {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn, others: [ember, frost] },
        upTo: leagueDay(2),
        lowVolume: "shown",
        volumeFloor: volume(0),
      },
    });

    expect(answer.kind).toBe("ranked");
    if (answer.kind !== "ranked") return;
    const chipsOf = (itemId: string) =>
      [...answer.risers, ...answer.fallers].find(
        ({ item }) => item.itemId === itemId,
      )?.chips;
    expect({
      first: chipsOf("runes-first"),
      second: chipsOf("runes-second"),
      lone: chipsOf("runes-lone"),
    }).toEqual({
      first: [
        {
          kind: "ranked",
          league: "Ember",
          rank: 1,
          table: "fallers",
          mark: { kind: "normal" },
        },
        {
          kind: "ranked",
          league: "Frost",
          rank: 2,
          table: "risers",
          mark: { kind: "normal" },
        },
      ],
      second: [
        {
          kind: "ranked",
          league: "Ember",
          rank: 1,
          table: "risers",
          mark: { kind: "normal" },
        },
        {
          kind: "ranked",
          league: "Frost",
          rank: 1,
          table: "risers",
          mark: { kind: "normal" },
        },
      ],
      lone: [
        { kind: "not-traded", league: "Ember" },
        {
          kind: "ranked",
          league: "Frost",
          rank: 1,
          table: "fallers",
          mark: { kind: "normal" },
        },
      ],
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("answers a chip for a League where the item trades under the Volume floor, with low volume hidden, as under the floor there, apart from not traded there", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const busy = [10, 10, 10];
  const thin = [1, 1, 1];
  const loneRune = {
    id: "runes-lone",
    name: "Lone Rune",
    detailsId: "lone-rune",
  };
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [
          indexStateLeague(realm, "Ember"),
          indexStateLeague(realm, "Frost"),
        ],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            extraItems: [loneRune],
            dailyRatesByItem: {
              "runes-first": { rates: [1, 1, 2], volumes: busy },
              "runes-second": { rates: [1, 1, 0.5], volumes: busy },
              "runes-lone": { rates: [1, 1, 1.5], volumes: busy },
            },
          }),
        },
        Ember: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            extraItems: [loneRune],
            dailyRatesByItem: {
              "runes-first": { rates: [1, 1, 0.5], volumes: busy },
              "runes-second": { rates: [1, 1, 3], volumes: busy },
              "runes-lone": { rates: [1, 1, 1.5], volumes: thin },
            },
          }),
        },
        Frost: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: {
              "runes-first": { rates: [1, 1, 1.2], volumes: busy },
              "runes-second": { rates: [1, 1, 1.5], volumes: busy },
            },
          }),
        },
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
    const leagues = (await store.leagueStates({ realm })).map(
      ({ league }) => league.name,
    );
    const [dawn, ember, frost] = ["Dawn", "Ember", "Frost"].map((name) => {
      const stored = leagues.find((league) => league === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored`);
      return stored;
    });
    if (dawn === undefined || ember === undefined || frost === undefined)
      throw new Error("expected three leagues");

    const answer = await readRanking({
      reader,
      query: {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn, others: [ember, frost] },
        upTo: leagueDay(2),
        lowVolume: "hidden",
        volumeFloor: volume(5),
      },
    });

    expect(answer.kind).toBe("ranked");
    if (answer.kind !== "ranked") return;
    const lone = [...answer.risers, ...answer.fallers].find(
      ({ item }) => item.itemId === "runes-lone",
    );
    expect(lone?.chips).toEqual([
      { kind: "under-floor", league: "Ember" },
      { kind: "not-traded", league: "Frost" },
    ]);
  } finally {
    await reader.close();
    await store.close();
  }
});

test("reports another selected League with fewer League days than N as day {last} of {N}, and ranks the item there on that League's last League day for its chip", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [indexStateLeague(realm, "Ember")],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm], { days: 5 }),
          ...typeEconomy(realm, type, {
            days: 5,
            dailyRatesByItem: {
              "runes-first": [1, 1, 1, 1, 2],
              "runes-second": [1, 1, 1, 1, 0.5],
            },
          }),
        },
        Ember: {
          ...leagueEconomy(realm, REALM_TYPES[realm], { days: 3 }),
          ...typeEconomy(realm, type, {
            days: 3,
            dailyRatesByItem: {
              "runes-first": [1, 3, 0.5],
              "runes-second": [1, 0.5, 3],
            },
          }),
        },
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
    const leagues = (await store.leagueStates({ realm })).map(
      ({ league }) => league.name,
    );
    const [dawn, ember] = ["Dawn", "Ember"].map((name) => {
      const stored = leagues.find((league) => league === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored`);
      return stored;
    });
    if (dawn === undefined || ember === undefined)
      throw new Error("expected two leagues");

    const answer = await readRanking({
      reader,
      query: {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn, others: [ember] },
        upTo: leagueDay(4),
        lowVolume: "shown",
        volumeFloor: volume(0),
      },
    });

    expect(answer.kind).toBe("ranked");
    if (answer.kind !== "ranked") return;
    const chipsOf = (itemId: string) =>
      [...answer.risers, ...answer.fallers].find(
        ({ item }) => item.itemId === itemId,
      )?.chips;
    expect({
      leagues: answer.leagues,
      first: chipsOf("runes-first"),
      second: chipsOf("runes-second"),
    }).toEqual({
      leagues: [
        { league: "Dawn", reach: { kind: "full" } },
        { league: "Ember", reach: { kind: "capped", last: 2, of: 4 } },
      ],
      first: [
        {
          kind: "ranked",
          league: "Ember",
          rank: 1,
          table: "fallers",
          mark: { kind: "normal" },
        },
      ],
      second: [
        {
          kind: "ranked",
          league: "Ember",
          rank: 1,
          table: "risers",
          mark: { kind: "normal" },
        },
      ],
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("answers every Change, sparkline rate and table of a League in the Base currency the query names, so switching from Divine to Chaos recomputes them in chaos", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const chaosInDivine = [0.01, 0.02, 0.005];
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm], {
            dailyRatesByItem: { chaos: chaosInDivine },
          }),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: {
              chaos: chaosInDivine,
              "runes-first": [1, 1.5, 0.8],
              "runes-second": [1, 1.2, 1.5],
            },
          }),
        },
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
    const dawn = (await store.leagueStates({ realm })).find(
      ({ league }) => league.name === "Dawn",
    );
    if (dawn === undefined) throw new Error("expected Dawn to be stored");

    const tablesIn = async (base: "divine" | "chaos") => {
      const answer = await readRanking({
        reader,
        query: {
          realm,
          base,
          type,
          leagues: { kind: "some", rankBy: dawn.league.name, others: [] },
          upTo: leagueDay(2),
          lowVolume: "shown",
          volumeFloor: volume(0),
        },
      });
      if (answer.kind !== "ranked") return answer;
      const rowsOf = (rows: typeof answer.risers) =>
        rows.map(({ item, rank, change, series }) => ({
          itemId: item.itemId,
          rank,
          change,
          series: series.map((point) =>
            point.kind === "rate" ? point.rate : point.kind,
          ),
        }));
      return { risers: rowsOf(answer.risers), fallers: rowsOf(answer.fallers) };
    };

    expect({
      divine: await tablesIn("divine"),
      chaos: await tablesIn("chaos"),
    }).toEqual({
      divine: {
        risers: [
          {
            itemId: "runes-second",
            rank: 1,
            change: expect.closeTo(0.5),
            series: [
              expect.closeTo(1),
              expect.closeTo(1.2),
              expect.closeTo(1.5),
            ],
          },
        ],
        fallers: [
          {
            itemId: "runes-first",
            rank: 1,
            change: expect.closeTo(-0.2),
            series: [
              expect.closeTo(1),
              expect.closeTo(1.5),
              expect.closeTo(0.8),
            ],
          },
        ],
      },
      chaos: {
        risers: [
          {
            itemId: "runes-second",
            rank: 1,
            change: expect.closeTo(2),
            series: [
              expect.closeTo(100),
              expect.closeTo(60),
              expect.closeTo(300),
            ],
          },
          {
            itemId: "runes-first",
            rank: 2,
            change: expect.closeTo(0.6),
            series: [
              expect.closeTo(100),
              expect.closeTo(75),
              expect.closeTo(160),
            ],
          },
        ],
        fallers: [],
      },
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("answers that the Exalted Orb history is not synced for the Rank by League in place of its tables when Exalted is the Base currency and that PoE 1 League has not synced it", async () => {
  const realm: Realm = "poe1";
  const type = "Fossil";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Dawn: leagueEconomy(realm, REALM_TYPES[realm]) },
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
    const dawn = (await store.leagueStates({ realm })).find(
      ({ league }) => league.name === "Dawn",
    );
    if (dawn === undefined) throw new Error("expected Dawn to be stored");

    const answerIn = (base: "divine" | "exalted") =>
      readRanking({
        reader,
        query: {
          realm,
          base,
          type,
          leagues: { kind: "some", rankBy: dawn.league.name, others: [] },
          upTo: leagueDay(2),
          lowVolume: "shown",
          volumeFloor: volume(0),
        },
      });
    const inDivine = await answerIn("divine");
    const rankedInDivine =
      inDivine.kind === "ranked"
        ? [...inDivine.risers, ...inDivine.fallers]
            .map(({ item }) => item.itemId)
            .sort()
        : inDivine;

    expect({
      divine: rankedInDivine,
      exalted: await answerIn("exalted"),
    }).toEqual({
      divine: ["fossil-first", "fossil-second"],
      exalted: { kind: "base-unsynced", league: "Dawn", base: "exalted" },
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("answers that the Exalted Orb history is not synced for another selected PoE 1 League on its reach and on every chip for it, while the Rank by League is ranked", async () => {
  const realm: Realm = "poe1";
  const type = "Fossil";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [indexStateLeague(realm, "Ember")],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...currencyEconomy(realm, {
            extraItems: [
              { id: "exalted", name: "Exalted Orb", detailsId: "exalted-orb" },
            ],
          }),
        },
        Ember: leagueEconomy(realm, REALM_TYPES[realm]),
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
    const leagues = (await store.leagueStates({ realm })).map(
      ({ league }) => league.name,
    );
    const [dawn, ember] = ["Dawn", "Ember"].map((name) => {
      const stored = leagues.find((league) => league === name);
      if (stored === undefined)
        throw new Error(`expected ${name} to be stored`);
      return stored;
    });
    if (dawn === undefined || ember === undefined)
      throw new Error("expected two leagues");

    const answer = await readRanking({
      reader,
      query: {
        realm,
        base: "exalted",
        type,
        leagues: { kind: "some", rankBy: dawn, others: [ember] },
        upTo: leagueDay(2),
        lowVolume: "shown",
        volumeFloor: volume(0),
      },
    });

    expect(answer.kind).toBe("ranked");
    if (answer.kind !== "ranked") return;
    expect({
      leagues: answer.leagues,
      rows: [...answer.risers, ...answer.fallers]
        .map(({ item, chips }) => ({ itemId: item.itemId, chips }))
        .sort((left, right) => left.itemId.localeCompare(right.itemId)),
    }).toEqual({
      leagues: [
        { league: "Dawn", reach: { kind: "full" } },
        { league: "Ember", reach: { kind: "base-unsynced" } },
      ],
      rows: [
        {
          itemId: "fossil-first",
          chips: [{ kind: "base-unsynced", league: "Ember" }],
        },
        {
          itemId: "fossil-second",
          chips: [{ kind: "base-unsynced", league: "Ember" }],
        },
      ],
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("carries on each ranked row the item's poe.ninja image path, so the screen can draw its icon", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: {
              "runes-first": [1, 1.2, 1.4],
              "runes-second": [1, 0.9, 0.8],
            },
          }),
        },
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
    const dawn = (await store.leagueStates({ realm })).find(
      ({ league }) => league.name === "Dawn",
    );
    if (dawn === undefined) throw new Error("expected Dawn to be stored");

    const answer = await readRanking({
      reader,
      query: {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn.league.name, others: [] },
        upTo: leagueDay(2),
        lowVolume: "shown",
        volumeFloor: volume(0),
      },
    });

    expect(answer.kind).toBe("ranked");
    if (answer.kind !== "ranked") return;
    const images = [...answer.risers, ...answer.fallers].map(({ item }) => ({
      itemId: item.itemId,
      image: item.image,
    }));
    expect(images).toEqual([
      { itemId: "runes-first", image: "/gen/image/first-runes.png" },
      { itemId: "runes-second", image: "/gen/image/second-runes.png" },
    ]);
  } finally {
    await reader.close();
    await store.close();
  }
});
