// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import { leagueDay, volume, type LeagueName } from "@/lib/economy/types";
import { readComparison } from "@/lib/ranking/comparison";
import type { RankingQuery } from "@/lib/ranking/contract";
import { syncRealms } from "@/lib/sync/sync-realms";
import { connectReader } from "@/lib/store/league-reader";
import { connectStore } from "@/lib/store/league-store";
import {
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
import { rankedRow, withoutFacts } from "@/test/helpers/comparison";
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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn", "Ember", "Frost", "Gale", "Haze"] },
    async ({ reader, leagues: [dawn, ember, frost, gale, haze] }) => {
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
      const picked = await rankedRow({
        reader,
        query: queryRankedBy(dawn, [ember, frost, gale, haze]),
        itemId: third.id,
      });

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
    },
  );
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
    const picked = await rankedRow({ reader, query, itemId: "runes-first" });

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

  await withSyncedLeagues(
    { realm, scenario, leagues: ["Dawn"] },
    async ({ reader, leagues: [dawn] }) => {
      const query: RankingQuery = {
        realm,
        base: "divine",
        type,
        leagues: { kind: "some", rankBy: dawn, others: [] },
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

      if (answer.kind !== "compared")
        throw new Error(`expected a comparison, got ${answer.kind}`);
      expect(answer.verdict).toEqual({ kind: "only", league: "Dawn" });
    },
  );
});
