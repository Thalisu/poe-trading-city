import { randomUUID } from "node:crypto";
import type { LeagueStanding, LeagueStart, Realm } from "@/lib/economy/types";

export type ItemSeed = { readonly itemId: string; readonly listed: boolean; readonly historySynced: boolean };

export type LeagueSeed = {
  readonly realm: Realm;
  readonly name: string;
  readonly standing: LeagueStanding;
  readonly items: readonly ItemSeed[];
  /** When the League's data last changed; null for a League with no history stored. */
  readonly dataChangedAt: Date | null;
  /** The League's Core pair and Day 0 as stored on `leagues`. */
  readonly start: LeagueStart;
};

/**
 * A League under a name unique to this call, so flows sharing the local database never read or
 * remove each other's rows; `listed` items are listed, the first `synced` of them have their history captured.
 * `dataChangedAt` defaults to null, a League with no history stored; `start` defaults to a Core pair not read yet.
 */
export function leagueWithItems(args: {
  realm: Realm;
  listed: number;
  synced: number;
  standing?: LeagueStanding;
  dataChangedAt?: Date;
  start?: LeagueStart;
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
    dataChangedAt: args.dataChangedAt ?? null,
    start: args.start ?? { kind: "unread" },
  };
}
