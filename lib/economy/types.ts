export type Brand<T, B extends string> = T & { readonly __brand: B };

export type Realm = "poe1" | "poe2";

export type LeagueName = Brand<string, "LeagueName">;

export type LeagueRef = { readonly realm: Realm; readonly name: LeagueName };

export type LeagueStanding = "current" | "ended";

export type ListedLeague = { readonly name: LeagueName; readonly standing: LeagueStanding };

export type ItemId = Brand<string, "ItemId">;

export type DetailsId = Brand<string, "DetailsId">;

export type IsoDay = Brand<string, "IsoDay">;

export type Rate = Brand<number, "Rate">;

export type Volume = Brand<number, "Volume">;

export type CorePair = { readonly primary: ItemId; readonly secondary: ItemId };

/** The League's Core pair and Day 0 as far as known: "unread" means no overview is recorded yet. */
export type LeagueStart =
  | { readonly kind: "unread" }
  | { readonly kind: "awaiting-day-zero"; readonly corePair: CorePair }
  | { readonly kind: "known"; readonly corePair: CorePair; readonly dayZero: IsoDay };

export type OverviewItem = { readonly itemId: ItemId; readonly detailsId: DetailsId; readonly name: string };

export type HistoryPoint = { readonly day: IsoDay; readonly rate: Rate; readonly volume: Volume };

export type PairHistory = { readonly pair: ItemId; readonly points: readonly HistoryPoint[] };
