import { composeComment, saveReviewComment } from "../ai-review/comment.ts";
import { readReview, reviewFilePath } from "../ai-review/review-file.ts";
import { judgeReview } from "../ai-review/verdict.ts";
import type { Gate } from "./types.ts";

export const gate: Gate<"ai-review-comment"> = {
  id: "ai-review-comment",
  title: "AI review",
  requires: [],
  async check(ctx) {
    const review = await readReview(reviewFilePath(ctx.env));
    await saveReviewComment(ctx, {
      pullRequest: review.pullRequest,
      body: composeComment(review),
    });
    return judgeReview(review);
  },
};
