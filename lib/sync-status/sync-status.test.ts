// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { syncStatusAnswerSchema, syncStatusPath } from "@/lib/sync-status/contract";
import { readSyncStatus, respondSyncStatus } from "@/lib/sync-status/sync-status";
import { connectReader } from "@/lib/store/league-store";
import { fakeClock } from "@/test/mocks/clock";
import { closeLocalDatabase, emptyLeagueTables, localSupabaseDatabaseUrl } from "@/test/helpers/local-database";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("a poll for a realm with no league in the store answers that there are no leagues yet", async () => {
  const clock = fakeClock();
  const reader = connectReader({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const { version: shown } = await readSyncStatus({ reader, clock, realm: "poe2" });

    const response = await respondSyncStatus({
      request: new Request(new URL(syncStatusPath({ realm: "poe2", shown }), "http://localhost")),
      reader,
      clock,
    });

    expect(response.status).toBe(200);
    const answer = syncStatusAnswerSchema.parse(await response.json());
    expect(answer.leagues).toEqual({ kind: "none" });
  } finally {
    await reader.close();
  }
});
