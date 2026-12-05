import { REALM_TYPES, type EconomyType } from "@/lib/economy/realms";
import { leagueDay, volume, type LeagueDay, type LeagueName, type Realm, type Volume } from "@/lib/economy/types";
import type { RankingQuery, Selection } from "@/lib/ranking/contract";
import type { LeagueReport, LeagueStore } from "@/lib/store/league-store";

/** The Next.js searchParams shape; it stops at readSelection's parse. */
export type AddressParams = Readonly<Record<string, string | readonly string[] | undefined>>;

/** One entry of the Leagues select. */
export type LeagueChoice = { readonly name: LeagueName; readonly checked: boolean };

export type LeagueGroups = { readonly current: readonly LeagueChoice[]; readonly ended: readonly LeagueChoice[] };

/** The "Up to day" stepper bounds. */
export type UpToRange = { readonly first: LeagueDay; readonly last: LeagueDay };

/** The address resolved against the Realm's stored Leagues: the query to rank, plus what the controls list. */
export type RankingSelection = {
  readonly query: RankingQuery;
  readonly types: readonly EconomyType[];
  readonly leagues: LeagueGroups;
  readonly upToRange: UpToRange;
};

export const DEFAULT_UP_TO: LeagueDay = leagueDay(3);

export const VOLUME_FLOOR: Volume = volume(10);

function latestByDayZero(reports: readonly LeagueReport[]): LeagueReport | undefined {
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

const HARDCORE_MARKER = { poe1: "Hardcore ", poe2: "HC " } satisfies Record<Realm, string>;

/**
 * The default Selection: the current League (latest Day 0) ranks, with the previous ended League
 * (latest known Day 0) beside it. A League whose name opens with the Realm's hardcore marker is a
 * hardcore twin and is never a default. With no current League the ended one ranks; with neither, none.
 */
export function defaultLeagues({ realm, reports }: { realm: Realm; reports: readonly LeagueReport[] }): Selection {
  const unmarked = reports.filter(({ league }) => !league.name.startsWith(HARDCORE_MARKER[realm]));
  const current = latestByDayZero(unmarked.filter(({ standing }) => standing === "current"));
  const ended = latestByDayZero(unmarked.filter(({ standing, start }) => standing === "ended" && start.kind === "known"));
  if (current !== undefined) {
    return { kind: "some", rankBy: current.league.name, others: ended === undefined ? [] : [ended.league.name] };
  }
  if (ended !== undefined) return { kind: "some", rankBy: ended.league.name, others: [] };
  return { kind: "none" };
}

function isSelected(selection: Selection, name: LeagueName): boolean {
  return selection.kind === "some" && (selection.rankBy === name || selection.others.includes(name));
}

/** Resolves an address against the Realm's stored Leagues into the query to rank and the controls' options. */
export async function readSelection({
  reader,
}: {
  reader: Pick<LeagueStore, "leagueReports">;
  params: AddressParams;
}): Promise<RankingSelection> {
  const realm: Realm = "poe1";
  const types = REALM_TYPES[realm];
  const reports = await reader.leagueReports({ realm });
  const query: RankingQuery = {
    realm,
    base: "divine",
    type: types[0],
    leagues: defaultLeagues({ realm, reports }),
    upTo: DEFAULT_UP_TO,
    lowVolume: "hidden",
    volumeFloor: VOLUME_FLOOR,
  };
  const choicesOf = (standing: LeagueReport["standing"]): readonly LeagueChoice[] =>
    reports
      .filter((report) => report.standing === standing)
      .map(({ league }) => ({ name: league.name, checked: isSelected(query.leagues, league.name) }));
  return {
    query,
    types,
    leagues: { current: choicesOf("current"), ended: choicesOf("ended") },
    upToRange: { first: leagueDay(1), last: query.upTo },
  };
}
