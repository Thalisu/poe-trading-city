import type { GateContext } from "../gates/types.ts";
import { getGitHubJson } from "./github-api.ts";
import { isRecord } from "./json.ts";
import { readPullRequestIdentity } from "./pull-request-event.ts";

export type BranchRef = { readonly repository: string; readonly ref: string };

export type ChangedFile =
  | { readonly kind: "present"; readonly path: string }
  | { readonly kind: "removed"; readonly path: string };

export type PullRequestBranches = { readonly head: BranchRef; readonly base: BranchRef };

function parseBranchRef(side: unknown, name: "head" | "base", path: string): BranchRef {
  const ref = isRecord(side) ? side.ref : undefined;
  const repository = isRecord(side) && isRecord(side.repo) ? side.repo.full_name : undefined;
  if (typeof ref !== "string" || ref === "") {
    throw new Error(`GitHub API answer for GET ${path} has no ${name}.ref`);
  }
  if (typeof repository !== "string" || repository === "") {
    throw new Error(`GitHub API answer for GET ${path} has no ${name}.repo.full_name`);
  }
  return { repository, ref };
}

/** Reads the head and base branches of the pull request the workflow event names; throws an Error with the cause on failure. */
export async function readPullRequestBranches(
  ctx: Pick<GateContext, "env">,
): Promise<PullRequestBranches> {
  const { repository, number } = await readPullRequestIdentity(ctx);
  const path = `/repos/${repository}/pulls/${number}` as const;
  const body = await getGitHubJson({ env: ctx.env, path });
  if (!isRecord(body)) throw new Error(`GitHub API answer for GET ${path} is not an object`);
  return {
    head: parseBranchRef(body.head, "head", path),
    base: parseBranchRef(body.base, "base", path),
  };
}
