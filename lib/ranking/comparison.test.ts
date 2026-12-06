// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import { leagueDay, volume, type LeagueName } from "@/lib/economy/types";
import { readComparison } from "@/lib/ranking/comparison";
import type { LeagueComparison, RankingQuery } from "@/lib/ranking/contract";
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
import {
  cutCoreSecondaryDetails,
  fakePoeNinjaFetch,
} from "@/test/mocks/poe-ninja";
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

const withoutFacts = (comparison: LeagueComparison) =>
  comparison.kind === "traded"
    ? {
        kind: comparison.kind,
        league: comparison.league,
        dayZero: comparison.dayZero,
        start: comparison.start,
        reach: comparison.reach,
        series: comparison.series,
      }
    : comparison;

test("answers for a picked item one series per selected League over League days 0 to N, each point carrying its rate in the Base currency and its Index from that League's first data point", async () => {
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
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: { "runes-first": [2, 3, 5] },
          }),
        },
        Ember: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: { "runes-first": [400, 200, 600] },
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

    const query: RankingQuery = {
      realm,
      base: "divine",
      type,
      leagues: { kind: "some", rankBy: dawn, others: [ember] },
      upTo: leagueDay(2),
      lowVolume: "shown",
      volumeFloor: volume(0),
    };
    const ranking = await readRanking({ reader, query });
    if (ranking.kind !== "ranked")
      throw new Error(`expected a ranking, got ${ranking.kind}`);
    const picked = [...ranking.risers, ...ranking.fallers].find(
      ({ item }) => item.itemId === "runes-first",
    );
    if (picked === undefined)
      throw new Error("expected runes-first to be ranked");

    const answer = await readComparison({
      reader,
      query,
      item: picked.item.itemId,
    });

    expect(answer.kind).toBe("compared");
    if (answer.kind !== "compared") return;
    expect(
      answer.leagues.map((comparison) => ({
        league: comparison.league,
        series:
          comparison.kind === "traded" ? comparison.series : comparison.kind,
      })),
    ).toEqual([
      {
        league: "Dawn",
        series: [
          {
            kind: "rate",
            day: 0,
            rate: expect.closeTo(2),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 1,
            rate: expect.closeTo(3),
            index: expect.closeTo(150),
          },
          {
            kind: "rate",
            day: 2,
            rate: expect.closeTo(5),
            index: expect.closeTo(250),
          },
        ],
      },
      {
        league: "Ember",
        series: [
          {
            kind: "rate",
            day: 0,
            rate: expect.closeTo(400),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 1,
            rate: expect.closeTo(200),
            index: expect.closeTo(50),
          },
          {
            kind: "rate",
            day: 2,
            rate: expect.closeTo(600),
            index: expect.closeTo(150),
          },
        ],
      },
    ]);
  } finally {
    await reader.close();
    await store.close();
  }
});

test("starts a late item's series at its first data point, answering the League days before it as no data, never as a rate or a zero change", async () => {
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
            firstDayByItem: { "runes-second": "2026-11-22" },
            dailyRatesByItem: { "runes-second": [2, 3, 5] },
          }),
        },
        Ember: {
          ...leagueEconomy(realm, REALM_TYPES[realm], { days: 5 }),
          ...typeEconomy(realm, type, {
            days: 5,
            dailyRatesByItem: { "runes-second": [4, 4, 4, 4, 8] },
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
    const [dawn, ember] = ["Dawn", "Ember"].map((name) =>
      leagues.find((league) => league === name),
    );
    if (dawn === undefined || ember === undefined)
      throw new Error("expected Dawn and Ember to be stored");

    const query: RankingQuery = {
      realm,
      base: "divine",
      type,
      leagues: { kind: "some", rankBy: dawn, others: [ember] },
      upTo: leagueDay(4),
      lowVolume: "shown",
      volumeFloor: volume(0),
    };
    const ranking = await readRanking({ reader, query });
    if (ranking.kind !== "ranked")
      throw new Error(`expected a ranking, got ${ranking.kind}`);
    const picked = [...ranking.risers, ...ranking.fallers].find(
      ({ item }) => item.itemId === "runes-second",
    );
    if (picked === undefined)
      throw new Error("expected runes-second to be ranked");

    const answer = await readComparison({
      reader,
      query,
      item: picked.item.itemId,
    });

    expect(answer.kind).toBe("compared");
    if (answer.kind !== "compared") return;
    expect(answer.leagues.map(withoutFacts)).toEqual([
      {
        kind: "traded",
        league: "Dawn",
        dayZero: expect.any(String),
        start: { kind: "late", first: 2 },
        reach: { kind: "full" },
        series: [
          { kind: "no-data", day: 0 },
          { kind: "no-data", day: 1 },
          {
            kind: "rate",
            day: 2,
            rate: expect.closeTo(2),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 3,
            rate: expect.closeTo(3),
            index: expect.closeTo(150),
          },
          {
            kind: "rate",
            day: 4,
            rate: expect.closeTo(5),
            index: expect.closeTo(250),
          },
        ],
      },
      {
        kind: "traded",
        league: "Ember",
        dayZero: expect.any(String),
        start: { kind: "day-zero" },
        reach: { kind: "full" },
        series: [
          {
            kind: "rate",
            day: 0,
            rate: expect.closeTo(4),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 1,
            rate: expect.closeTo(4),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 2,
            rate: expect.closeTo(4),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 3,
            rate: expect.closeTo(4),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 4,
            rate: expect.closeTo(8),
            index: expect.closeTo(200),
          },
        ],
      },
    ]);
  } finally {
    await reader.close();
    await store.close();
  }
});

