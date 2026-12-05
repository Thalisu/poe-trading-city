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
 * Every request is sent with the etag the store holds for an answer to its URL; an answer of
 * "unchanged" leaves what is stored as it is, and the sync goes on with the stored rows. The sync
 * hands answers, etags included, to the store, which writes them with the rows they validate.
 */
export async function syncRealms(args: {
  realms: readonly Realm[];
  fetch: Fetch;
  clock: Clock;
  store: LeagueStore;
}): Promise<void> {
  const { store } = args;
  const client = createPoeNinjaClient({ fetch: args.fetch, clock: args.clock });
  for (const realm of args.realms) {
    const listing = await client.indexState({ realm, etag: await store.listingEtag({ realm }) });
    let leagues: readonly LeagueRef[];
    if (listing.kind === "fresh") {
      const listed = selectLeagues(listing.value);
      await store.recordListing({ realm, leagues: listed, etag: listing.etag });
      leagues = listed.map(({ name }) => ({ realm, name }));
    } else {
      leagues = (await store.leagueStates({ realm })).map(({ league }) => league);
    }
    for (const league of leagues) {
      const synced = new Set<ItemId>();
      for (const [position, type] of REALM_TYPES[realm].entries()) {
        const overview = await client.overview({
          realm,
          league: league.name,
          type,
          etag: await store.overviewEtag({ league, type }),
        });
        await store.recordOverview({ league, type, answer: overview });
        for (const item of await store.typeItems({ league, type })) {
          if (synced.has(item.itemId)) continue;
          synced.add(item.itemId);
          const details = await client.details({
            realm,
            league: league.name,
            type,
            detailsId: item.detailsId,
            etag: item.etag,
          });
          if (position === 0 && overview.kind === "fresh" && details.kind === "fresh") {
            const { corePair } = overview.value;
            if (item.itemId === corePair.secondary) {
              const dayZero = dayZeroOf(overview.value, details.value);
              if (dayZero !== undefined) await store.recordDayZero({ league, corePair, dayZero });
            }
          }
          await store.recordItem({ league, itemId: item.itemId, answer: details });
        }
      }
    }
  }
}
