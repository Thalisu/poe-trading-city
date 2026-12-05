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

export type OverviewItem = { readonly itemId: ItemId; readonly detailsId: DetailsId; readonly name: string };

export type HistoryPoint = { readonly day: IsoDay; readonly rate: Rate; readonly volume: Volume };

export type PairHistory = { readonly pair: ItemId; readonly points: readonly HistoryPoint[] };
