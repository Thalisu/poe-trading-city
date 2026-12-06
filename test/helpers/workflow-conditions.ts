import type { Workflow } from "@/test/helpers/workflows";

/** Splits a job or step `if` expression into its `&&` terms, whitespace stripped, quotes normalised to `'` and sorted, or returns `null` when there is no condition. */
export const conditionTerms = (condition: unknown) =>
  typeof condition === "string"
    ? condition
        .replace(/^\s*\$\{\{|\}\}\s*$/g, "")
        .split("&&")
        .map((term) => term.replace(/\s+/g, "").replace(/"/g, "'"))
        .sort()
    : null;

/** Lists the ids of the jobs a pull request into `branch` runs, evaluating each job's `if` against that event; throws on a condition term it cannot evaluate. */
export const jobsRunningOnPullRequestInto = (
  workflow: Workflow,
  branch: string,
) => {
  if (!(workflow.on?.pull_request?.branches ?? []).includes(branch)) return [];
  const context: Record<string, string> = {
    "github.event_name": "pull_request",
    "github.base_ref": branch,
  };
  const admits = (term: string) => {
    const match = /^([\w.]+)==('[^']*')$/.exec(term);
    if (!match || !(match[1] in context))
      throw new Error(`unrecognised job condition term: ${term}`);
    return `'${context[match[1]]}'` === match[2];
  };
  return Object.entries(workflow.jobs ?? {})
    .filter(([, job]) => (conditionTerms(job.if) ?? []).every(admits))
    .map(([id]) => id);
};
