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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Ember", "Frost"] },
    async ({ store, reader, leagues: [dawn, ember, frost] }) => {
      const leagues = (await store.leagueStates({ realm })).map(
        ({ league }) => league.name,
      );
      expect(leagues).toEqual(
        expect.arrayContaining(["Dawn", "Ember", "Frost"]),
      );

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
    },
  );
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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Ember", "Frost"] },
    async ({ reader, leagues: [dawn, ember, frost] }) => {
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
    },
  );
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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Ember"] },
    async ({ reader, leagues: [dawn, ember] }) => {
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
    },
  );
});