test("ends the series of a League with fewer League days than N at its last League day, and reports that League as day {last} of {N}", async () => {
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
            dailyRatesByItem: { "runes-first": [4, 4, 4, 4, 8] },
          }),
        },
        Ember: {
          ...leagueEconomy(realm, REALM_TYPES[realm], { days: 3 }),
          ...typeEconomy(realm, type, {
            days: 3,
            dailyRatesByItem: { "runes-first": [2, 3, 1] },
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
    const [dawn, ember] = ["Dawn", "Ember"].map((name) =>
      leagues.find((league) => league === name),
    );
    if (dawn === undefined || ember === undefined)
      throw new Error("expected Dawn and Ember to be stored");

    const query: RankingQuery = {
      realm,
      base: "divine",
      type,
      leagues: { kind: "some", rankBy: dawn, others: [ember] },
      upTo: leagueDay(4),
      lowVolume: "shown",
      volumeFloor: volume(0),
    };
    const ranking = await readRanking({ reader, query });
    if (ranking.kind !== "ranked")
      throw new Error(`expected a ranking, got ${ranking.kind}`);
    const picked = [...ranking.risers, ...ranking.fallers].find(
      ({ item }) => item.itemId === "runes-first",
    );
    if (picked === undefined)
      throw new Error("expected runes-first to be ranked");

    const answer = await readComparison({
      reader,
      query,
      item: picked.item.itemId,
    });

    expect(answer.kind).toBe("compared");
    if (answer.kind !== "compared") return;
    expect(answer.leagues.map(withoutFacts)).toEqual([
      {
        kind: "traded",
        league: "Dawn",
        dayZero: expect.any(String),
        start: { kind: "day-zero" },
        reach: { kind: "full" },
        series: [
          {
            kind: "rate",
            day: 0,
            rate: expect.closeTo(4),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 1,
            rate: expect.closeTo(4),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 2,
            rate: expect.closeTo(4),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 3,
            rate: expect.closeTo(4),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 4,
            rate: expect.closeTo(8),
            index: expect.closeTo(200),
          },
        ],
      },
      {
        kind: "traded",
        league: "Ember",
        dayZero: expect.any(String),
        start: { kind: "day-zero" },
        reach: { kind: "capped", last: 2, of: 4 },
        series: [
          {
            kind: "rate",
            day: 0,
            rate: expect.closeTo(2),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 1,
            rate: expect.closeTo(3),
            index: expect.closeTo(150),
          },
          {
            kind: "rate",
            day: 2,
            rate: expect.closeTo(1),
            index: expect.closeTo(50),
          },
        ],
      },
    ]);
  } finally {
    await reader.close();
    await store.close();
  }
});

