import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { GateContext } from "../gates/types.ts";
import type { Review } from "./review.ts";

/** Returns the path of the review file in `RUNNER_TEMP`; throws when it is not set. */
export function reviewFilePath(env: GateContext["env"]): string {
  const runnerTemp = env.RUNNER_TEMP;
  if (!runnerTemp) {
    throw new Error("RUNNER_TEMP is not set");
  }
  return join(runnerTemp, "ai-review.json");
}

/** Writes `review` as JSON to `path`. */
export async function writeReview(path: string, review: Review): Promise<void> {
  await writeFile(path, JSON.stringify(review), "utf8");
}
