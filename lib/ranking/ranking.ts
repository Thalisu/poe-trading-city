import { BASE_CURRENCY_ITEMS, toBaseCurrency } from "@/lib/economy/conversion";
import { type IsoDay, type LeagueDay, leagueDay, type Volume, volume } from "@/lib/economy/types";
import type { Change, Rank, Reach, RankedRow, RankingAnswer, RankingQuery, SeriesPoint } from "@/lib/ranking/contract";
import type { LeagueStore, PivotHistory } from "@/lib/store/league-store";

/** Ranks the type's items of the "Rank by" League by Change over the Window, with a rank chip per other selected League, reading the store only. */
export async function readRanking(args: {
  reader: Pick<LeagueStore, "rankingInputs">;
  query: RankingQuery;
}): Promise<RankingAnswer> {
  const { query, reader } = args;
  const { leagues } = query;
  switch (leagues.kind) {
    case "none":
      return { kind: "nothing-selected" };
    case "some": {
      const inputs = await reader.rankingInputs({
        league: { realm: query.realm, name: leagues.rankBy },
        type: query.type,
        throughDay: query.upTo,
        base: BASE_CURRENCY_ITEMS[query.base],
      });
      if (inputs.kind === "unstarted") {
        return { kind: "none-synced", league: leagues.rankBy, type: query.type };
      }
      const converted = inputs.items
        .map((item) => ({ ...item, points: toBaseCurrency({ item: item.points, base: inputs.base }) }))
        .filter(({ points }) => points.length > 0);
      if (converted.length === 0) {
        return { kind: "none-synced", league: leagues.rankBy, type: query.type };
      }
      const rows = converted
        .map((item) => unrankedRow(inputs.dayZero, item, query.volumeFloor))
        .filter((row) => query.lowVolume === "shown" || row.mark.kind === "normal");
      const byChange = rows.toSorted((a, b) => b.change - a.change);
      return {
        kind: "ranked",
        leagues: [{ league: leagues.rankBy, reach: reachOf(leagueDayOf(inputs.dayZero, inputs.lastDay), query.upTo) }],
        risers: ranked(byChange.filter((row) => row.change >= 0)),
        fallers: ranked(byChange.filter((row) => row.change < 0).reverse()),
      };
    }
  }
}

function reachOf(last: LeagueDay, of: LeagueDay): Reach {
  return last < of ? { kind: "capped", last, of } : { kind: "full" };
}

const MS_PER_DAY = 86_400_000;

function leagueDayOf(dayZero: IsoDay, day: IsoDay): LeagueDay {
  return leagueDay(Math.round((Date.parse(day) - Date.parse(dayZero)) / MS_PER_DAY));
}

function seriesFromDayZero(dayZero: IsoDay, points: PivotHistory["points"]): SeriesPoint[] {
  const rateByDay = new Map(points.map((point) => [leagueDayOf(dayZero, point.day), point.rate]));
  const lastDay = Math.max(...rateByDay.keys());
  return Array.from({ length: lastDay + 1 }, (_, index) => {
    const day = leagueDay(index);
    const rate = rateByDay.get(day);
    return rate === undefined ? { kind: "no-data", day } : { kind: "rate", day, rate };
  });
}

function unrankedRow(dayZero: IsoDay, { itemId, name, points }: PivotHistory, volumeFloor: Volume): RankedRow {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) throw new RangeError(`Item ${itemId} has no points`);
  const firstDay = leagueDayOf(dayZero, first.day);
  const averageVolume = volume(points.reduce((sum, point) => sum + point.volume, 0) / points.length);
  return {
    item: { itemId, name },
    rank: 0 as Rank,
    change: (last.rate / first.rate - 1) as Change,
    volume: averageVolume,
    series: seriesFromDayZero(dayZero, points),
    start: firstDay === 0 ? { kind: "day-zero" } : { kind: "late", first: firstDay },
    mark: averageVolume < volumeFloor ? { kind: "low" } : { kind: "normal" },
    chips: [],
  };
}

function ranked(rows: readonly RankedRow[]): RankedRow[] {
  return rows.map((row, index) => ({ ...row, rank: (index + 1) as Rank }));
}
