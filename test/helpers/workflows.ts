import { existsSync, readdirSync, readFileSync } from "node:fs";
import { parse } from "yaml";

import { atRepositoryRoot } from "@/test/helpers/repository-root";

export type WorkflowStep = {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
};

export type WorkflowJob = {
  if?: string;
  "runs-on"?: unknown;
  needs?: string | string[];
  permissions?: Record<string, string>;
  env?: Record<string, string>;
  steps?: WorkflowStep[];
};

export type WorkflowConcurrency =
  string | { group?: string; "cancel-in-progress"?: unknown };

export type Workflow = {
  concurrency?: WorkflowConcurrency;
  on?: Record<string, { branches?: string[]; types?: string[] } | null>;
  env?: Record<string, string>;
  jobs?: Record<string, WorkflowJob>;
};

/** Parses a GitHub Actions workflow under `.github/workflows/`, for tests that read CI configuration as data. */
export const readWorkflow = (fileName: string): Workflow =>
  parse(
    readFileSync(atRepositoryRoot(`.github/workflows/${fileName}`), "utf8"),
  );

export type CompositeAction = {
  runs?: { using?: string; steps?: WorkflowStep[] };
};

/** Parses a local action's `action.yml` under `.github/actions/<name>/`, or returns `undefined` when the action does not exist. */
export const readLocalAction = (name: string): CompositeAction | undefined => {
  const path = atRepositoryRoot(`.github/actions/${name}/action.yml`);

  return existsSync(path) ? parse(readFileSync(path, "utf8")) : undefined;
};

/** Lists the workflow file names under `.github/workflows/`, so a test covers every workflow without naming them. */
export const listWorkflowFiles = (): string[] =>
  readdirSync(atRepositoryRoot(".github/workflows"))
    .filter((name) => /\.ya?ml$/.test(name))
    .sort();
