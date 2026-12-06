import { test as base, expect } from "@playwright/test";
import { closeLocalDatabase } from "@/test/helpers/local-database";
import {
  deleteLeague,
  insertLeague,
  realmLeagueNames,
  shareRealm,
  withRealmEmptied,
} from "../backend/leagues";
import type { LeagueSeed } from "../data/league";

type LeagueStoreFixtures = {
  /** Seeds a League in the local database for this test only; it is removed when the test ends, and its Realm is not emptied before then. */
  seedLeague: (seed: LeagueSeed) => Promise<LeagueSeed>;
  /**
   * Empties `seed`'s Realm, seeds `seed` through `seedLeague` as its sole League and runs `run` with it while the Realm
   * stays closed to other flows' seeds. The ranking flows seed poe1 with newer current Leagues, so it is emptied and held
   * for this flow's League to be the default "Rank by".
   * `role` names the League in the failure raised when another League sits in the Realm beside it.
   */
  withSoleLeague: (
    seed: LeagueSeed,
    role: string,
    run: (seeded: LeagueSeed) => Promise<void>,
  ) => Promise<void>;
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
    withSoleLeague: async ({ seedLeague }, provide) => {
      await provide((seed, role, run) =>
        withRealmEmptied(seed.realm, async () => {
          const seeded = await seedLeague(seed);
          expect(
            await realmLeagueNames(seed.realm),
            `another League sits in the Realm beside the ${role} one`,
          ).toEqual([seeded.name]);
          await run(seeded);
        }),
      );
    },
  },
);

export { expect } from "@playwright/test";