test("answers a selected League where the item is not traded with no series, as not traded", async () => {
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
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            extraItems: [
              {
                id: "runes-third",
                name: "Third Runes",
                detailsId: "third-runes",
              },
            ],
            dailyRatesByItem: { "runes-third": [2, 3, 5] },
          }),
        },
        Ember: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type),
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
    const [dawn, ember] = ["Dawn", "Ember"].map((name) =>
      leagues.find((league) => league === name),
    );
    if (dawn === undefined || ember === undefined)
      throw new Error("expected Dawn and Ember to be stored");

    const query: RankingQuery = {
      realm,
      base: "divine",
      type,
      leagues: { kind: "some", rankBy: dawn, others: [ember] },
      upTo: leagueDay(2),
      lowVolume: "shown",
      volumeFloor: volume(0),
    };
    const ranking = await readRanking({ reader, query });
    if (ranking.kind !== "ranked")
      throw new Error(`expected a ranking, got ${ranking.kind}`);
    const picked = [...ranking.risers, ...ranking.fallers].find(
      ({ item }) => item.itemId === "runes-third",
    );
    if (picked === undefined)
      throw new Error("expected runes-third to be ranked");

    const answer = await readComparison({
      reader,
      query,
      item: picked.item.itemId,
    });

    expect(answer.kind).toBe("compared");
    if (answer.kind !== "compared") return;
    expect(answer.leagues.map(withoutFacts)).toEqual([
      {
        kind: "traded",
        league: "Dawn",
        dayZero: expect.any(String),
        start: { kind: "day-zero" },
        reach: { kind: "full" },
        series: [
          {
            kind: "rate",
            day: 0,
            rate: expect.closeTo(2),
            index: expect.closeTo(100),
          },
          {
            kind: "rate",
            day: 1,
            rate: expect.closeTo(3),
            index: expect.closeTo(150),
          },
          {
            kind: "rate",
            day: 2,
            rate: expect.closeTo(5),
            index: expect.closeTo(250),
          },
        ],
      },
      {
        kind: "not-traded",
        league: "Ember",
        dayZero: expect.any(String),
        reach: { kind: "full" },
      },
    ]);
  } finally {
    await reader.close();
    await store.close();
  }
});

test("answers for each League the facts Day 0, first data day, first rate, rate on League day N, Change, rank and volume, the Change, rank and volume matching the ranking over the same Window", async () => {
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
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: {
              "runes-first": { rates: [2, 3, 5], volumes: [10, 10, 10] },
            },
          }),
        },
        Ember: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: {
              "runes-first": { rates: [400, 200, 300], volumes: [4, 6, 8] },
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
    const [dawn, ember] = ["Dawn", "Ember"].map((name) =>
      leagues.find((league) => league === name),
    );
    if (dawn === undefined || ember === undefined)
      throw new Error("expected Dawn and Ember to be stored");

    const query: RankingQuery = {
      realm,
      base: "divine",
      type,
      leagues: { kind: "some", rankBy: dawn, others: [ember] },
      upTo: leagueDay(2),
      lowVolume: "shown",
      volumeFloor: volume(0),
    };
    const rowIn = async (rankBy: LeagueName, others: readonly LeagueName[]) => {
      const ranking = await readRanking({
        reader,
        query: { ...query, leagues: { kind: "some", rankBy, others } },
      });
      if (ranking.kind !== "ranked")
        throw new Error(`expected a ranking, got ${ranking.kind}`);
      const row = [...ranking.risers, ...ranking.fallers].find(
        ({ item }) => item.itemId === "runes-first",
      );
      if (row === undefined)
        throw new Error(`expected runes-first to be ranked in ${rankBy}`);
      return row;
    };
    const dawnRow = await rowIn(dawn, [ember]);
    const emberRow = await rowIn(ember, [dawn]);
    const emberChip = dawnRow.chips.find((chip) => chip.league === ember);
    if (emberChip?.kind !== "ranked")
      throw new Error("expected runes-first to carry a ranked chip for Ember");

    const answer = await readComparison({
      reader,
      query,
      item: dawnRow.item.itemId,
    });

    expect(answer.kind).toBe("compared");
    if (answer.kind !== "compared") return;
    expect(
      answer.leagues.map((comparison) =>
        comparison.kind === "traded"
          ? {
              league: comparison.league,
              dayZero: comparison.dayZero,
              facts: comparison.facts,
            }
          : comparison,
      ),
    ).toEqual([
      {
        league: "Dawn",
        dayZero: "2026-11-20",
        facts: {
          first: { day: 0, rate: expect.closeTo(2) },
          last: { day: 2, rate: expect.closeTo(5) },
          change: expect.closeTo(dawnRow.change),
          standing: {
            kind: "ranked",
            rank: dawnRow.rank,
            table: "risers",
            mark: { kind: "normal" },
          },
          volume: expect.closeTo(dawnRow.volume),
        },
      },
      {
        league: "Ember",
        dayZero: "2026-11-20",
        facts: {
          first: { day: 0, rate: expect.closeTo(400) },
          last: { day: 2, rate: expect.closeTo(300) },
          change: expect.closeTo(emberRow.change),
          standing: {
            kind: "ranked",
            rank: emberChip.rank,
            table: "fallers",
            mark: { kind: "normal" },
          },
          volume: expect.closeTo(emberRow.volume),
        },
      },
    ]);
    expect([dawnRow.change, emberRow.change]).toEqual([
      expect.closeTo(1.5),
      expect.closeTo(-0.25),
    ]);
  } finally {
    await reader.close();
    await store.close();
  }
});

