import { isRecord } from "../lib/json.ts";
import type { Finding, Severity } from "./review.ts";
import type { ReviewerId } from "./reviewers.ts";

const NO_FINDINGS = "No findings.";
const FINDING_LINE = /^- \*\*(low|medium|high)\*\* `([^`]+):(\d+)`: (.+)$/;

function unreadable(reviewer: ReviewerId, why: string): Error {
  return new Error(
    `the ${reviewer} reviewer's answer could not be read: ${why}`,
  );
}

function isSeverity(value: string): value is Severity {
  return value === "low" || value === "medium" || value === "high";
}

/** Reads the result object `claude --output-format json` prints on stdout; throws when it cannot be read. */
export function readResult(options: {
  readonly reviewer: ReviewerId;
  readonly stdout: string;
}): {
  readonly isError: boolean;
  readonly result: string;
  readonly apiErrorStatus: number | undefined;
} {
  const { reviewer, stdout } = options;
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw unreadable(reviewer, "the output is not JSON");
  }
  if (!isRecord(parsed)) {
    throw unreadable(reviewer, "the output is not a JSON object");
  }
  const { is_error: isError, result } = parsed;
  if (typeof isError !== "boolean") {
    throw unreadable(reviewer, "`is_error` is not a boolean");
  }
  if (typeof result !== "string") {
    throw unreadable(reviewer, "`result` is not a string");
  }
  const { api_error_status: apiErrorStatus } = parsed;
  return {
    isError,
    result,
    apiErrorStatus:
      typeof apiErrorStatus === "number" ? apiErrorStatus : undefined,
  };
}

/** Reads the stdout of `claude --output-format json` into findings; throws when the answer cannot be read. */
export function parseAnswer(options: {
  readonly reviewer: ReviewerId;
  readonly stdout: string;
}): readonly Finding[] {
  const { reviewer } = options;
  const { isError, result } = readResult(options);
  if (isError) {
    throw unreadable(reviewer, `claude reported an error: ${result}`);
  }
  const lines = result
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== "");
  if (lines.length === 1 && lines[0]?.trim() === NO_FINDINGS) return [];
  return lines.map((line) => {
    const match = FINDING_LINE.exec(line.trim());
    const [, severity, file, lineNumber, message] = match ?? [];
    if (
      severity === undefined ||
      !isSeverity(severity) ||
      file === undefined ||
      lineNumber === undefined ||
      message === undefined ||
      Number(lineNumber) < 1
    ) {
      throw unreadable(reviewer, `unexpected line: ${line}`);
    }
    return { severity, reviewer, file, line: Number(lineNumber), message };
  });
}
