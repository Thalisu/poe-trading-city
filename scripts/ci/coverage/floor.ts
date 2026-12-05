import { basename } from "node:path";

import type { GateContext } from "../gates/types.ts";
import {
  githubArchiveEntry,
  githubJson,
  readGithubTarget,
} from "../lib/github.ts";
import { isRecord } from "../lib/json.ts";
import { parseCoverageSummary, type CoverageTotals } from "./summary.ts";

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

type GreenRun = { readonly id: number; readonly url: string };

type SummaryArtifact = { readonly archiveUrl: string };

const BASE_BRANCH = "development";
const SUMMARY_ARTIFACT = "coverage-summary";
const SUMMARY_ENTRY = "coverage-summary.json";

function readWorkflowFile(env: GateContext["env"]): string {
  const ref = env.GITHUB_WORKFLOW_REF;
  if (ref === undefined || ref === "")
    throw new Error("GITHUB_WORKFLOW_REF is empty");
  return basename(ref.split("@")[0] ?? "");
}

function readGreenRun(run: unknown): GreenRun | null {
  if (
    !isRecord(run) ||
    run.event !== "push" ||
    run.head_branch !== BASE_BRANCH ||
    run.conclusion !== "success" ||
    typeof run.id !== "number" ||
    typeof run.html_url !== "string"
  ) {
    return null;
  }
  return { id: run.id, url: run.html_url };
}

function readList(input: {
  readonly answer: unknown;
  readonly field: string;
  readonly request: string;
}): readonly unknown[] {
  const { answer, field, request } = input;
  const list = isRecord(answer) ? answer[field] : undefined;
  if (!Array.isArray(list)) {
    throw new Error(`GitHub API GET ${request} answered no \`${field}\` list`);
  }
  return list;
}

function readSummaryArtifact(
  artifacts: readonly unknown[],
): SummaryArtifact | null {
  for (const artifact of artifacts) {
    if (
      isRecord(artifact) &&
      artifact.name === SUMMARY_ARTIFACT &&
      artifact.expired !== true &&
      typeof artifact.archive_download_url === "string"
    ) {
      return { archiveUrl: artifact.archive_download_url };
    }
  }
  return null;
}

function recency(run: unknown): number | null {
  if (!isRecord(run)) return null;
  if (
    typeof run.created_at === "string" &&
    !Number.isNaN(Date.parse(run.created_at))
  ) {
    return Date.parse(run.created_at);
  }
  return typeof run.run_number === "number" ? run.run_number : null;
}

/** Newest first by `created_at` or `run_number` when every run carries one, else the list order. */
function newestFirst(runs: readonly unknown[]): readonly unknown[] {
  const ranked = runs.map((run) => ({ run, at: recency(run) }));
  if (ranked.some(({ at }) => at === null)) return runs;
  return ranked.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).map(({ run }) => run);
}

/** Reads the coverage floor from the green push runs of the base branch on GitHub. */
export async function readFloor(input: {
  env: GateContext["env"];
}): Promise<Floor> {
  const { env } = input;
  const target = readGithubTarget(env);
  const workflowFile = readWorkflowFile(env);
  const answer = await githubJson({
    target,
    path: `/actions/workflows/${workflowFile}/runs`,
    query: {
      branch: BASE_BRANCH,
      event: "push",
      status: "success",
      per_page: "100",
    },
  });
  const runs = readList({
    answer,
    field: "workflow_runs",
    request: `/actions/workflows/${workflowFile}/runs`,
  });
  for (const candidate of newestFirst(runs)) {
    const run = readGreenRun(candidate);
    if (run === null) continue;
    const artifacts = await githubJson({
      target,
      path: `/actions/runs/${run.id}/artifacts`,
      query: { per_page: "100" },
    });
    const artifact = readSummaryArtifact(
      readList({
        answer: artifacts,
        field: "artifacts",
        request: `/actions/runs/${run.id}/artifacts`,
      }),
    );
    if (artifact === null) continue;
    const text = await githubArchiveEntry({
      target,
      url: artifact.archiveUrl,
      entry: SUMMARY_ENTRY,
    });
    const totals = parseCoverageSummary({
      json: JSON.parse(text),
      source: `${SUMMARY_ENTRY} of run ${run.url}`,
    });
    return { kind: "floor", totals, run: { id: run.id, url: run.url } };
  }
  return {
    kind: "no-floor",
    reason: "no green run on the base branch to ratchet against",
  };
}
