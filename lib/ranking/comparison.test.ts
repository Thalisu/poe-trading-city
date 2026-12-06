// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay, volume, type LeagueName } from "@/lib/economy/types";
import { readComparison } from "@/lib/ranking/comparison";
import type { RankingQuery } from "@/lib/ranking/contract";
import {
  indexStateLeague,
  leagueEconomy,
  typeEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import { rankedRow } from "@/test/helpers/comparison";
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
      const rowIn = (rankBy: LeagueName, others: readonly LeagueName[]) =>
        rankedRow({
          reader,
          query: { ...query, leagues: { kind: "some", rankBy, others } },
          itemId: "runes-first",
        });
      const dawnRow = await rowIn(dawn, [ember]);
      const emberRow = await rowIn(ember, [dawn]);
      const emberChip = dawnRow.chips.find((chip) => chip.league === ember);
      if (emberChip?.kind !== "ranked")
        throw new Error(
          "expected runes-first to carry a ranked chip for Ember",
        );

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
    },
  );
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
      const picked = await rankedRow({ reader, query, itemId: "runes-glyph" });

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
    },
  );
});
