import { basename } from "node:path";

import type { GateContext } from "../gates/types.ts";
import { githubJson, readGithubTarget } from "../lib/github.ts";
import { isRecord } from "../lib/json.ts";
import type { CoverageTotals } from "./summary.ts";

export type Floor =
  | {
      readonly kind: "floor";
      readonly totals: CoverageTotals;
      readonly run: { readonly id: number; readonly url: string };
    }
  | {
      readonly kind: "no-floor";
      readonly reason: "no green run on the base branch to ratchet against";
    };

const BASE_BRANCH = "development";

function readWorkflowFile(env: GateContext["env"]): string {
  const ref = env.GITHUB_WORKFLOW_REF;
  if (ref === undefined || ref === "") throw new Error("GITHUB_WORKFLOW_REF is empty");
  return basename(ref.split("@")[0] ?? "");
}

function isGreenBaseRun(run: unknown): boolean {
  return (
    isRecord(run) &&
    run.event === "push" &&
    run.head_branch === BASE_BRANCH &&
    run.conclusion === "success"
  );
}

/** Reads the coverage floor from the green push runs of the base branch on GitHub. */
export async function readFloor(input: { env: GateContext["env"] }): Promise<Floor> {
  const { env } = input;
  const target = readGithubTarget(env);
  const workflowFile = readWorkflowFile(env);
  const answer = await githubJson({
    target,
    path: `/actions/workflows/${workflowFile}/runs`,
    query: { branch: BASE_BRANCH, event: "push", status: "success", per_page: "100" },
  });
  const runs = isRecord(answer) && Array.isArray(answer.workflow_runs) ? answer.workflow_runs : [];
  if (!runs.some(isGreenBaseRun)) {
    return { kind: "no-floor", reason: "no green run on the base branch to ratchet against" };
  }
  throw new Error("building the floor from a green run is not built yet");
}
