import type { HistoryPoint, ItemId, Rate } from "@/lib/economy/types";

export type BaseCurrency = "divine" | "chaos" | "exalted";

/** Each Base currency as poe.ninja names the item. */
export const BASE_CURRENCY_ITEMS: { readonly [C in BaseCurrency]: ItemId } = {
  divine: "divine" as ItemId,
  chaos: "chaos" as ItemId,
  exalted: "exalted" as ItemId,
};

/** The Base currency's daily rate against the League's Pivot currency. */
export type BaseInPivot =
  | { readonly kind: "is-pivot" }
  | { readonly kind: "rates"; readonly points: readonly HistoryPoint[] };

/** An item's points against the Pivot currency, as Base currency rates: each divided by the Base currency's rate in the Pivot on the same day. A day without a same-day Base rate drops out. */
export function toBaseCurrency(args: {
  item: readonly HistoryPoint[];
  base: BaseInPivot;
}): readonly HistoryPoint[] {
  const { item, base } = args;
  if (base.kind === "is-pivot") return item;
  const baseRates = new Map(
    base.points.map((point) => [point.day, point.rate]),
  );
  return item.flatMap((point) => {
    const baseRate = baseRates.get(point.day);
    if (baseRate === undefined) return [];
    return [
      {
        day: point.day,
        rate: (point.rate / baseRate) as Rate,
        volume: point.volume,
      },
    ];
  });
}
