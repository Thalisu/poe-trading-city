import { randomUUID } from "node:crypto";
import type { LeagueStanding, Realm } from "@/lib/economy/types";

export type ItemSeed = { readonly itemId: string; readonly listed: boolean; readonly historySynced: boolean };

export type LeagueSeed = {
  readonly realm: Realm;
  readonly name: string;
  readonly standing: LeagueStanding;
  readonly items: readonly ItemSeed[];
};

/**
 * A League under a name unique to this call, so flows sharing the local database never read or
 * remove each other's rows; `listed` items are listed, the first `synced` of them have their history captured.
 */
export function leagueWithItems(args: {
  realm: Realm;
  listed: number;
  synced: number;
  standing?: LeagueStanding;
}): LeagueSeed {
  return {
    realm: args.realm,
    name: `E2E ${randomUUID()}`,
    standing: args.standing ?? "current",
    items: Array.from({ length: args.listed }, (_, index) => ({
      itemId: `item-${index}`,
      listed: true,
      historySynced: index < args.synced,
    })),
  };
}
