import type { Gate } from "./types.ts";

export const gate: Gate<"ai-review"> = {
  id: "ai-review",
  title: "AI review",
  requires: [],
  async check(ctx) {
    if (!ctx.env.CLAUDE_CODE_OAUTH_TOKEN) {
      return { kind: "cannot-run", cause: "CLAUDE_CODE_OAUTH_TOKEN is empty" };
    }
    throw new Error("ai-review gate is not implemented");
  },
};
