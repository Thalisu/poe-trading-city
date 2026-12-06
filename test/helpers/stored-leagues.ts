import { connectStore } from "@/lib/store/league-store";
import type { Realm } from "@/test/factories/poe-ninja";
import { localSupabaseDatabaseUrl } from "@/test/helpers/local-database";

/** Every League stored in `realms`, read back through the store's `leagueStates`: its standing, Day 0 (null until known) and Core pair (null until read). */
export async function storedLeagues(realms: readonly Realm[]) {
  const reader = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const states = await Promise.all(
      realms.map((realm) => reader.leagueStates({ realm })),
    );
    return states.flat().map(({ league, standing, start }) => ({
      realm: league.realm,
      name: league.name,
      standing,
      dayZero: start.kind === "known" ? start.dayZero : null,
      corePair: start.kind === "unread" ? null : start.corePair,
    }));
  } finally {
    await reader.close();
  }
}
