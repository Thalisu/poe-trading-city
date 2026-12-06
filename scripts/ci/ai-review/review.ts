import type { ReviewerId } from "./reviewers.ts";

export type Severity = "low" | "medium" | "high";

export type Finding = {
  readonly severity: Severity;
  readonly reviewer: ReviewerId;
  readonly file: string;
  readonly line: number;
  readonly message: string;
};

/** What the review step hands the comment step through `$RUNNER_TEMP/ai-review.json`. */
export type Review = {
  readonly pullRequest: number;
  readonly base: string;
  readonly head: string;
  readonly findings: readonly Finding[];
};
