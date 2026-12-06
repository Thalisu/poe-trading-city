import type { Realm } from "@/lib/economy/types";
import type { Selection } from "@/lib/ranking/contract";
import type { LeagueReport } from "@/lib/store/contract";

const HARDCORE_MARKER = { poe1: "Hardcore ", poe2: "HC " } satisfies Record<
  Realm,
  string
>;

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

/** The Realm's Leagues in listing order: latest Day 0 first, a softcore League before its hardcore twin, then by name. */
export function inListingOrder(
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
