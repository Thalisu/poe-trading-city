import { askReviewer } from "../ai-review/claude.ts";
import { readChangedFiles, readPullRequestDiff } from "../ai-review/diff.ts";
import { reviewersFor } from "../ai-review/reviewers.ts";
import { readPullRequestCommits } from "../lib/pull-request-event.ts";
import type { Gate } from "./types.ts";

export const gate: Gate<"ai-review"> = {
  id: "ai-review",
  title: "AI review",
  requires: [],
  async check(ctx) {
    const oauthToken = ctx.env.CLAUDE_CODE_OAUTH_TOKEN;
    if (!oauthToken) {
      return { kind: "cannot-run", cause: "CLAUDE_CODE_OAUTH_TOKEN is empty" };
    }
    const { base, head } = await readPullRequestCommits(ctx);
    const diff = await readPullRequestDiff(ctx, { base, head });
    const changed = await readChangedFiles(ctx, { base, head });
    for (const reviewer of reviewersFor(changed)) {
      await askReviewer(ctx, { reviewer, diff, oauthToken });
    }
    return { kind: "clean", warnings: [] };
  },
};
