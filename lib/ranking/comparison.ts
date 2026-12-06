import { BASE_CURRENCY_ITEMS, toBaseCurrency } from "@/lib/economy/conversion";
import {
  type ItemId,
  type LeagueName,
  type Rate,
  leagueDay,
} from "@/lib/economy/types";
import type {
  ComparedPoint,
  ComparisonAnswer,
  Index,
  ItemStart,
  LeagueFacts,
  LeagueComparison,
  RankedItem,
  RankingQuery,
  Standing,
  Table,
} from "@/lib/ranking/contract";
import {
  leagueDayOf,
  rankLeague,
  reachOf,
  unrankedRow,
} from "@/lib/ranking/league-tables";
import type { LeagueStore, RankingInputs } from "@/lib/store/league-store";

/** Compares one item of the ranked type across every selected League over the query's Window, reading the store only. */
export async function readComparison(args: {
  reader: Pick<LeagueStore, "rankingInputs">;
  query: RankingQuery;
  item: ItemId;
}): Promise<ComparisonAnswer> {
  const { query, reader, item } = args;
  const { leagues } = query;
  switch (leagues.kind) {
    case "none":
      return { kind: "nothing-selected" };
    case "some": {
      const names = [leagues.rankBy, ...leagues.others];
      const inputs = await Promise.all(
        names.map((league) =>
          reader.rankingInputs({
            league: { realm: query.realm, name: league },
            type: query.type,
            throughDay: query.upTo,
            base: BASE_CURRENCY_ITEMS[query.base],
          }),
        ),
      );
      const rankByInputs = inputs[0];
      if (
        rankByInputs?.kind === "read" &&
        rankByInputs.base.kind === "unsynced"
      ) {
        return {
          kind: "base-unsynced",
          league: leagues.rankBy,
          base: query.base,
        };
      }
      const [first, ...rest] = names.map((league, index) =>
        compareLeague(league, inputs[index], item, query),
      );
      if (first === undefined)
        throw new RangeError("A selection holds at least one League");
      const all = [first, ...rest];
      const held = all.find((entry) => entry.held !== undefined)?.held;
      if (held === undefined)
        throw new Error(`Item ${item} has no data in any selected League`);
      const comparisons: [LeagueComparison, ...LeagueComparison[]] = [
        first.comparison,
        ...rest.map(({ comparison }) => comparison),
      ];
      const rankByTable = rankedTable(first.comparison);
      if (rankByTable === undefined)
        return { kind: "not-ranked", league: first.comparison.league };
      return {
        kind: "compared",
        item: { itemId: item, name: held.name, image: held.image },
        leagues: comparisons,
        verdict:
          leagues.others.length === 0
            ? { kind: "only", league: leagues.rankBy }
            : {
                kind: "agreement",
                direction: rankByTable === "risers" ? "rose" : "fell",
                agreeing: comparisons.filter(
                  (comparison) => rankedTable(comparison) === rankByTable,
                ).length,
                of: comparisons.length,
              },
      };
    }
  }
}

function rankedTable(comparison: LeagueComparison): Table | undefined {
  if (comparison.kind !== "traded") return undefined;
  const { standing } = comparison.facts;
  return standing.kind === "ranked" ? standing.table : undefined;
}

function compareLeague(
  league: LeagueName,
  inputs: RankingInputs | undefined,
  item: ItemId,
  query: RankingQuery,
): {
  held: Pick<RankedItem, "name" | "image"> | undefined;
  comparison: LeagueComparison;
} {
  if (inputs === undefined)
    throw new RangeError(`League ${league} was not read`);
  if (inputs.kind === "unstarted")
    return { held: undefined, comparison: { kind: "not-started", league } };
  const { base } = inputs;
  if (base.kind === "unsynced")
    return { held: undefined, comparison: { kind: "base-unsynced", league } };
  const reach = reachOf(
    leagueDayOf(inputs.dayZero, inputs.lastDay),
    query.upTo,
  );
  const history = inputs.items.find((candidate) => candidate.itemId === item);
  const points =
    history === undefined ? [] : toBaseCurrency({ item: history.points, base });
  const rateByDay = new Map(
    points.map((point) => [leagueDayOf(inputs.dayZero, point.day), point.rate]),
  );
  const firstPoint = points[0];
  if (history === undefined || firstPoint === undefined) {
    return {
      held: undefined,
      comparison: {
        kind: "not-traded",
        league,
        dayZero: inputs.dayZero,
        reach,
      },
    };
  }
  const anchor = firstPoint.rate;
  const firstDay = leagueDayOf(inputs.dayZero, firstPoint.day);
  const start: ItemStart =
    firstDay > 0 ? { kind: "late", first: firstDay } : { kind: "day-zero" };
  const lastShown = reach.kind === "capped" ? reach.last : query.upTo;
  const series = Array.from(
    { length: lastShown + 1 },
    (_, offset): ComparedPoint => {
      const day = leagueDay(offset);
      const rate: Rate | undefined = rateByDay.get(day);
      return rate === undefined
        ? { kind: "no-data", day }
        : { kind: "rate", day, rate, index: ((rate / anchor) * 100) as Index };
    },
  );
  const lastPoint = points[points.length - 1] ?? firstPoint;
  const { change, volume } = unrankedRow(
    inputs.dayZero,
    { ...history, points },
    query.volumeFloor,
  );
  const tables = rankLeague(inputs, query);
  let standing: Standing = { kind: "under-floor" };
  for (const table of ["risers", "fallers"] as const) {
    const found = tables?.[table].find((row) => row.item.itemId === item);
    if (found !== undefined)
      standing = { kind: "ranked", rank: found.rank, table, mark: found.mark };
  }
  const facts: LeagueFacts = {
    first: { day: firstDay, rate: firstPoint.rate },
    last: {
      day: leagueDayOf(inputs.dayZero, lastPoint.day),
      rate: lastPoint.rate,
    },
    change,
    standing,
    volume,
  };
  return {
    held: { name: history.name, image: history.image },
    comparison: {
      kind: "traded",
      league,
      dayZero: inputs.dayZero,
      series,
      start,
      reach,
      facts,
    },
  };
}
