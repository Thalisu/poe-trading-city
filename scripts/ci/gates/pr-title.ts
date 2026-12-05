import { readPullRequestEvent } from "../lib/pull-request-event.ts";
import type { Gate } from "./types.ts";

const COMMIT_TYPES = ["feat", "fix", "docs", "build", "chore", "refactor", "test", "ci", "perf"] as const;

const CONVENTIONAL_TITLE = new RegExp(`^(?:${COMMIT_TYPES.join("|")})(?:\\([^()]+\\))?: \\S`);

export const gate: Gate<"pr-title"> = {
  id: "pr-title",
  title: "PR title",
  async check(ctx) {
    const { title } = await readPullRequestEvent(ctx);
    if (CONVENTIONAL_TITLE.test(title)) return { kind: "clean", warnings: [] };
    return { kind: "cannot-run", cause: `not yet judged: ${JSON.stringify(title)}` };
  },
};
