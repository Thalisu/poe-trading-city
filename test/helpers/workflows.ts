import { readdirSync, readFileSync } from "node:fs";
import { parse } from "yaml";

import { atRepositoryRoot } from "@/test/helpers/repository-root";

export type WorkflowStep = {
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
};

export type WorkflowPermissions = Record<string, string> | string;

export type WorkflowJob = {
  if?: string;
  environment?: string | { name?: string; url?: string };
  needs?: string | string[];
  permissions?: WorkflowPermissions;
  "runs-on"?: unknown;
  steps?: WorkflowStep[];
};

export type WorkflowConcurrency =
  | string
  | { group?: string; "cancel-in-progress"?: unknown };

export type WorkflowEventFilter = {
  branches?: string[];
  types?: string[];
} | null;

export type WorkflowTriggers = {
  schedule?: { cron?: string }[];
  workflow_dispatch?: WorkflowEventFilter;
  pull_request?: WorkflowEventFilter;
  push?: WorkflowEventFilter;
};

export type Workflow = {
  concurrency?: WorkflowConcurrency;
  permissions?: WorkflowPermissions;
  on?: WorkflowTriggers;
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
