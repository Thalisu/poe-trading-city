export type Brand<T, B extends string> = T & { readonly __brand: B };

export type Realm = "poe1" | "poe2";

export type LeagueName = Brand<string, "LeagueName">;

export type LeagueRef = { readonly realm: Realm; readonly name: LeagueName };

export type LeagueStanding = "current" | "ended";

export type ListedLeague = { readonly name: LeagueName; readonly standing: LeagueStanding };
