import {
  dataVersionSchema,
  syncStatusAnswerSchema,
  syncStatusPath,
  type DataAge,
  type LeagueItems,
} from "@/lib/sync-status/contract";
import { leagueWithItems } from "./data/league";
import { expect, test } from "./fixtures/league-store";

// The flows here share the local database's Realms; running them in order keeps one flow's seed out of another's answer.
test.describe.configure({ mode: "default" });

test("a poll answers a league with some listed items captured as filling at done/total, and a fully captured league as synced", async ({
  request,
  seedLeague,
}) => {
  const filling = await seedLeague(leagueWithItems({ realm: "poe2", listed: 107, synced: 42 }));
  const captured = await seedLeague(leagueWithItems({ realm: "poe2", listed: 12, synced: 12 }));

  const response = await request.get(syncStatusPath({ realm: "poe2", shown: dataVersionSchema.parse("version-the-page-shows") }));

  expect(response.status()).toBe(200);
  const { leagues } = syncStatusAnswerSchema.parse(await response.json());
  const itemsByLeague = new Map<string, LeagueItems>(
    leagues.kind === "some" ? leagues.leagues.map(({ league, items }) => [league, items]) : [],
  );
  expect(itemsByLeague.get(filling.name)).toEqual({ kind: "filling", done: 42, total: 107 });
  expect(itemsByLeague.get(captured.name)).toEqual({ kind: "synced", total: 12 });
});

test("a poll answers a league whose data last changed 12 minutes ago as aged by the time since that change, and a league with no history stored as without age", async ({
  request,
  seedLeague,
}) => {
  const twelveMinutes = 12 * 60 * 1000;
  const changedAt = new Date(Date.now() - twelveMinutes);
  const aged = await seedLeague(leagueWithItems({ realm: "poe2", listed: 3, synced: 3, dataChangedAt: changedAt }));
  const neverChanged = await seedLeague(leagueWithItems({ realm: "poe2", listed: 3, synced: 0 }));

  const askedAt = Date.now();
  const response = await request.get(syncStatusPath({ realm: "poe2", shown: dataVersionSchema.parse("version-the-page-shows") }));
  const answeredAt = Date.now();

  expect(response.status()).toBe(200);
  const { leagues } = syncStatusAnswerSchema.parse(await response.json());
  const ageByLeague = new Map<string, DataAge>(
    leagues.kind === "some" ? leagues.leagues.map(({ league, age }) => [league, age]) : [],
  );
  expect(ageByLeague.get(neverChanged.name)).toEqual({ kind: "none" });
  const age = ageByLeague.get(aged.name);
  expect(age).toEqual({ kind: "aged", ms: expect.any(Number) });
  const ms = age?.kind === "aged" ? age.ms : Number.NaN;
  // The server reads its own clock while answering, so its now falls between the two reads that bracket the request.
  expect(ms).toBeGreaterThanOrEqual(askedAt - changedAt.getTime());
  expect(ms).toBeLessThanOrEqual(answeredAt - changedAt.getTime());
});
