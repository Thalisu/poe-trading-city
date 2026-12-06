import { z } from "zod";
import type { Clock } from "@/lib/clock";
import type { Fetch } from "@/lib/poe-ninja/client";
import { connectStore } from "@/lib/store/league-store";
import { syncRealms } from "@/lib/sync/sync-realms";

const envSchema = z.object({ DATABASE_URL: z.string().url() });

/**
 * Parses DATABASE_URL from `env`, connects the store, syncs poe1 and poe2, and closes the store
 * whether the sync resolves or rejects. Rejects with the parse error before connecting when
 * DATABASE_URL is missing or not a URL; otherwise passes syncRealms' rejection through.
 */
export async function runSync(args: {
  env: Readonly<Record<string, string | undefined>>;
  fetch: Fetch;
  clock: Clock;
}): Promise<void> {
  const { DATABASE_URL } = envSchema.parse(args.env);
  const store = connectStore({ databaseUrl: DATABASE_URL });
  try {
    await syncRealms({
      realms: ["poe1", "poe2"],
      fetch: args.fetch,
      clock: args.clock,
      store,
    });
  } finally {
    await store.close();
  }
}