test('reads the verdict as rose or fell in k of n Leagues, counting the selected Leagues where the item lands in the same table as in the "Rank by" League, a League where it is under the floor or not traded counting toward n alone', async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const third = {
    id: "runes-third",
    name: "Third Runes",
    detailsId: "third-runes",
  };
  const tradedEconomy = (
    rates: readonly number[],
    volumes: readonly number[],
  ) => ({
    ...leagueEconomy(realm, REALM_TYPES[realm]),
    ...typeEconomy(realm, type, {
      extraItems: [third],
      dailyRatesByItem: { "runes-third": { rates, volumes } },
    }),
  });
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: ["Ember", "Frost", "Gale", "Haze"].map((name) =>
          indexStateLeague(realm, name),
        ),
        buildLeagues: [],
      },
      economies: {
        Dawn: tradedEconomy([2, 3, 5], [10, 10, 10]),
        Ember: tradedEconomy([2, 4, 6], [10, 10, 10]),
        Frost: tradedEconomy([6, 4, 2], [10, 10, 10]),
        Gale: tradedEconomy([2, 3, 5], [1, 1, 1]),
        Haze: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type),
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
    const stored = (await store.leagueStates({ realm })).map(
      ({ league }) => league.name,
    );
    const [dawn, ember, frost, gale, haze] = [
      "Dawn",
      "Ember",
      "Frost",
      "Gale",
      "Haze",
    ].map((name) => {
      const league = stored.find((candidate) => candidate === name);
      if (league === undefined)
        throw new Error(`expected ${name} to be stored`);
      return league;
    });

    const queryRankedBy = (
      rankBy: LeagueName,
      others: readonly LeagueName[],
    ): RankingQuery => ({
      realm,
      base: "divine",
      type,
      leagues: { kind: "some", rankBy, others },
      upTo: leagueDay(2),
      lowVolume: "hidden",
      volumeFloor: volume(5),
    });
    const ranking = await readRanking({
      reader,
      query: queryRankedBy(dawn, [ember, frost, gale, haze]),
    });
    if (ranking.kind !== "ranked")
      throw new Error(`expected a ranking, got ${ranking.kind}`);
    const picked = [...ranking.risers, ...ranking.fallers].find(
      ({ item }) => item.itemId === third.id,
    );
    if (picked === undefined)
      throw new Error(`expected ${third.id} to be ranked in Dawn`);

    const verdictRankedBy = async (
      rankBy: LeagueName,
      others: readonly LeagueName[],
    ) => {
      const answer = await readComparison({
        reader,
        query: queryRankedBy(rankBy, others),
        item: picked.item.itemId,
      });
      if (answer.kind !== "compared")
        throw new Error(`expected a comparison, got ${answer.kind}`);
      return answer.verdict;
    };

    expect(await verdictRankedBy(dawn, [ember, frost, gale, haze])).toEqual({
      kind: "agreement",
      direction: "rose",
      agreeing: 2,
      of: 5,
    });
    expect(await verdictRankedBy(frost, [dawn, ember, gale, haze])).toEqual({
      kind: "agreement",
      direction: "fell",
      agreeing: 1,
      of: 5,
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("answers a selected League that has not started as not started, in selection order, counting it toward n of the verdict and never toward k", async () => {
  const realm: Realm = "poe2";
  const type = "Runes";
  const emberEconomy = leagueEconomy(realm, REALM_TYPES[realm]);
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Dawn")],
        oldEconomyLeagues: [
          indexStateLeague(realm, "Frost"),
          indexStateLeague(realm, "Ember"),
        ],
        buildLeagues: [],
      },
      economies: {
        Dawn: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: { "runes-first": [2, 3, 5] },
          }),
        },
        Ember: {
          ...emberEconomy,
          ...typeEconomy(realm, type, {
            dailyRatesByItem: { "runes-first": [2, 4, 6] },
          }),
        },
        Frost: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: { "runes-first": [4, 6, 8] },
          }),
        },
      },
    },
  };

  const cut = cutCoreSecondaryDetails({
    league: "Ember",
    economy: emberEconomy,
  });

  const clock = fakeClock();
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    await expect(
      syncRealms({
        realms: [realm],
        fetch: fakePoeNinjaFetch({ scenario, clock, interruptions: [cut] })
          .fetch,
        clock,
        store,
      }),
    ).rejects.toThrow(PoeNinjaError);
    const stored = (await store.leagueStates({ realm })).map(
      ({ league }) => league.name,
    );
    const [dawn, ember, frost] = ["Dawn", "Ember", "Frost"].map((name) => {
      const league = stored.find((candidate) => candidate === name);
      if (league === undefined)
        throw new Error(`expected ${name} to be stored`);
      return league;
    });
    if (dawn === undefined || ember === undefined || frost === undefined)
      throw new Error("expected Dawn, Ember and Frost to be stored");

    const query: RankingQuery = {
      realm,
      base: "divine",
      type,
      leagues: { kind: "some", rankBy: dawn, others: [ember, frost] },
      upTo: leagueDay(2),
      lowVolume: "shown",
      volumeFloor: volume(0),
    };
    const ranking = await readRanking({ reader, query });
    if (ranking.kind !== "ranked")
      throw new Error(`expected a ranking, got ${ranking.kind}`);
    const picked = [...ranking.risers, ...ranking.fallers].find(
      ({ item }) => item.itemId === "runes-first",
    );
    if (picked === undefined)
      throw new Error("expected runes-first to be ranked");

    const answer = await readComparison({
      reader,
      query,
      item: picked.item.itemId,
    });

    expect(answer.kind).toBe("compared");
    if (answer.kind !== "compared") return;
    expect(
      answer.leagues.map((comparison) =>
        comparison.kind === "traded"
          ? { kind: comparison.kind, league: comparison.league }
          : withoutFacts(comparison),
      ),
    ).toEqual([
      { kind: "traded", league: "Dawn" },
      { kind: "not-started", league: "Ember" },
      { kind: "traded", league: "Frost" },
    ]);
    expect(answer.verdict).toEqual({
      kind: "agreement",
      direction: "rose",
      agreeing: 2,
      of: 3,
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test('reads the verdict as only the "Rank by" League selected when no other League is selected', async () => {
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
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: { "runes-first": [2, 3, 5] },
          }),
        },
        Ember: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            dailyRatesByItem: { "runes-first": [2, 4, 6] },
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
    const dawn = (await store.leagueStates({ realm }))
      .map(({ league }) => league.name)
      .find((name) => name === "Dawn");
    if (dawn === undefined) throw new Error("expected Dawn to be stored");

    const query: RankingQuery = {
      realm,
      base: "divine",
      type,
      leagues: { kind: "some", rankBy: dawn, others: [] },
      upTo: leagueDay(2),
      lowVolume: "shown",
      volumeFloor: volume(0),
    };
    const ranking = await readRanking({ reader, query });
    if (ranking.kind !== "ranked")
      throw new Error(`expected a ranking, got ${ranking.kind}`);
    const picked = [...ranking.risers, ...ranking.fallers].find(
      ({ item }) => item.itemId === "runes-first",
    );
    if (picked === undefined)
      throw new Error("expected runes-first to be ranked");

    const answer = await readComparison({
      reader,
      query,
      item: picked.item.itemId,
    });

    if (answer.kind !== "compared")
      throw new Error(`expected a comparison, got ${answer.kind}`);
    expect(answer.verdict).toEqual({ kind: "only", league: "Dawn" });
  } finally {
    await reader.close();
    await store.close();
  }
});

