import { readPullRequestEvent } from "../lib/pull-request-event.ts";
import type { Gate } from "./types.ts";

const COMMIT_TYPES = [
  "feat",
  "fix",
  "docs",
  "build",
  "chore",
  "refactor",
  "test",
  "ci",
  "perf",
] as const;

const EXPECTED_FORM = "type(scope): description";

const CONVENTIONAL_TITLE = new RegExp(
  `^(?:${COMMIT_TYPES.join("|")})(?:\\([^()]+\\))?: \\S[^\\r\\n\\u2028\\u2029]*$`,
);

export const gate: Gate<"pr-title"> = {
  id: "pr-title",
  title: "PR title",
  requires: [],
  async check(ctx) {
    const { title } = await readPullRequestEvent(ctx);
    if (CONVENTIONAL_TITLE.test(title)) return { kind: "clean", warnings: [] };
    return {
      kind: "rejected",
      reason: `${JSON.stringify(title)} is not ${EXPECTED_FORM}, with type one of ${COMMIT_TYPES.join(", ")}`,
    };
  },
};
