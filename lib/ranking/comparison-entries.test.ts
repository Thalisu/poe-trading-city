// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay, volume } from "@/lib/economy/types";
import { readComparison } from "@/lib/ranking/comparison";
import type { RankingQuery } from "@/lib/ranking/contract";
import {
  currencyEconomy,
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
      const picked = await rankedRow({ reader, query, itemId: "runes-third" });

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
    },
  );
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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const queryIn = (base: "divine" | "exalted"): RankingQuery => ({
        realm,
        base,
        type,
        leagues: { kind: "some", rankBy: dawn, others: [] },
        upTo: leagueDay(2),
        lowVolume: "shown",
        volumeFloor: volume(0),
      });
      const picked = await rankedRow({
        reader,
        query: queryIn("divine"),
        itemId: "fossil-first",
      });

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
    },
  );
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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Ember"] },
    async ({ reader, leagues: [dawn, ember] }) => {
      const query: RankingQuery = {
        realm,
        base: "exalted",
        type,
        leagues: { kind: "some", rankBy: dawn, others: [ember] },
        upTo: leagueDay(2),
        lowVolume: "shown",
        volumeFloor: volume(0),
      };
      const picked = await rankedRow({ reader, query, itemId: "fossil-first" });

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
    },
  );
});
