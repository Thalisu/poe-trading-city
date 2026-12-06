import { z } from "zod";
import type { BaseCurrency } from "@/lib/economy/conversion";
import { REALM_TYPES, type EconomyType } from "@/lib/economy/realms";
import {
  leagueDay,
  volume,
  type ItemId,
  type LeagueDay,
  type LeagueName,
  type Realm,
  type Volume,
} from "@/lib/economy/types";
import type { RankingQuery, Selection } from "@/lib/ranking/contract";
import type { LeagueReport, LeagueStore } from "@/lib/store/league-store";

/** The Next.js searchParams shape; it stops at readSelection's parse. */
export type AddressParams = Readonly<
  Record<string, string | readonly string[] | undefined>
>;

/** One entry of the Leagues select. */
export type LeagueChoice = {
  readonly name: LeagueName;
  readonly checked: boolean;
};

/** The Realm's Leagues in listing order: latest Day 0 first, a softcore League before its hardcore twin, then by name. */
export type LeagueGroups = {
  readonly current: readonly LeagueChoice[];
  readonly ended: readonly LeagueChoice[];
};

/** The "Up to day" stepper bounds. */
export type UpToRange = { readonly first: LeagueDay; readonly last: LeagueDay };

/** The address resolved against the Realm's stored Leagues: the query to rank, plus what the controls list. */
export type RankingSelection = {
  readonly query: RankingQuery;
  readonly types: readonly EconomyType[];
  readonly leagues: LeagueGroups;
  readonly upToRange: UpToRange;
  /**
   * The Window's end the address asks for, before it is bounded to the selected Leagues. Addresses written from this selection carry
   * it, so a Window bounded by a League still filling widens again as that League's newer days arrive.
   */
  readonly askedUpTo: LeagueDay;
  /** The item the overview panel compares, as the address names it; the panel opens only while it is a visible row. */
  readonly item: ItemId | undefined;
};

const DEFAULT_UP_TO: LeagueDay = leagueDay(3);

const VOLUME_FLOOR: Volume = volume(10);

function latestByDayZero(
  reports: readonly LeagueReport[],
): LeagueReport | undefined {
  let latest: LeagueReport | undefined;
  let latestDay = "";
  for (const report of reports) {
    const day = report.start.kind === "known" ? report.start.dayZero : "";
    if (latest === undefined || day > latestDay) {
      latest = report;
      latestDay = day;
    }
  }
  return latest;
}

const HARDCORE_MARKER = { poe1: "Hardcore ", poe2: "HC " } satisfies Record<
  Realm,
  string
>;

/**
 * The default Selection: the current League (latest Day 0) ranks, with the previous ended League
 * (latest known Day 0) beside it. A League whose name opens with the Realm's hardcore marker is a
 * hardcore twin and is never a default. With no current League the ended one ranks; with neither, none.
 */
export function defaultLeagues({
  realm,
  reports,
}: {
  realm: Realm;
  reports: readonly LeagueReport[];
}): Selection {
  const unmarked = reports.filter(
    ({ league }) => !league.name.startsWith(HARDCORE_MARKER[realm]),
  );
  const current = latestByDayZero(
    unmarked.filter(({ standing }) => standing === "current"),
  );
  const ended = latestByDayZero(
    unmarked.filter(
      ({ standing, start }) => standing === "ended" && start.kind === "known",
    ),
  );
  if (current !== undefined) {
    return {
      kind: "some",
      rankBy: current.league.name,
      others: ended === undefined ? [] : [ended.league.name],
    };
  }
  if (ended !== undefined)
    return { kind: "some", rankBy: ended.league.name, others: [] };
  return { kind: "none" };
}

function inListingOrder(
  realm: Realm,
  reports: readonly LeagueReport[],
): LeagueReport[] {
  const dayZeroOf = ({ start }: LeagueReport): string | undefined =>
    start.kind === "known" ? start.dayZero : undefined;
  const isHardcore = ({ league }: LeagueReport): boolean =>
    league.name.startsWith(HARDCORE_MARKER[realm]);
  return [...reports].sort((a, b) => {
    const dayA = dayZeroOf(a);
    const dayB = dayZeroOf(b);
    if (dayA !== dayB) {
      if (dayA === undefined) return 1;
      if (dayB === undefined) return -1;
      return dayA > dayB ? -1 : 1;
    }
    if (isHardcore(a) !== isHardcore(b)) return isHardcore(a) ? 1 : -1;
    if (a.league.name === b.league.name) return 0;
    return a.league.name < b.league.name ? -1 : 1;
  });
}

