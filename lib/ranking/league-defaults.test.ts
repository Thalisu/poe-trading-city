// @vitest-environment node
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { defaultLeagues } from "@/lib/ranking/league-defaults";
import { syncRealms } from "@/lib/sync/sync-realms";
import { connectStore } from "@/lib/store/league-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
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
