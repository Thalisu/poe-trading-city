import { composeComment, saveReviewComment } from "../ai-review/comment.ts";
import { readReviewRecord, reviewFilePath } from "../ai-review/review-file.ts";
import { judgeReview } from "../ai-review/verdict.ts";
import type { Gate } from "./types.ts";

export const gate: Gate<"ai-review-comment"> = {
  id: "ai-review-comment",
  title: "AI review",
  requires: [],
  async check(ctx) {
    const record = await readReviewRecord(reviewFilePath(ctx.env));
    switch (record.kind) {
      case "skipped":
        return record;
      case "reviewed":
        await saveReviewComment(ctx, {
          pullRequest: record.review.pullRequest,
          body: composeComment(record.review),
        });
        return judgeReview(record.review);
      default: {
        const _exhaustive: never = record;
        return _exhaustive;
      }
    }
  },
};
