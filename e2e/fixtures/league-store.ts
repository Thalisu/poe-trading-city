import { test as base } from "@playwright/test";
import { closeLocalDatabase } from "@/test/helpers/local-database";
import { deleteLeague, insertLeague, shareRealm } from "../backend/leagues";
import type { LeagueSeed } from "../data/league";

type LeagueStoreFixtures = {
  /** Seeds a League in the local database for this test only; it is removed when the test ends, and its Realm is not emptied before then. */
  seedLeague: (seed: LeagueSeed) => Promise<LeagueSeed>;
};

type LeagueStoreWorkerFixtures = { localDatabaseConnection: void };

export const test = base.extend<LeagueStoreFixtures, LeagueStoreWorkerFixtures>(
  {
    localDatabaseConnection: [
      async ({}, provide) => {
        await provide();
        await closeLocalDatabase();
      },
      { scope: "worker", auto: true },
    ],
    seedLeague: async ({}, provide) => {
      const seeded: LeagueSeed[] = [];
      const releases = new Map<LeagueSeed["realm"], () => Promise<void>>();
      await provide(async (seed) => {
        if (!releases.has(seed.realm))
          releases.set(seed.realm, await shareRealm(seed.realm));
        await insertLeague(seed);
        seeded.push(seed);
        return seed;
      });
      try {
        for (const seed of seeded) await deleteLeague(seed);
      } finally {
        for (const release of releases.values()) await release();
      }
    },
  },
);

export { expect } from "@playwright/test";
