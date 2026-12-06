import { systemClock } from "@/lib/clock";
import { connectReader } from "@/lib/store/league-reader";
import {
  dataVersionSchema,
  syncStatusAnswerSchema,
  syncStatusPath,
  type DataAge,
  type HistoryStart,
  type LeagueItems,
} from "@/lib/sync-status/contract";
import { readSyncStatus } from "@/lib/sync-status/sync-status";
import { localE2eDatabaseUrl } from "@/test/helpers/local-database";
import {
  changeLeagueData,
  leagueDataChanges,
  realmLeagueNames,
  withRealmEmptied,
} from "./backend/leagues";
import { corePair, known, leagueWithItems } from "./data/league";
import { expect, test } from "./fixtures/league-store";

// The flows here share the local database's Realms; running them in order keeps one flow's seed out of another's answer.
test.describe.configure({ mode: "default" });

test("a poll answers a league with some listed items captured as filling at done/total, and a fully captured league as synced", async ({
  request,
  seedLeague,
}) => {
  const filling = await seedLeague(
    leagueWithItems({ realm: "poe2", listed: 107, synced: 42 }),
  );
  const captured = await seedLeague(
    leagueWithItems({ realm: "poe2", listed: 12, synced: 12 }),
  );

  const response = await request.get(
    syncStatusPath({
      realm: "poe2",
      shown: dataVersionSchema.parse("version-the-page-shows"),
    }),
  );

  expect(response.status()).toBe(200);
  const { leagues } = syncStatusAnswerSchema.parse(await response.json());
  const itemsByLeague = new Map<string, LeagueItems>(
    leagues.kind === "some"
      ? leagues.leagues.map(({ league, items }) => [league, items])
      : [],
  );
  expect(itemsByLeague.get(filling.name)).toEqual({
    kind: "filling",
    done: 42,
    total: 107,
  });
  expect(itemsByLeague.get(captured.name)).toEqual({
    kind: "synced",
    total: 12,
  });
});

test("a poll answers a league whose data last changed 12 minutes ago as aged by the time since that change, and a league with no history stored as without age", async ({
  request,
  seedLeague,
}) => {
  const twelveMinutes = 12 * 60 * 1000;
  const changedAt = new Date(Date.now() - twelveMinutes);
  const aged = await seedLeague(
    leagueWithItems({
      realm: "poe2",
      listed: 3,
      synced: 3,
      dataChangedAt: changedAt,
    }),
  );
  const neverChanged = await seedLeague(
    leagueWithItems({ realm: "poe2", listed: 3, synced: 0 }),
  );

  const askedAt = Date.now();
  const response = await request.get(
    syncStatusPath({
      realm: "poe2",
      shown: dataVersionSchema.parse("version-the-page-shows"),
    }),
  );
  const answeredAt = Date.now();

  expect(response.status()).toBe(200);
  const { leagues } = syncStatusAnswerSchema.parse(await response.json());
  const ageByLeague = new Map<string, DataAge>(
    leagues.kind === "some"
      ? leagues.leagues.map(({ league, age }) => [league, age])
      : [],
  );
  expect(ageByLeague.get(neverChanged.name)).toEqual({ kind: "none" });
  const age = ageByLeague.get(aged.name);
  expect(age).toEqual({ kind: "aged", ms: expect.any(Number) });
  const ms = age?.kind === "aged" ? age.ms : Number.NaN;
  // The server reads its own clock while answering, so its now falls between the two reads that bracket the request.
  expect(ms).toBeGreaterThanOrEqual(askedAt - changedAt.getTime());
  expect(ms).toBeLessThanOrEqual(answeredAt - changedAt.getTime());
});

