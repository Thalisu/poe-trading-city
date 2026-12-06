// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { leagueDay, volume } from "@/lib/economy/types";
import { readRanking } from "@/lib/ranking/ranking";
import { connectReader } from "@/lib/store/league-reader";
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
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";
import { withSyncedLeagues } from "@/test/helpers/synced-leagues";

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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ store, reader, leagues: [dawn] }) => {
      const stored = (await store.leagueStates({ realm })).find(
        ({ league }) => league.name === dawn,
      );
      expect(stored?.start.kind).toBe("known");

      const answer = await readRanking({
        reader,
        query: {
          realm,
          base: "divine",
          type,
          leagues: { kind: "some", rankBy: dawn, others: [] },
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
    },
  );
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
    },
  );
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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const tablesWith = async (lowVolume: "hidden" | "shown") => {
        const answer = await readRanking({
          reader,
          query: {
            realm,
            base: "divine",
            type,
            leagues: { kind: "some", rankBy: dawn, others: [] },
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
    },
  );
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
    },
  );
});
