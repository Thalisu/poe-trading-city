import type { Clock } from "@/lib/clock";
import type { ListedLeague, Realm } from "@/lib/economy/types";
import { createPoeNinjaClient, type Fetch } from "@/lib/poe-ninja/client";
import type { IndexState } from "@/lib/poe-ninja/schemas";
import type { LeagueStore } from "@/lib/store/league-store";

const permanentLeagues: ReadonlySet<string> = new Set(["Standard", "Hardcore"]);

function selectLeagues(indexState: IndexState): ListedLeague[] {
  const listed = [
    ...indexState.economyLeagues.map((league) => ({ league, standing: "current" as const })),
    ...indexState.oldEconomyLeagues.map((league) => ({ league, standing: "ended" as const })),
  ];
  return listed
    .filter(({ league }) => !league.isPrivate && !permanentLeagues.has(league.name))
    .map(({ league, standing }) => ({ name: league.name, standing }));
}

/**
 * Reads each realm's poe.ninja index-state and stores its economy and old economy leagues,
 * leaving out private leagues and the permanent Standard and Hardcore leagues.
 */
export async function syncRealms(args: {
  realms: readonly Realm[];
  fetch: Fetch;
  clock: Clock;
  store: LeagueStore;
}): Promise<void> {
  const client = createPoeNinjaClient({ fetch: args.fetch, clock: args.clock });
  for (const realm of args.realms) {
    const indexState = await client.indexState({ realm });
    await args.store.recordListing({ realm, leagues: selectLeagues(indexState) });
  }
}
