import { randomUUID } from "node:crypto";
import type { LeagueStanding, LeagueStart, Realm } from "@/lib/economy/types";

/** One day of an item's history against the League's Core primary; `day` counts days from Day 0. */
export type HistoryDay = { readonly day: number; readonly rate: number; readonly volume: number };

export type ItemSeed = {
  readonly itemId: string;
  readonly listed: boolean;
  readonly historySynced: boolean;
  /** Empty for an item with no history rows stored. */
  readonly history: readonly HistoryDay[];
};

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
 * `histories[i]` is the i-th listed item's history, stored only under a known `start`; items past its end have none.
 */
export function leagueWithItems(args: {
  realm: Realm;
  listed: number;
  synced: number;
  standing?: LeagueStanding;
  dataChangedAt?: Date;
  start?: LeagueStart;
  histories?: readonly (readonly HistoryDay[])[];
}): LeagueSeed {
  return {
    realm: args.realm,
    name: `E2E ${randomUUID()}`,
    standing: args.standing ?? "current",
    items: Array.from({ length: args.listed }, (_, index) => ({
      itemId: `item-${index}`,
      listed: true,
      historySynced: index < args.synced,
      history: args.histories?.[index] ?? [],
    })),
    dataChangedAt: args.dataChangedAt ?? null,
    start: args.start ?? { kind: "unread" },
  };
}
