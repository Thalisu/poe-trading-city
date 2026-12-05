import type { Outcome, Violation } from "../gates/types.ts";
import type { Review, Severity } from "./review.ts";

const BLOCKING_SEVERITIES: ReadonlySet<Severity> = new Set(["medium", "high"]);

/** Turns a review into a gate outcome: medium and high findings block the merge, low ones do not. */
export function judgeReview(review: Review): Outcome {
  const violations: Violation[] = review.findings
    .filter((finding) => BLOCKING_SEVERITIES.has(finding.severity))
    .map((finding) => ({
      at: { kind: "line", file: finding.file, line: finding.line },
      rule: `${finding.reviewer}/${finding.severity}`,
      message: finding.message,
    }));
  const [first, ...rest] = violations;
  if (first === undefined) return { kind: "clean", warnings: [] };
  return { kind: "violations", violations: [first, ...rest], warnings: [] };
}
