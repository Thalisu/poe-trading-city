import { readFloor } from "../coverage/floor.ts";
import {
  COVERAGE_METRICS,
  COVERAGE_SUMMARY_FILE,
  readCoverageSummary,
  type CoverageMetric,
  type CoverageTotals,
} from "../coverage/summary.ts";
import type { Gate, Violation } from "./types.ts";

type MetricDrop = {
  readonly metric: CoverageMetric;
  readonly floor: number;
  readonly value: number;
};

function dropsBelow(input: {
  current: CoverageTotals;
  floor: CoverageTotals;
}): readonly MetricDrop[] {
  const { current, floor } = input;
  return COVERAGE_METRICS.filter(
    (metric) => current[metric] < floor[metric],
  ).map((metric) => ({
    metric,
    floor: floor[metric],
    value: current[metric],
  }));
}

export const gate: Gate<"coverage"> = {
  id: "coverage",
  title: "Coverage",
  requires: [],
  async check(ctx) {
    const current = await readCoverageSummary(ctx);
    const floor = await readFloor({ env: ctx.env });
    switch (floor.kind) {
      case "no-floor":
        return { kind: "clean", warnings: [floor.reason] };
      case "floor": {
        const [first, ...rest] = dropsBelow({
          current,
          floor: floor.totals,
        }).map((drop): Violation => ({
          at: { kind: "line", file: COVERAGE_SUMMARY_FILE, line: 1 },
          rule: "coverage-below-floor",
          message: `${drop.metric} ${drop.value}% is below the floor ${drop.floor}% of run ${floor.run.url}`,
        }));
        if (first === undefined) return { kind: "clean", warnings: [] };
        return {
          kind: "violations",
          violations: [first, ...rest],
          warnings: [],
        };
      }
      default: {
        const _exhaustive: never = floor;
        return _exhaustive;
      }
    }
  },
};
