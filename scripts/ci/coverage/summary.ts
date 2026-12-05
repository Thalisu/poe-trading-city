import { readFile } from "node:fs/promises";

import type { GateContext } from "../gates/types.ts";
import { isRecord } from "../lib/json.ts";

export const COVERAGE_METRICS = [
  "lines",
  "statements",
  "functions",
  "branches",
] as const;

export type CoverageMetric = (typeof COVERAGE_METRICS)[number];

export type CoverageTotals = { readonly [M in CoverageMetric]: number };

export const COVERAGE_SUMMARY_FILE = "coverage/coverage-summary.json";

/**
 * Reads the percentages of an istanbul json-summary `total`; throws naming `source` when one is
 * missing, and when the summary measured no line (`total.lines.total` is not a number or is 0).
 */
export function parseCoverageSummary(input: {
  json: unknown;
  source: string;
}): CoverageTotals {
  const { json, source } = input;
  if (!isRecord(json) || !isRecord(json.total))
    throw new Error(`${source} has no "total"`);
  const total = json.total;
  const pct = (metric: CoverageMetric): number => {
    const entry = total[metric];
    if (!isRecord(entry) || typeof entry.pct !== "number") {
      throw new Error(`${source} has no numeric pct for total.${metric}`);
    }
    return entry.pct;
  };
  const lines = total.lines;
  if (
    !isRecord(lines) ||
    typeof lines.total !== "number" ||
    lines.total === 0
  ) {
    throw new Error(
      `${source} measured no line (total.lines.total is ${String(isRecord(lines) ? lines.total : lines)})`,
    );
  }
  return {
    lines: pct("lines"),
    statements: pct("statements"),
    functions: pct("functions"),
    branches: pct("branches"),
  };
}

/** Reads the tree's coverage summary; throws naming `coverage/coverage-summary.json` when unreadable. */
export async function readCoverageSummary(
  ctx: Pick<GateContext, "treeFile">,
): Promise<CoverageTotals> {
  const path = ctx.treeFile(COVERAGE_SUMMARY_FILE);
  if (path === null) throw new Error(`${COVERAGE_SUMMARY_FILE} is missing`);
  let json: unknown;
  try {
    json = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${COVERAGE_SUMMARY_FILE} is not readable JSON: ${reason}`,
      { cause: error },
    );
  }
  return parseCoverageSummary({ json, source: COVERAGE_SUMMARY_FILE });
}
