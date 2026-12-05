import type { Clock } from "@/lib/clock";
import { REALM_TYPES } from "@/lib/economy/realms";
import type { IsoDay, ItemId, LeagueRef, ListedLeague, Realm } from "@/lib/economy/types";
import { createPoeNinjaClient, type Fetch } from "@/lib/poe-ninja/client";
import type { IndexState, ItemDetails, Overview } from "@/lib/poe-ninja/schemas";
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

function dayZeroOf(overview: Overview, details: ItemDetails): IsoDay | undefined {
  let earliest: IsoDay | undefined;
  for (const pair of details.pairs) {
    if (pair.pair !== overview.corePair.primary) continue;
    for (const { day } of pair.points) if (earliest === undefined || day < earliest) earliest = day;
  }
  return earliest;
}

/**
 * Reads each realm's poe.ninja index-state and stores its economy and old economy leagues,
 * leaving out private leagues and the permanent Standard and Hardcore leagues. For each stored
 * league it also stores its Day 0 and the history of every item of every type of the realm's list.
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
    const leagues = selectLeagues(indexState);
    await args.store.recordListing({ realm, leagues });
    for (const { name } of leagues) {
      const league: LeagueRef = { realm, name };
      const synced = new Set<ItemId>();
      for (const [position, type] of REALM_TYPES[realm].entries()) {
        const overview = await client.overview({ realm, league: name, type });
        let secondaryDetails: ItemDetails | undefined;
        for (const item of overview.items) {
          if (synced.has(item.itemId)) continue;
          synced.add(item.itemId);
          const details = await client.details({ realm, league: name, type, detailsId: item.detailsId });
          await args.store.upsertItems({ league, type, items: [item] });
          await args.store.upsertItemHistory({ league, itemId: item.itemId, pairs: details.pairs });
          if (item.itemId === overview.corePair.secondary) secondaryDetails = details;
        }
        if (position !== 0 || !secondaryDetails) continue;
        const dayZero = dayZeroOf(overview, secondaryDetails);
        if (dayZero === undefined) continue;
        await args.store.recordDayZero({ league, corePair: overview.corePair, dayZero });
      }
    }
  }
}
