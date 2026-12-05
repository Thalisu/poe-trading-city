import type { GateContext } from "../gates/types.ts";
import { githubJson, readGithubTarget } from "../lib/github.ts";
import type { Review } from "./review.ts";

export const REVIEW_COMMENT_MARKER = "<!-- ai-review -->";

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

/** Lists the pull request's comments, then posts `comment.body` as a new comment on it. */
export async function saveReviewComment(
  ctx: GateContext,
  comment: { pullRequest: number; body: string },
): Promise<void> {
  const target = readGithubTarget(ctx.env);
  const path = `/issues/${comment.pullRequest}/comments`;
  await githubJson({ target, path });
  await githubJson({
    target,
    path,
    method: "POST",
    body: { body: comment.body },
  });
}
