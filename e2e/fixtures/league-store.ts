import { test as base, expect, type TestInfo } from "@playwright/test";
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
  /**
   * Empties the Realm once no other flow holds it, and runs `run` while it stays closed to other flows' seeds.
   * Time queued for the Realm does not count against the test timeout.
   */
  withEmptyRealm: (
    realm: LeagueSeed["realm"],
    run: () => Promise<void>,
  ) => Promise<void>;
  /**
   * Seeds a League in the local database for this test only; it is removed when the test ends, and its Realm is not emptied before then.
   * Time queued for the Realm does not count against the test timeout.
   */
  seedLeague: (seed: LeagueSeed) => Promise<LeagueSeed>;
  /**
   * Empties the Realm of `seeds`, seeds each of them through `seedLeague` as its only Leagues and runs `run` with them
   * while the Realm stays closed to other flows' seeds. For flows that read the Realm's default selection, which any
   * other flow's League could take over, or that write across the whole Realm. Every seed is of `seeds[0]`'s Realm.
   * `role` names the Leagues in the failure raised when another League sits in the Realm beside them.
   * Time queued for the Realm does not count against the test timeout.
   */
  withSoleLeagues: <const Seeds extends readonly [LeagueSeed, ...LeagueSeed[]]>(
    seeds: Seeds,
    role: string,
    run: (seeded: Seeds) => Promise<void>,
  ) => Promise<void>;
};

type LeagueStoreWorkerFixtures = { localDatabaseConnection: void };

function stopTheClock(testInfo: TestInfo): () => void {
  const budget = testInfo.timeout;
  const stoppedAt = Date.now();
  let resumed = false;
  testInfo.setTimeout(0);
  return () => {
    if (resumed) return;
    resumed = true;
    testInfo.setTimeout(budget + (Date.now() - stoppedAt));
  };
}

export const test = base.extend<LeagueStoreFixtures, LeagueStoreWorkerFixtures>(
  {
    localDatabaseConnection: [
      async ({}, provide) => {
        await provide();
        await closeLocalDatabase();
      },
      { scope: "worker", auto: true },
    ],
    seedLeague: async ({}, provide, testInfo) => {
      const seeded: LeagueSeed[] = [];
      const releases = new Map<LeagueSeed["realm"], () => Promise<void>>();
      await provide(async (seed) => {
        if (!releases.has(seed.realm)) {
          const resumeTheClock = stopTheClock(testInfo);
          try {
            releases.set(seed.realm, await shareRealm(seed.realm));
          } finally {
            resumeTheClock();
          }
        }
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
    withEmptyRealm: async ({}, provide, testInfo) => {
      await provide(async (realm, run) => {
        const resumeTheClock = stopTheClock(testInfo);
        try {
          await withRealmEmptied(realm, async () => {
            resumeTheClock();
            await run();
          });
        } finally {
          resumeTheClock();
        }
      });
    },
    withSoleLeagues: async ({ seedLeague, withEmptyRealm }, provide) => {
      await provide((seeds, role, run) =>
        withEmptyRealm(seeds[0].realm, async () => {
          for (const seed of seeds) await seedLeague(seed);
          expect(
            await realmLeagueNames(seeds[0].realm),
            `another League sits in the Realm beside the ${role} Leagues`,
          ).toEqual(seeds.map(({ name }) => name).sort());
          await run(seeds);
        }),
      );
    },
  },
);

export { expect } from "@playwright/test";
