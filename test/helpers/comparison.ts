import type {
  LeagueComparison,
  RankedRow,
  RankingQuery,
} from "@/lib/ranking/contract";
import { readRanking } from "@/lib/ranking/ranking";
import type { LeagueStore } from "@/lib/store/contract";

/** Ranks `query` and picks the row of `itemId` from its risers or fallers, throwing when it is not ranked. */
export async function rankedRow(args: {
  reader: Pick<LeagueStore, "rankingInputs">;
  query: RankingQuery;
  itemId: string;
}): Promise<RankedRow> {
  const { reader, query, itemId } = args;
  const ranking = await readRanking({ reader, query });
  if (ranking.kind !== "ranked")
    throw new Error(`expected a ranking, got ${ranking.kind}`);
  const row = [...ranking.risers, ...ranking.fallers].find(
    ({ item }) => item.itemId === itemId,
  );
  if (row === undefined) throw new Error(`expected ${itemId} to be ranked`);
  return row;
}

/** Keeps a traded League's Day 0, start, reach and series and drops its facts, so a series assertion is not pinned to them. */
export const withoutFacts = (comparison: LeagueComparison) =>
  comparison.kind === "traded"
    ? {
        kind: comparison.kind,
        league: comparison.league,
        dayZero: comparison.dayZero,
        start: comparison.start,
        reach: comparison.reach,
        series: comparison.series,
      }
    : comparison;
