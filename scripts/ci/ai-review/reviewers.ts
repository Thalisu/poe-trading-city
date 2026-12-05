import { matchesGlob } from "node:path";

/** Reviewer ids in run order. */
const REVIEWER_IDS = [
  "deploy-readiness",
  "testing-policy",
  "sync-resumability",
] as const;
export type ReviewerId = (typeof REVIEWER_IDS)[number];

export type ReviewerScope =
  | { readonly kind: "every-pull-request" }
  | {
      readonly kind: "mandatory-paths";
      readonly paths: readonly [string, ...string[]];
    };

export type Reviewer = {
  readonly id: ReviewerId;
  readonly prompt: string;
  /** Repository files appended to stdin after the prompt; the reviewer runs with --tools "" and can read nothing itself. */
  readonly references: readonly string[];
  readonly scope: ReviewerScope;
};

const REVIEWERS: { readonly [Id in ReviewerId]: Omit<Reviewer, "id"> } = {
  "deploy-readiness": {
    prompt: "scripts/ci/ai-review/reviewers/deploy-readiness.md",
    references: [],
    scope: { kind: "every-pull-request" },
  },
  "testing-policy": {
    prompt: "scripts/ci/ai-review/reviewers/testing-policy.md",
    references: [".claude/testing-policy/policy.md"],
    scope: {
      kind: "mandatory-paths",
      paths: [
        "**/*.test.ts",
        "**/*.test.tsx",
        "test/helpers/**",
        "test/mocks/**",
        "test/factories/**",
        "test/fixtures/**",
        "e2e/*.spec.ts",
        "e2e/pages/**",
        "e2e/data/**",
        "e2e/backend/**",
        "e2e/fixtures/**",
      ],
    },
  },
  "sync-resumability": {
    prompt: "scripts/ci/ai-review/reviewers/sync-resumability.md",
    references: [],
    scope: {
      kind: "mandatory-paths",
      paths: ["src/sync/**", ".github/workflows/sync.yml"],
    },
  },
};

function matches(path: string, pattern: string): boolean {
  return matchesGlob(path, pattern);
}

function meetsScope(
  scope: ReviewerScope,
  changedFiles: readonly string[],
): boolean {
  switch (scope.kind) {
    case "every-pull-request":
      return true;
    case "mandatory-paths":
      return changedFiles.some((file) =>
        scope.paths.some((pattern) => matches(file, pattern)),
      );
    default: {
      const _exhaustive: never = scope;
      return _exhaustive;
    }
  }
}

/** Returns, in run order, every reviewer whose scope the change to `changedFiles` meets: every-pull-request reviewers always, mandatory-paths reviewers when a changed path matches one of their patterns. */
export function reviewersFor(
  changedFiles: readonly string[],
): readonly Reviewer[] {
  return REVIEWER_IDS.filter((id) =>
    meetsScope(REVIEWERS[id].scope, changedFiles),
  ).map((id) => ({ id, ...REVIEWERS[id] }));
}
