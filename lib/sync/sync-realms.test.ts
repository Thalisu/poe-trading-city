// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { syncRealms } from "@/lib/sync/sync-realms";
import { connectStore } from "@/lib/store/league-store";
import { currencyEconomy, indexStateLeague, type PoeNinjaScenario, type Realm } from "@/test/factories/poe-ninja";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localDatabase,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

function economiesFor(realm: Realm, names: string[]) {
  return Object.fromEntries(names.map((name) => [name, currencyEconomy(realm)]));
}

test("stores each realm's economy and old economy leagues, hardcore challenge leagues included, without Standard, Hardcore or private leagues", async () => {
  const poe1Private = "Covens Gauntlet (PL51234)";
  const poe2Private = "Rune Rush (PL60001)";
  const scenario: PoeNinjaScenario = {
    poe1: {
      indexState: {
        economyLeagues: [
          indexStateLeague("poe1", "Covens"),
          indexStateLeague("poe1", "Hardcore Covens"),
          indexStateLeague("poe1", "Standard"),
          indexStateLeague("poe1", "Hardcore"),
          indexStateLeague("poe1", poe1Private, { isPrivate: true }),
        ],
        oldEconomyLeagues: [indexStateLeague("poe1", "Mirage"), indexStateLeague("poe1", "Hardcore Mirage")],
        buildLeagues: [indexStateLeague("poe1", "Covens")],
      },
      economies: economiesFor("poe1", [
        "Covens",
        "Hardcore Covens",
        "Standard",
        "Hardcore",
        poe1Private,
        "Mirage",
        "Hardcore Mirage",
      ]),
    },
    poe2: {
      indexState: {
        economyLeagues: [
          indexStateLeague("poe2", "Runes of Aldur"),
          indexStateLeague("poe2", "HC Runes of Aldur", { hardcore: true }),
          indexStateLeague("poe2", "Standard"),
          indexStateLeague("poe2", "Hardcore", { hardcore: true }),
          indexStateLeague("poe2", poe2Private, { isPrivate: true }),
        ],
        oldEconomyLeagues: [],
        buildLeagues: [indexStateLeague("poe2", "Runes of Aldur")],
      },
      economies: economiesFor("poe2", ["Runes of Aldur", "HC Runes of Aldur", "Standard", "Hardcore", poe2Private]),
    },
  };
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await syncRealms({ realms: ["poe1", "poe2"], fetch: poeNinja.fetch, clock, store });
  } finally {
    await store.close();
  }

  const stored = await localDatabase()<{ realm: string; name: string }[]>`
    select realm, name from leagues
  `;
  expect(stored.map(({ realm, name }) => `${realm}/${name}`).sort()).toEqual(
    [
      "poe1/Covens",
      "poe1/Hardcore Covens",
      "poe1/Hardcore Mirage",
      "poe1/Mirage",
      "poe2/HC Runes of Aldur",
      "poe2/Runes of Aldur",
    ].sort(),
  );
});

test("stores on each league its Day 0 as the first day of its Core pair history, whatever day its other items start", async () => {
  const scenario: PoeNinjaScenario = {
    poe1: {
      indexState: {
        economyLeagues: [indexStateLeague("poe1", "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        Covens: currencyEconomy("poe1", { firstDay: "2026-11-20", firstDayByItem: { alch: "2026-11-23" } }),
      },
    },
    poe2: {
      indexState: {
        economyLeagues: [indexStateLeague("poe2", "Runes of Aldur")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: {
        "Runes of Aldur": currencyEconomy("poe2", {
          firstDay: "2026-11-14",
          firstDayByItem: { exalted: "2026-11-10", alch: "2026-11-17" },
        }),
      },
    },
  };
  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({ scenario, clock });
  const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });

  try {
    await syncRealms({ realms: ["poe1", "poe2"], fetch: poeNinja.fetch, clock, store });
  } finally {
    await store.close();
  }

  const stored = await localDatabase()<
    { realm: string; name: string; dayZero: string | null; corePrimary: string | null; coreSecondary: string | null }[]
  >`
    select realm, name, day_zero::text as "dayZero", core_primary as "corePrimary", core_secondary as "coreSecondary"
    from leagues
    order by realm, name
  `;
  expect(stored).toEqual([
    { realm: "poe1", name: "Covens", dayZero: "2026-11-20", corePrimary: "chaos", coreSecondary: "divine" },
    { realm: "poe2", name: "Runes of Aldur", dayZero: "2026-11-14", corePrimary: "divine", coreSecondary: "chaos" },
  ]);
});
