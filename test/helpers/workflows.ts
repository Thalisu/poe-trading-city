import { readdirSync, readFileSync } from "node:fs";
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

/** Lists the workflow file names under `.github/workflows/`, so a test covers every workflow without naming them. */
export const listWorkflowFiles = (): string[] =>
  readdirSync(atRepositoryRoot(".github/workflows"))
    .filter((name) => /\.ya?ml$/.test(name))
    .sort();
