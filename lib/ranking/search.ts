import type { BaseCurrency } from "@/lib/economy/conversion";
import { REALM_TYPES, type EconomyType } from "@/lib/economy/realms";
import { type LeagueDay, type LeagueName, leagueDay, type Realm, volume } from "@/lib/economy/types";
import type { RankingQuery, Selection } from "@/lib/ranking/contract";
import type { LeagueReport } from "@/lib/store/league-store";

/** The fixed initial Volume floor: an item whose average daily volume over the Window is under it is hidden unless low volume is shown. */
export const VOLUME_FLOOR = volume(10);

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

export type SearchParams = Readonly<Record<string, string | readonly string[] | undefined>>;

const BASES: readonly BaseCurrency[] = ["divine", "chaos", "exalted"];

function first(value: string | readonly string[] | undefined): string | undefined {
  return typeof value === "string" ? value : value?.[0];
}

function all(value: string | readonly string[] | undefined): readonly string[] {
  if (value === undefined) return [];
  return typeof value === "string" ? [value] : value;
}

/** Reads the screen's state from the URL, falling back to the defaults for anything missing or unknown. */
export function parseRankingSearch(params: SearchParams): RankingSearch {
  const realm: Realm = first(params.realm) === "poe2" ? "poe2" : "poe1";
  const baseParam = first(params.base);
  const base = BASES.find((candidate) => candidate === baseParam) ?? "divine";
  const typeParam = first(params.type);
  const type: EconomyType = REALM_TYPES[realm].find((candidate) => candidate === typeParam) ?? "Currency";
  const leagues = params.league === undefined ? "default" : all(params.league).filter((name) => name !== "").map((name) => name as LeagueName);
  const rankBy = first(params.rankBy);
  const upToParam = Number(first(params.upTo));
  const upTo = Number.isInteger(upToParam) && upToParam >= 1 && upToParam <= MAX_UP_TO ? leagueDay(upToParam) : DEFAULT_UP_TO;
  return {
    realm,
    base,
    type,
    leagues,
    rankBy: rankBy === undefined || rankBy === "" ? null : (rankBy as LeagueName),
    upTo,
    lowVolume: first(params.low) === "1" ? "shown" : "hidden",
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
  if (search.lowVolume === "shown") params.set("low", "1");
  const query = params.toString();
  return query === "" ? "/" : `/?${query}`;
}

function dayZeroOf(report: LeagueReport): string {
  return report.start.kind === "known" ? report.start.dayZero : "";
}

const isHardcore = (report: LeagueReport) => /\b(hardcore|hc)\b/i.test(report.league.name);

/** Latest Day 0 first, then softcore before hardcore, then by name. */
function byRecency(a: LeagueReport, b: LeagueReport): number {
  return (
    dayZeroOf(b).localeCompare(dayZeroOf(a)) ||
    Number(isHardcore(a)) - Number(isHardcore(b)) ||
    a.league.name.localeCompare(b.league.name)
  );
}

/** The Realm's current challenge League and the ended one before it, when the store holds them. */
export function defaultLeagues(reports: readonly LeagueReport[]): readonly LeagueName[] {
  const current = reports.filter((report) => report.standing === "current").toSorted(byRecency)[0];
  const previous = reports.filter((report) => report.standing === "ended").toSorted(byRecency)[0];
  return [current, previous].flatMap((report) => (report === undefined ? [] : [report.league.name]));
}

/** The Realm's Leagues in the order the controls list them: current first, then ended, most recent first. */
export function listedLeagues(reports: readonly LeagueReport[]): readonly LeagueReport[] {
  return reports.toSorted((a, b) => (a.standing === b.standing ? byRecency(a, b) : a.standing === "current" ? -1 : 1));
}

/** The selected Leagues, only those the Realm holds, in the order the controls list them. */
export function selectedLeagues(search: RankingSearch, reports: readonly LeagueReport[]): readonly LeagueName[] {
  const chosen = new Set(search.leagues === "default" ? defaultLeagues(reports) : search.leagues);
  return listedLeagues(reports)
    .map((report) => report.league.name)
    .filter((name) => chosen.has(name));
}

/** The ranking query the screen's state asks for; the "Rank by" League falls back to the first selected one. */
export function rankingQuery(search: RankingSearch, selected: readonly LeagueName[]): RankingQuery {
  const rankBy = search.rankBy !== null && selected.includes(search.rankBy) ? search.rankBy : selected[0];
  const leagues: Selection =
    rankBy === undefined ? { kind: "none" } : { kind: "some", rankBy, others: selected.filter((name) => name !== rankBy) };
  return {
    realm: search.realm,
    base: search.base,
    type: search.type,
    leagues,
    upTo: search.upTo,
    lowVolume: search.lowVolume,
    volumeFloor: VOLUME_FLOOR,
  };
}
