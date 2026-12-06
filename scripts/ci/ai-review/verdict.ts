import type { Outcome, Violation } from "../gates/types.ts";
import type { Review, Severity } from "./review.ts";

const BLOCKING_SEVERITIES: ReadonlySet<Severity> = new Set(["medium", "high"]);

/**
 * Turns a review into a gate outcome: medium and high findings block the merge, low ones do not.
 * Each low finding becomes a GitHub warning annotation in the outcome's `warnings`, in review order,
 * on both the `clean` and the `violations` outcome.
 */
export function judgeReview(review: Review): Outcome {
  const violations: Violation[] = review.findings
    .filter((finding) => BLOCKING_SEVERITIES.has(finding.severity))
    .map((finding) => ({
      at: { kind: "line", file: finding.file, line: finding.line },
      rule: `${finding.reviewer}/${finding.severity}`,
      message: finding.message,
    }));
  const warnings = review.findings
    .filter((finding) => !BLOCKING_SEVERITIES.has(finding.severity))
    .map(
      (finding) =>
        `::warning file=${finding.file},line=${finding.line},title=AI review: ${finding.reviewer}/${finding.severity}::${finding.message}`,
    );
  const [first, ...rest] = violations;
  if (first === undefined) return { kind: "clean", warnings };
  return { kind: "violations", violations: [first, ...rest], warnings };
}
