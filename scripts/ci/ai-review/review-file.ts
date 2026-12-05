import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { GateContext, SkippedOutcome } from "../gates/types.ts";
import { isRecord } from "../lib/json.ts";
import type { Finding, Review, Severity } from "./review.ts";
import { isReviewerId } from "./reviewers.ts";

/** Returns the path of the review file in `RUNNER_TEMP`; throws when it is not set. */
export function reviewFilePath(env: GateContext["env"]): string {
  const runnerTemp = env.RUNNER_TEMP;
  if (!runnerTemp) {
    throw new Error("RUNNER_TEMP is not set");
  }
  return join(runnerTemp, "ai-review.json");
}

export type ReviewRecord =
  { readonly kind: "reviewed"; readonly review: Review } | SkippedOutcome;

/** Writes `record` to `path` in the on-disk shape of its kind. */
export async function writeReviewRecord(args: {
  readonly path: string;
  readonly record: ReviewRecord;
}): Promise<void> {
  const { path, record } = args;
  const data =
    record.kind === "reviewed"
      ? record.review
      : { kind: record.kind, reason: record.reason };
  await writeFile(path, JSON.stringify(data), "utf8");
}

function isSeverity(value: unknown): value is Severity {
  return value === "low" || value === "medium" || value === "high";
}

function toFinding(value: unknown): Finding | null {
  if (!isRecord(value)) return null;
  const { severity, reviewer, file, line, message } = value;
  if (
    !isSeverity(severity) ||
    !isReviewerId(reviewer) ||
    typeof file !== "string" ||
    typeof line !== "number" ||
    typeof message !== "string"
  ) {
    return null;
  }
  return { severity, reviewer, file, line, message };
}

function toReview(value: unknown): Review | null {
  if (!isRecord(value)) return null;
  const { pullRequest, base, head, findings } = value;
  if (
    typeof pullRequest !== "number" ||
    typeof base !== "string" ||
    typeof head !== "string" ||
    !Array.isArray(findings)
  ) {
    return null;
  }
  const parsed: Finding[] = [];
  for (const entry of findings as readonly unknown[]) {
    const finding = toFinding(entry);
    if (finding === null) return null;
    parsed.push(finding);
  }
  return { pullRequest, base, head, findings: parsed };
}

function toSkipped(value: unknown): SkippedOutcome | null {
  if (!isRecord(value)) return null;
  const { kind, reason } = value;
  if (kind !== "skipped" || typeof reason !== "string") return null;
  return { kind, reason };
}

/** Reads the ReviewRecord at `path`; throws naming `path` when the file is missing or holds neither a Review nor a skip. */
export async function readReviewRecord(path: string): Promise<ReviewRecord> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch {
    throw new Error(`the review file ${path} could not be read`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`the review file ${path} is not JSON`);
  }
  const skipped = toSkipped(parsed);
  if (skipped !== null) return skipped;
  const review = toReview(parsed);
  if (review === null) {
    throw new Error(
      `the review file ${path} holds neither a Review nor a skip`,
    );
  }
  return { kind: "reviewed", review };
}