test('answers that the Exalted Orb history is not synced for the "Rank by" League in place of the comparison when Exalted is the Base currency and that PoE 1 League has not synced it', async () => {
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
    const dawn = (await store.leagueStates({ realm }))
      .map(({ league }) => league.name)
      .find((name) => name === "Dawn");
    if (dawn === undefined) throw new Error("expected Dawn to be stored");

    const queryIn = (base: "divine" | "exalted"): RankingQuery => ({
      realm,
      base,
      type,
      leagues: { kind: "some", rankBy: dawn, others: [] },
      upTo: leagueDay(2),
      lowVolume: "shown",
      volumeFloor: volume(0),
    });
    const ranking = await readRanking({ reader, query: queryIn("divine") });
    if (ranking.kind !== "ranked")
      throw new Error(`expected a ranking in Divine, got ${ranking.kind}`);
    const picked = [...ranking.risers, ...ranking.fallers].find(
      ({ item }) => item.itemId === "fossil-first",
    );
    if (picked === undefined)
      throw new Error("expected fossil-first to be ranked in Divine");

    const answer = await readComparison({
      reader,
      query: queryIn("exalted"),
      item: picked.item.itemId,
    });

    expect(answer).toEqual({
      kind: "base-unsynced",
      league: "Dawn",
      base: "exalted",
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test('answers that the Exalted Orb history is not synced for another selected PoE 1 League as that League\'s entry, while the "Rank by" League is compared, when Exalted is the Base currency and that other League has not synced it', async () => {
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
    const stored = (await store.leagueStates({ realm })).map(
      ({ league }) => league.name,
    );
    const dawn = stored.find((name) => name === "Dawn");
    const ember = stored.find((name) => name === "Ember");
    if (dawn === undefined || ember === undefined)
      throw new Error("expected Dawn and Ember to be stored");

    const query: RankingQuery = {
      realm,
      base: "exalted",
      type,
      leagues: { kind: "some", rankBy: dawn, others: [ember] },
      upTo: leagueDay(2),
      lowVolume: "shown",
      volumeFloor: volume(0),
    };
    const ranking = await readRanking({ reader, query });
    if (ranking.kind !== "ranked")
      throw new Error(`expected a ranking in Exalted, got ${ranking.kind}`);
    const picked = [...ranking.risers, ...ranking.fallers].find(
      ({ item }) => item.itemId === "fossil-first",
    );
    if (picked === undefined)
      throw new Error("expected fossil-first to be ranked in Exalted");

    const answer = await readComparison({
      reader,
      query,
      item: picked.item.itemId,
    });

    expect({
      kind: answer.kind,
      leagues:
        answer.kind === "compared"
          ? answer.leagues.map(({ kind, league }) => ({ kind, league }))
          : undefined,
      ember: answer.kind === "compared" ? answer.leagues[1] : undefined,
    }).toEqual({
      kind: "compared",
      leagues: [
        { kind: "traded", league: "Dawn" },
        { kind: "base-unsynced", league: "Ember" },
      ],
      ember: { kind: "base-unsynced", league: "Ember" },
    });
  } finally {
    await reader.close();
    await store.close();
  }
});

test("answers the compared item's image path from the first selected League that holds the item, so the overview title can draw its icon", async () => {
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
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            extraItems: [
              {
                id: "runes-glyph",
                name: "Glyph Rune",
                detailsId: "dawn-glyph",
              },
            ],
          }),
        },
        Ember: {
          ...leagueEconomy(realm, REALM_TYPES[realm]),
          ...typeEconomy(realm, type, {
            extraItems: [
              {
                id: "runes-glyph",
                name: "Glyph Rune",
                detailsId: "ember-glyph",
              },
            ],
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
    const stored = (await store.leagueStates({ realm })).map(
      ({ league }) => league.name,
    );
    const dawn = stored.find((name) => name === "Dawn");
    const ember = stored.find((name) => name === "Ember");
    if (dawn === undefined || ember === undefined)
      throw new Error("expected Dawn and Ember to be stored");

    const query: RankingQuery = {
      realm,
      base: "divine",
      type,
      leagues: { kind: "some", rankBy: dawn, others: [ember] },
      upTo: leagueDay(2),
      lowVolume: "shown",
      volumeFloor: volume(0),
    };
    const ranking = await readRanking({ reader, query });
    if (ranking.kind !== "ranked")
      throw new Error(`expected a ranking, got ${ranking.kind}`);
    const picked = [...ranking.risers, ...ranking.fallers].find(
      ({ item }) => item.itemId === "runes-glyph",
    );
    if (picked === undefined)
      throw new Error("expected runes-glyph to be ranked");

    const answer = await readComparison({
      reader,
      query,
      item: picked.item.itemId,
    });

    expect(answer.kind === "compared" ? answer.item : answer.kind).toEqual({
      itemId: "runes-glyph",
      name: "Glyph Rune",
      image: "/gen/image/dawn-glyph.png",
    });
  } finally {
    await reader.close();
    await store.close();
  }
});