/** The selected Leagues in the order the controls list them, the order of the "Rank by" tabs. */
export function checkedLeagues(
  selection: RankingSelection,
): readonly LeagueName[] {
  return [...selection.leagues.current, ...selection.leagues.ended]
    .filter((choice) => choice.checked)
    .map((choice) => choice.name);
}

function isSelected(selection: Selection, name: LeagueName): boolean {
  return (
    selection.kind === "some" &&
    (selection.rankBy === name || selection.others.includes(name))
  );
}

/** One change to a selection, written into the address by selectionHref. */
export type SelectionChange =
  | { readonly kind: "realm"; readonly realm: Realm }
  | { readonly kind: "base"; readonly base: BaseCurrency }
  | { readonly kind: "type"; readonly type: EconomyType }
  | { readonly kind: "check"; readonly league: LeagueName }
  | { readonly kind: "uncheck"; readonly league: LeagueName }
  | { readonly kind: "up-to"; readonly day: LeagueDay }
  | { readonly kind: "rank-by"; readonly league: LeagueName }
  | {
      readonly kind: "low-volume";
      readonly lowVolume: RankingQuery["lowVolume"];
    }
  | { readonly kind: "open"; readonly item: ItemId }
  | { readonly kind: "close" };

const firstOf = (value: unknown): unknown =>
  Array.isArray(value) ? value[0] : value;

const addressSchema = z.object({
  realm: z.preprocess(firstOf, z.enum(["poe1", "poe2"]).catch("poe1")),
  base: z.preprocess(
    firstOf,
    z.enum(["divine", "chaos", "exalted"]).catch("divine"),
  ),
  type: z.preprocess(firstOf, z.string().optional().catch(undefined)),
  league: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .catch(undefined),
  rankBy: z.preprocess(firstOf, z.string().optional().catch(undefined)),
  upTo: z.preprocess(
    firstOf,
    z
      .string()
      .regex(/^[0-9]+$/)
      .transform(Number)
      .pipe(z.number().int().min(1))
      .catch(DEFAULT_UP_TO),
  ),
  lowVolume: z.preprocess(firstOf, z.enum(["hidden", "shown"]).catch("hidden")),
  item: z.preprocess(firstOf, z.string().min(1).optional().catch(undefined)),
});

function readLeagues({
  league,
  rankBy,
  realm,
  reports,
}: {
  league: string | string[] | undefined;
  rankBy: string | undefined;
  realm: Realm;
  reports: readonly LeagueReport[];
}): Selection {
  if (league === undefined) return defaultLeagues({ realm, reports });
  const given = typeof league === "string" ? [league] : league;
  const kept: LeagueName[] = [];
  for (const name of given) {
    const held = reports.find((report) => report.league.name === name);
    if (held !== undefined && !kept.includes(held.league.name))
      kept.push(held.league.name);
  }
  const first = kept[0];
  if (first === undefined) return { kind: "none" };
  const ranked = kept.find((name) => name === rankBy) ?? first;
  return {
    kind: "some",
    rankBy: ranked,
    others: kept.filter((name) => name !== ranked),
  };
}

/** Resolves an address against the Realm's stored Leagues into the query to rank and the controls' options. */
export async function readSelection({
  reader,
  params,
}: {
  reader: Pick<LeagueStore, "leagueReports">;
  params: AddressParams;
}): Promise<RankingSelection> {
  const address = addressSchema.parse(params);
  const realm = address.realm;
  const types = REALM_TYPES[realm];
  const reports = await reader.leagueReports({ realm });
  const leagues = readLeagues({
    league: address.league,
    rankBy: address.rankBy,
    realm,
    reports,
  });
  const selectedNames =
    leagues.kind === "some" ? [leagues.rankBy, ...leagues.others] : [];
  const longest = Math.max(
    1,
    ...reports
      .filter(({ league }) => selectedNames.includes(league.name))
      .map(({ lastLeagueDay }) => lastLeagueDay),
  );
  const first = leagueDay(1);
  const last =
    leagues.kind === "some" ? leagueDay(longest) : leagueDay(address.upTo);
  const query: RankingQuery = {
    realm,
    base: address.base,
    type: types.find((type) => type === address.type) ?? types[0],
    leagues,
    upTo: leagueDay(Math.min(Math.max(address.upTo, first), last)),
    lowVolume: address.lowVolume,
    volumeFloor: VOLUME_FLOOR,
  };
  const choicesOf = (
    standing: LeagueReport["standing"],
  ): readonly LeagueChoice[] =>
    inListingOrder(realm, reports)
      .filter((report) => report.standing === standing)
      .map(({ league }) => ({
        name: league.name,
        checked: isSelected(query.leagues, league.name),
      }));
  return {
    query,
    types,
    leagues: { current: choicesOf("current"), ended: choicesOf("ended") },
    upToRange: { first, last },
    askedUpTo: leagueDay(address.upTo),
    item: address.item as ItemId | undefined,
  };
}

