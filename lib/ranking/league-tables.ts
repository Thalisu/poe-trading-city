import { toBaseCurrency } from "@/lib/economy/conversion";
import {
  type IsoDay,
  type ItemId,
  type LeagueDay,
  leagueDay,
  type Volume,
  volume,
} from "@/lib/economy/types";
import type {
  Change,
  Rank,
  RankedRow,
  RankingQuery,
  Reach,
  SeriesPoint,
} from "@/lib/ranking/contract";
import type { PivotHistory, RankingInputs } from "@/lib/store/league-store";

const MS_PER_DAY = 86_400_000;

export function leagueDayOf(dayZero: IsoDay, day: IsoDay): LeagueDay {
  return leagueDay(
    Math.round((Date.parse(day) - Date.parse(dayZero)) / MS_PER_DAY),
  );
}

export function reachOfInputs(inputs: RankingInputs, of: LeagueDay): Reach {
  return inputs.kind === "unstarted"
    ? { kind: "unstarted" }
    : reachOf(leagueDayOf(inputs.dayZero, inputs.lastDay), of);
}

export function reachOf(
  last: LeagueDay,
  of: LeagueDay,
): Exclude<Reach, { readonly kind: "unstarted" }> {
  return last < of ? { kind: "capped", last, of } : { kind: "full" };
}

export type LeagueTables = {
  readonly risers: readonly RankedRow[];
  readonly fallers: readonly RankedRow[];
  /** Items with data in the Window that were left out of both tables for the Volume floor. */
  readonly underFloor: ReadonlySet<ItemId>;
};

/** Ranks one League's inputs into risers and fallers; null when no item has a point or the Base currency is unsynced. */
export function rankLeague(
  inputs: Extract<RankingInputs, { kind: "read" }>,
  query: RankingQuery,
): LeagueTables | null {
  const { base } = inputs;
  if (base.kind === "unsynced") return null;
  const converted = inputs.items
    .map((item) => ({
      ...item,
      points: toBaseCurrency({ item: item.points, base }),
    }))
    .filter(({ points }) => points.length > 0);
  if (converted.length === 0) return null;
  const all = converted.map((item) =>
    unrankedRow(inputs.dayZero, item, query.volumeFloor),
  );
  const isKept = (row: RankedRow) =>
    query.lowVolume === "shown" || row.mark.kind === "normal";
  const rows = all.filter(isKept);
  const underFloor = new Set(
    all.filter((row) => !isKept(row)).map((row) => row.item.itemId),
  );
  const byChange = rows.toSorted((a, b) => b.change - a.change);
  return {
    risers: ranked(byChange.filter((row) => row.change >= 0)),
    fallers: ranked(byChange.filter((row) => row.change < 0).reverse()),
    underFloor,
  };
}

function seriesFromDayZero(
  dayZero: IsoDay,
  points: PivotHistory["points"],
): SeriesPoint[] {
  const rateByDay = new Map(
    points.map((point) => [leagueDayOf(dayZero, point.day), point.rate]),
  );
  const lastDay = Math.max(...rateByDay.keys());
  return Array.from({ length: lastDay + 1 }, (_, index) => {
    const day = leagueDay(index);
    const rate = rateByDay.get(day);
    return rate === undefined
      ? { kind: "no-data", day }
      : { kind: "rate", day, rate };
  });
}

export function unrankedRow(
  dayZero: IsoDay,
  { itemId, name, image, points }: PivotHistory,
  volumeFloor: Volume,
): RankedRow {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined)
    throw new RangeError(`Item ${itemId} has no points`);
  const firstDay = leagueDayOf(dayZero, first.day);
  const averageVolume = volume(
    points.reduce((sum, point) => sum + point.volume, 0) / points.length,
  );
  return {
    item: { itemId, name, image },
    rank: 0 as Rank,
    change: (last.rate / first.rate - 1) as Change,
    volume: averageVolume,
    series: seriesFromDayZero(dayZero, points),
    start:
      firstDay === 0 ? { kind: "day-zero" } : { kind: "late", first: firstDay },
    mark: averageVolume < volumeFloor ? { kind: "low" } : { kind: "normal" },
    chips: [],
  };
}

function ranked(rows: readonly RankedRow[]): RankedRow[] {
  return rows.map((row, index) => ({ ...row, rank: (index + 1) as Rank }));
}
