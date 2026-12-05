import { readFile } from "node:fs/promises";
import { join } from "node:path";

import {
  isMap,
  isScalar,
  isSeq,
  LineCounter,
  parseDocument,
  type YAMLMap,
} from "yaml";

import type { GateContext } from "../gates/types.ts";

export type WorkflowStep = {
  readonly line: number;
  readonly uses: string | null;
  readonly with: ReadonlyMap<
    string,
    { readonly value: string; readonly line: number }
  >;
};

export type WorkflowJob = {
  readonly id: string;
  readonly line: number;
  readonly steps: readonly WorkflowStep[];
};

export type WorkflowFile = {
  readonly file: string;
  readonly jobs: readonly WorkflowJob[];
};

export async function readWorkflows(
  ctx: GateContext,
): Promise<readonly WorkflowFile[]> {
  const files = await ctx.files([
    ".github/workflows/*.yml",
    ".github/workflows/*.yaml",
  ]);
  return Promise.all(
    files.map(async (file) => {
      const text = await readFile(join(ctx.cwd, file), "utf8");
      return { file, jobs: parseJobs(text, file) };
    }),
  );
}

function parseJobs(text: string, file: string): readonly WorkflowJob[] {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter });
  const [parseError] = doc.errors;
  if (parseError !== undefined)
    throw new Error(`${file}: ${parseError.message.split("\n")[0]}`);
  const lineOf = (node: { range?: readonly number[] | null } | null): number =>
    lineCounter.linePos(node?.range?.[0] ?? 0).line;

  const toStep = (step: YAMLMap): WorkflowStep => {
    const uses = step.get("uses");
    const withNode = step.get("with", true);
    const entries = isMap(withNode)
      ? withNode.items.flatMap((pair) =>
          isScalar(pair.key) && isScalar(pair.value)
            ? [
                [
                  String(pair.key.value),
                  { value: String(pair.value.value), line: lineOf(pair.key) },
                ] as const,
              ]
            : [],
        )
      : [];
    return {
      line: lineOf(step),
      uses: typeof uses === "string" ? uses : null,
      with: new Map(entries),
    };
  };

  const root = doc.contents;
  if (!isMap(root)) return [];
  const jobs = root.get("jobs", true);
  if (!isMap(jobs)) return [];

  return jobs.items.flatMap((jobPair) => {
    if (!isScalar(jobPair.key) || !isMap(jobPair.value)) return [];
    const stepsNode = jobPair.value.get("steps", true);
    const steps = isSeq(stepsNode)
      ? stepsNode.items.flatMap((item) => (isMap(item) ? [toStep(item)] : []))
      : [];
    return [
      { id: String(jobPair.key.value), line: lineOf(jobPair.key), steps },
    ];
  });
}
