// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay, volume } from "@/lib/economy/types";
import { readRanking } from "@/lib/ranking/ranking";
import {
  indexStateLeague,
  leagueEconomy,
  typeEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const answer = await readRanking({
        reader,
        query: {
          realm,
          base: "divine",
          type,
          leagues: { kind: "some", rankBy: dawn, others: [] },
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
    },
  );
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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const answer = await readRanking({
        reader,
        query: {
          realm,
          base: "divine",
          type,
          leagues: { kind: "some", rankBy: dawn, others: [] },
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
    },
  );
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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const rankingUpTo = async (day: number) => {
        const answer = await readRanking({
          reader,
          query: {
            realm,
            base: "divine",
            type,
            leagues: { kind: "some", rankBy: dawn, others: [] },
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
    },
  );
});