export type LeagueChange = Extract<
  SelectionChange,
  { kind: "check" | "uncheck" | "rank-by" }
>;

function selectedNames(query: RankingQuery): readonly LeagueName[] {
  return query.leagues.kind === "some"
    ? [query.leagues.rankBy, ...query.leagues.others]
    : [];
}

function leaguesAfter(
  selection: RankingSelection,
  change: LeagueChange,
): {
  readonly names: readonly LeagueName[];
  readonly rankBy: LeagueName | undefined;
} {
  const current = selectedNames(selection.query);
  const rankBy =
    selection.query.leagues.kind === "some"
      ? selection.query.leagues.rankBy
      : undefined;
  switch (change.kind) {
    case "check":
      return {
        names: current.includes(change.league)
          ? current
          : [...current, change.league],
        rankBy: rankBy ?? change.league,
      };
    case "uncheck": {
      const names = current.filter((name) => name !== change.league);
      if (rankBy !== change.league) return { names, rankBy };
      const next = [
        ...selection.leagues.current,
        ...selection.leagues.ended,
      ].find(({ name }) => names.includes(name));
      return { names, rankBy: next?.name };
    }
    case "rank-by":
      return {
        names: [
          change.league,
          ...current.filter((name) => name !== change.league),
        ],
        rankBy: change.league,
      };
    default: {
      const _exhaustive: never = change;
      return _exhaustive;
    }
  }
}

/**
 * The selection after checking, unchecking or ranking by one League, as the address selectionHref writes for that change reopens it.
 * The controls show it while that address loads, so a second change made meanwhile builds on the first.
 */
export function applyLeagueChange({
  selection,
  change,
}: {
  selection: RankingSelection;
  change: LeagueChange;
}): RankingSelection {
  const { names, rankBy } = leaguesAfter(selection, change);
  const leagues: Selection =
    rankBy === undefined
      ? { kind: "none" }
      : {
          kind: "some",
          rankBy,
          others: names.filter((name) => name !== rankBy),
        };
  const mark = (choices: readonly LeagueChoice[]) =>
    choices.map((choice) => ({
      ...choice,
      checked: names.includes(choice.name),
    }));
  return {
    ...selection,
    query: { ...selection.query, leagues },
    leagues: {
      current: mark(selection.leagues.current),
      ended: mark(selection.leagues.ended),
    },
  };
}

/**
 * The address of the selection after one change. readSelection on it, with the store unchanged, reopens that selection.
 * A Realm switch omits the Leagues and "Rank by", so they read as the new Realm's defaults, and closes the overview, since the
 * other Realm holds other items. Every other change keeps the open item, which stays open while it is a visible row.
 */
export function selectionHref({
  selection,
  change,
}: {
  selection: RankingSelection;
  change: SelectionChange;
}): string {
  const { query } = selection;
  let { realm, base, type, lowVolume } = query;
  let upTo: LeagueDay = selection.askedUpTo;
  let names = selectedNames(query);
  let rankBy = query.leagues.kind === "some" ? query.leagues.rankBy : undefined;
  let writesLeagues = true;
  let item = selection.item;
  switch (change.kind) {
    case "realm":
      realm = change.realm;
      writesLeagues = false;
      item = undefined;
      break;
    case "base":
      base = change.base;
      break;
    case "type":
      type = change.type;
      break;
    case "up-to":
      upTo = change.day;
      break;
    case "low-volume":
      lowVolume = change.lowVolume;
      break;
    case "check":
    case "uncheck":
    case "rank-by":
      ({ names, rankBy } = leaguesAfter(selection, change));
      break;
    case "open":
      item = change.item;
      break;
    case "close":
      item = undefined;
      break;
    default: {
      const _exhaustive: never = change;
      return _exhaustive;
    }
  }
  const search = new URLSearchParams({ realm, base, type });
  if (writesLeagues) {
    if (names.length === 0) search.append("league", "");
    for (const name of names) search.append("league", name);
    if (rankBy !== undefined) search.set("rankBy", rankBy);
  }
  search.set("upTo", String(upTo));
  search.set("lowVolume", lowVolume);
  if (item !== undefined) search.set("item", item);
  return `?${search}`;
}
