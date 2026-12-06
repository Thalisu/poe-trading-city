import type { Locator } from "@playwright/test";

/** A stretch of the overview's League-day axis, as shares of its width: 0 at Day 0, 1 at day N. */
export type AxisSpan = { readonly from: number; readonly to: number };

/** Where `first` starts and `last` ends along `frame`, as shares of `frame`'s width. Reads the boxes once. */
export async function spanWithin(
  first: Locator,
  last: Locator,
  frame: Locator,
): Promise<AxisSpan> {
  const [start, end, box] = await Promise.all([
    first.boundingBox(),
    last.boundingBox(),
    frame.boundingBox(),
  ]);
  if (start === null || end === null || box === null)
    throw new Error("A span on the overview's axis has no box");
  return {
    from: (start.x - box.x) / box.width,
    to: (end.x + end.width - box.x) / box.width,
  };
}
