import { dataVersionSchema, syncStatusAnswerSchema, syncStatusPath, type LeagueItems } from "@/lib/sync-status/contract";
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
