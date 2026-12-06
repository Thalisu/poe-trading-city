import type { IsoDay } from "@/lib/economy/types";

const anchor = { year: 2100, month: 2 };
const stepInMonths = 3;

/**
 * `n` distinct Day 0s, newest first: 2100-03-01, 2099-12-01, 2099-09-01, and on back 3 calendar months each.
 * Day 0s only order Leagues within one flow: a flow that reads a Realm's fresh-visit default holds that Realm alone
 * (`withSoleLeagues`), and every other flow names its Leagues in the address, so no Day 0 has to outrank another flow's.
 * The anchor and the step are fixed because compare-a-candidate's facts-table flow asserts the Day 0s it displays.
 */
export function dayZeros(n: number): IsoDay[] {
  return Array.from(
    { length: n },
    (_, index) =>
      new Date(Date.UTC(anchor.year, anchor.month - stepInMonths * index, 1))
        .toISOString()
        .slice(0, 10) as IsoDay,
  );
}
