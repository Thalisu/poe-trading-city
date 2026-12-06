import {
  readPullRequestBranches,
  type PullRequestBranches,
} from "../lib/pull-request.ts";
import type { Gate, Outcome } from "./types.ts";

const SOURCE_BRANCH = "development";

export function judgeSourceBranch({
  head,
  base,
}: PullRequestBranches): Outcome {
  const sameRepository = head.repository === base.repository;
  if (head.ref === SOURCE_BRANCH && sameRepository)
    return { kind: "clean", warnings: [] };
  const name = sameRepository ? head.ref : `${head.repository}:${head.ref}`;
  return {
    kind: "rejected",
    reason: `head branch ${name} is not ${SOURCE_BRANCH}; merge it into ${SOURCE_BRANCH} and open the Release from ${SOURCE_BRANCH}`,
  };
}

export const gate: Gate<"production-source-guard"> = {
  id: "production-source-guard",
  title: "Production source guard",
  requires: [],
  async check(ctx) {
    return judgeSourceBranch(await readPullRequestBranches(ctx));
  },
};
