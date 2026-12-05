import { test as base } from "@playwright/test";
import { closeLocalDatabase } from "@/test/helpers/local-database";
import { deleteLeague, insertLeague } from "../backend/leagues";
import type { LeagueSeed } from "../data/league";

type LeagueStoreFixtures = {
  /** Seeds a League in the local database for this test only; it is removed when the test ends. */
  seedLeague: (seed: LeagueSeed) => Promise<LeagueSeed>;
};

type LeagueStoreWorkerFixtures = { localDatabaseConnection: void };

export const test = base.extend<LeagueStoreFixtures, LeagueStoreWorkerFixtures>({
  localDatabaseConnection: [
    async ({}, provide) => {
      await provide();
      await closeLocalDatabase();
    },
    { scope: "worker", auto: true },
  ],
  seedLeague: async ({}, provide) => {
    const seeded: LeagueSeed[] = [];
    await provide(async (seed) => {
      await insertLeague(seed);
      seeded.push(seed);
      return seed;
    });
    for (const seed of seeded) await deleteLeague(seed);
  },
});

export { expect } from "@playwright/test";
