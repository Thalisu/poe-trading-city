import type { BaseCurrency } from "@/lib/economy/conversion";
import type { EconomyType } from "@/lib/economy/realms";
import { type LeagueDay, type LeagueName, leagueDay, type Realm } from "@/lib/economy/types";
import type { RankingSelection } from "@/lib/ranking/selection";

export const DEFAULT_UP_TO = leagueDay(3);

export const MAX_UP_TO = 120;

/** The screen's state as the URL carries it; `leagues: "default"` means the visitor has not picked any yet. */
export type RankingSearch = {
  readonly realm: Realm;
  readonly base: BaseCurrency;
  readonly type: EconomyType;
  readonly leagues: "default" | readonly LeagueName[];
  readonly rankBy: LeagueName | null;
  readonly upTo: LeagueDay;
  readonly lowVolume: "hidden" | "shown";
};

/** The selected Leagues of a resolved selection, in the order the controls list them. */
export function checkedLeagues(selection: RankingSelection): readonly LeagueName[] {
  return [...selection.leagues.current, ...selection.leagues.ended].filter((choice) => choice.checked).map((choice) => choice.name);
}

/** The screen's state as a resolved selection holds it. */
export function searchOf(selection: RankingSelection): RankingSearch {
  const { query } = selection;
  return {
    realm: query.realm,
    base: query.base,
    type: query.type,
    leagues: checkedLeagues(selection),
    rankBy: query.leagues.kind === "some" ? query.leagues.rankBy : null,
    upTo: query.upTo,
    lowVolume: query.lowVolume,
  };
}

/** The URL of the screen in the given state; an empty league list is kept as `league=` so "none selected" survives a reload. */
export function rankingHref(search: RankingSearch): string {
  const params = new URLSearchParams();
  if (search.realm !== "poe1") params.set("realm", search.realm);
  if (search.base !== "divine") params.set("base", search.base);
  if (search.type !== "Currency") params.set("type", search.type);
  if (search.leagues !== "default") {
    if (search.leagues.length === 0) params.append("league", "");
    for (const league of search.leagues) params.append("league", league);
  }
  if (search.rankBy !== null) params.set("rankBy", search.rankBy);
  if (search.upTo !== DEFAULT_UP_TO) params.set("upTo", String(search.upTo));
  if (search.lowVolume === "shown") params.set("lowVolume", "shown");
  const query = params.toString();
  return query === "" ? "/" : `/?${query}`;
}
