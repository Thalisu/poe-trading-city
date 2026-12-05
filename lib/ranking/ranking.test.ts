// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { leagueDay, volume } from "@/lib/economy/types";
import { readRanking } from "@/lib/ranking/ranking";
import { connectReader } from "@/lib/store/league-store";
import { closeLocalDatabase, emptyLeagueTables, localSupabaseDatabaseUrl } from "@/test/helpers/local-database";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("answers that nothing is selected when the query selects no League", async () => {
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const answer = await readRanking({
      reader,
      query: {
        realm: "poe2",
        base: "divine",
        type: "Currency",
        leagues: { kind: "none" },
        upTo: leagueDay(7),
        lowVolume: "hidden",
        volumeFloor: volume(0),
      },
    });

    expect(answer).toEqual({ kind: "nothing-selected" });
  } finally {
    await reader.close();
  }
});