test("a poll answers newer data as available for the version the page read before a league's data changed, and as none for the version read after that change", async ({
  request,
  seedLeague,
}) => {
  const anHour = 60 * 60 * 1000;
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe2",
      listed: 3,
      synced: 3,
      dataChangedAt: new Date(Date.now() - anHour),
    }),
  );
  const othersOf = async () =>
    (await leagueDataChanges("poe2")).filter(
      ({ name }) => name !== league.name,
    );

  // Plays the page's server render: the version comes from the same read the page makes, never from the poll's answer.
  const reader = connectReader({ databaseUrl: localE2eDatabaseUrl });
  try {
    const othersBefore = await othersOf();
    const { version: shownBeforeChange } = await readSyncStatus({
      reader,
      clock: systemClock,
      realm: "poe2",
    });
    await changeLeagueData({
      realm: "poe2",
      name: league.name,
      at: new Date(),
    });
    const { version: shownAfterChange } = await readSyncStatus({
      reader,
      clock: systemClock,
      realm: "poe2",
    });

    const staleResponse = await request.get(
      syncStatusPath({ realm: "poe2", shown: shownBeforeChange }),
    );
    const currentResponse = await request.get(
      syncStatusPath({ realm: "poe2", shown: shownAfterChange }),
    );
    const othersAfter = await othersOf();

    // Other worktrees' runs share this Realm; a League of theirs changing while this flow ran would also move the
    // version, so "available" only proves this League's change when every other League's change time held still.
    expect(
      othersAfter,
      "another League of the Realm changed during the flow",
    ).toEqual(othersBefore);
    expect(staleResponse.status()).toBe(200);
    expect(currentResponse.status()).toBe(200);
    expect(
      syncStatusAnswerSchema.parse(await staleResponse.json()).newerData,
    ).toEqual({ kind: "available" });
    expect(
      syncStatusAnswerSchema.parse(await currentResponse.json()).newerData,
    ).toEqual({ kind: "none" });
  } finally {
    await reader.close();
  }
});

test("a poll answers a league whose Core pair is not read yet and a league still awaiting its Day 0 as waiting for day zero, and a league with a Day 0 as started", async ({
  request,
  seedLeague,
}) => {
  const coreUnread = await seedLeague(
    leagueWithItems({
      realm: "poe2",
      listed: 3,
      synced: 0,
      start: { kind: "unread" },
    }),
  );
  const dayZeroAwaited = await seedLeague(
    leagueWithItems({
      realm: "poe2",
      listed: 3,
      synced: 0,
      start: { kind: "awaiting-day-zero", corePair },
    }),
  );
  const started = await seedLeague(
    leagueWithItems({
      realm: "poe2",
      listed: 3,
      synced: 3,
      start: known("2026-11-14"),
    }),
  );

  const response = await request.get(
    syncStatusPath({
      realm: "poe2",
      shown: dataVersionSchema.parse("version-the-page-shows"),
    }),
  );

  expect(response.status()).toBe(200);
  const { leagues } = syncStatusAnswerSchema.parse(await response.json());
  const historyByLeague = new Map<string, HistoryStart>(
    leagues.kind === "some"
      ? leagues.leagues.map(({ league, history }) => [league, history])
      : [],
  );
  expect(historyByLeague.get(coreUnread.name)).toEqual({
    kind: "waiting-for-day-zero",
  });
  expect(historyByLeague.get(dayZeroAwaited.name)).toEqual({
    kind: "waiting-for-day-zero",
  });
  expect(historyByLeague.get(started.name)).toEqual({ kind: "started" });
});

test("a poll for a Realm with no League stored answers that there are no leagues yet", async ({
  request,
}) => {
  // The ranking flows seed poe1 too, so it is emptied only once their seeds are gone, and stays closed to new seeds around the poll.
  const { storedBefore, response, storedAfter } = await withRealmEmptied(
    "poe1",
    async () => {
      const storedBefore = await realmLeagueNames("poe1");
      const response = await request.get(
        syncStatusPath({
          realm: "poe1",
          shown: dataVersionSchema.parse("version-the-page-shows"),
        }),
      );
      const storedAfter = await realmLeagueNames("poe1");
      return { storedBefore, response, storedAfter };
    },
  );

  // Other worktrees' runs share the local database; "none" only answers an empty Realm when it stayed empty
  // around the poll, so a League written into it meanwhile stops the flow here instead of blaming the route.
  expect(
    storedBefore,
    "the Realm still held Leagues after it was emptied",
  ).toEqual([]);
  expect(
    storedAfter,
    "another run wrote a League into the Realm during the flow",
  ).toEqual([]);
  expect(response.status()).toBe(200);
  expect(syncStatusAnswerSchema.parse(await response.json()).leagues).toEqual({
    kind: "none",
  });
});
