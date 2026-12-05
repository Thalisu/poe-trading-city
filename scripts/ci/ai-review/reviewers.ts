export type ReviewerId = "deploy-readiness";

export type ReviewerScope = { readonly kind: "every-pull-request" };

export type Reviewer = {
  readonly id: ReviewerId;
  readonly prompt: string;
  readonly scope: ReviewerScope;
};

const REVIEWERS: readonly [Reviewer, ...Reviewer[]] = [
  {
    id: "deploy-readiness",
    prompt: "scripts/ci/ai-review/reviewers/deploy-readiness.md",
    scope: { kind: "every-pull-request" },
  },
];

/** Returns every reviewer whose scope covers a pull request changing `changedFiles`. */
export function reviewersFor(
  changedFiles: readonly string[],
): readonly [Reviewer, ...Reviewer[]] {
  void changedFiles;
  return REVIEWERS;
}
