import { BASE_CURRENCY_ITEMS, toBaseCurrency } from "@/lib/economy/conversion";
import { type IsoDay, type ItemId, type LeagueDay, type LeagueName, leagueDay, type Volume, volume } from "@/lib/economy/types";
import type { Change, Rank, RankChip, Reach, RankedRow, RankingAnswer, RankingQuery, SeriesPoint } from "@/lib/ranking/contract";
import type { LeagueStore, PivotHistory, RankingInputs } from "@/lib/store/league-store";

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
      const readLeague = (league: LeagueName) =>
        reader.rankingInputs({
          league: { realm: query.realm, name: league },
          type: query.type,
          throughDay: query.upTo,
          base: BASE_CURRENCY_ITEMS[query.base],
        });
      const [inputs, ...otherInputs] = await Promise.all([leagues.rankBy, ...leagues.others].map(readLeague));
      if (inputs === undefined || inputs.kind === "unstarted") {
        return { kind: "none-synced", league: leagues.rankBy, type: query.type };
      }
      const tables = rankLeague(inputs, query);
      if (tables === null) {
        return { kind: "none-synced", league: leagues.rankBy, type: query.type };
      }
      const otherTables = otherInputs.map((other) => (other.kind === "unstarted" ? null : rankLeague(other, query)));
      const withChips = (rows: readonly RankedRow[]): RankedRow[] =>
        rows.map((row) => ({
          ...row,
          chips: leagues.others.map((league, index) => chipFor(league, otherTables[index] ?? null, row.item.itemId)),
        }));
      return {
        kind: "ranked",
        leagues: [
          { league: leagues.rankBy, reach: reachOfInputs(inputs, query.upTo) },
          ...leagues.others.map((league, index) => ({
            league,
            reach: reachOfInputs(otherInputs[index] ?? { kind: "unstarted" }, query.upTo),
          })),
        ],
        risers: withChips(tables.risers),
        fallers: withChips(tables.fallers),
      };
    }
  }
}

type LeagueTables = {
  readonly risers: readonly RankedRow[];
  readonly fallers: readonly RankedRow[];
  /** Items with data in the Window that were left out of both tables for the Volume floor. */
  readonly underFloor: ReadonlySet<ItemId>;
};

/** Ranks one League's inputs into risers and fallers; null when no item has a point. */
function rankLeague(inputs: Extract<RankingInputs, { kind: "read" }>, query: RankingQuery): LeagueTables | null {
  const converted = inputs.items
    .map((item) => ({ ...item, points: toBaseCurrency({ item: item.points, base: inputs.base }) }))
    .filter(({ points }) => points.length > 0);
  if (converted.length === 0) return null;
  const all = converted.map((item) => unrankedRow(inputs.dayZero, item, query.volumeFloor));
  const isKept = (row: RankedRow) => query.lowVolume === "shown" || row.mark.kind === "normal";
  const rows = all.filter(isKept);
  const underFloor = new Set(all.filter((row) => !isKept(row)).map((row) => row.item.itemId));
  const byChange = rows.toSorted((a, b) => b.change - a.change);
  return {
    risers: ranked(byChange.filter((row) => row.change >= 0)),
    fallers: ranked(byChange.filter((row) => row.change < 0).reverse()),
    underFloor,
  };
}

function chipFor(league: LeagueName, tables: LeagueTables | null, itemId: ItemId): RankChip {
  if (tables !== null) {
    for (const table of ["risers", "fallers"] as const) {
      const found = tables[table].find((row) => row.item.itemId === itemId);
      if (found !== undefined) return { kind: "ranked", league, rank: found.rank, table, mark: found.mark };
    }
    if (tables.underFloor.has(itemId)) return { kind: "under-floor", league };
  }
  return { kind: "not-traded", league };
}

function reachOfInputs(inputs: RankingInputs, of: LeagueDay): Reach {
  return inputs.kind === "unstarted" ? { kind: "unstarted" } : reachOf(leagueDayOf(inputs.dayZero, inputs.lastDay), of);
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
