import type { TypeEconomy } from "@/test/factories/poe-ninja";
import type { StoredHistoryRow } from "@/test/helpers/stored-rows";

/**
 * The history rows a sync of `economies` should store for `types`: one per item, pair and day poe.ninja serves,
 * core items included, the last point of a day kept when a pair serves the same day twice.
 */
export function servedHistory(
  economies: Record<string, TypeEconomy>,
  types: readonly string[],
): StoredHistoryRow[] {
  const rows = new Map<string, StoredHistoryRow>();
  for (const type of types) {
    const { overview, details } = economies[type];
    for (const item of [...overview.items, ...overview.core.items]) {
      for (const pair of details[item.detailsId].pairs) {
        for (const point of pair.history) {
          const day = point.timestamp.slice(0, 10);
          rows.set(`${item.id}|${pair.id}|${day}`, {
            itemId: item.id,
            pair: pair.id,
            day,
            rate: point.rate,
            volume: point.volumePrimaryValue,
          });
        }
      }
    }
  }
  return [...rows.values()];
}

/** Orders history rows by item, pair and day, so stored and served rows compare regardless of read order. */
export function byHistoryKey(a: StoredHistoryRow, b: StoredHistoryRow): number {
  return `${a.itemId}|${a.pair}|${a.day}`.localeCompare(
    `${b.itemId}|${b.pair}|${b.day}`,
  );
}
