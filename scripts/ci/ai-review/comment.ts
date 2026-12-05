import type { GateContext } from "../gates/types.ts";
import {
  githubJson,
  githubJsonPages,
  readGithubTarget,
} from "../lib/github.ts";
import { isRecord } from "../lib/json.ts";
import type { Review } from "./review.ts";

const REVIEW_COMMENT_MARKER = "<!-- ai-review -->";
const REVIEW_COMMENT_AUTHOR = "github-actions[bot]";

function cell(text: string): string {
  return text.replaceAll("|", "\\|").replaceAll(/\s*\n\s*/g, " ");
}

/** Composes the comment body: the marker, the reviewed head and one table row per finding. */
export function composeComment(review: Review): string {
  const lines = [
    REVIEW_COMMENT_MARKER,
    "## AI review",
    "",
    `Reviewed head: \`${review.head}\``,
    "",
  ];
  if (review.findings.length === 0) {
    lines.push("No findings.");
  } else {
    lines.push(
      "| Severity | Reviewer | File | Line | Message |",
      "| --- | --- | --- | --- | --- |",
      ...review.findings.map(
        (finding) =>
          `| ${finding.severity} | ${finding.reviewer} | ${cell(finding.file)} | ${finding.line} | ${cell(finding.message)} |`,
      ),
    );
  }
  return `${lines.join("\n")}\n`;
}

function findReviewComment(comments: readonly unknown[]): number | null {
  for (const comment of comments) {
    if (!isRecord(comment)) continue;
    const { id, body, user } = comment;
    const login = isRecord(user) ? user.login : undefined;
    if (
      typeof id === "number" &&
      login === REVIEW_COMMENT_AUTHOR &&
      typeof body === "string" &&
      body.includes(REVIEW_COMMENT_MARKER)
    )
      return id;
  }
  return null;
}

/**
 * Updates the pull request's existing review comment with `comment.body`, found on any page of its
 * comment list, and posts a new comment only when there is none.
 */
export async function saveReviewComment(
  ctx: GateContext,
  comment: { pullRequest: number; body: string },
): Promise<void> {
  const target = readGithubTarget(ctx.env);
  const path = `/issues/${comment.pullRequest}/comments`;
  const existing = findReviewComment(
    await githubJsonPages({ target, path, query: { per_page: "100" } }),
  );
  if (existing === null) {
    await githubJson({
      target,
      path,
      method: "POST",
      body: { body: comment.body },
    });
    return;
  }
  await githubJson({
    target,
    path: `/issues/comments/${existing}`,
    method: "PATCH",
    body: { body: comment.body },
  });
}
