// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay, volume } from "@/lib/economy/types";
import { readComparison } from "@/lib/ranking/comparison";
import type { RankingQuery } from "@/lib/ranking/contract";
import {
  indexStateLeague,
  leagueEconomy,
  typeEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import { rankedRow, withoutFacts } from "@/test/helpers/comparison";
import {
  closeLocalDatabase,
  emptyLeagueTables,
} from "@/test/helpers/local-database";
import { withSyncedLeagues } from "@/test/helpers/synced-leagues";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Ember"] },
    async ({ reader, leagues: [dawn, ember] }) => {
      const query: RankingQuery = {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn, others: [ember] },
        upTo: leagueDay(2),
        lowVolume: "shown",
        volumeFloor: volume(0),
      };
      const picked = await rankedRow({ reader, query, itemId: "runes-first" });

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
    },
  );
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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Ember"] },
    async ({ reader, leagues: [dawn, ember] }) => {
      const query: RankingQuery = {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn, others: [ember] },
        upTo: leagueDay(4),
        lowVolume: "shown",
        volumeFloor: volume(0),
      };
      const picked = await rankedRow({ reader, query, itemId: "runes-second" });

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
    },
  );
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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Ember"] },
    async ({ reader, leagues: [dawn, ember] }) => {
      const query: RankingQuery = {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn, others: [ember] },
        upTo: leagueDay(4),
        lowVolume: "shown",
        volumeFloor: volume(0),
      };
      const picked = await rankedRow({ reader, query, itemId: "runes-first" });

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
    },
  );
});
