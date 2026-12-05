// @vitest-environment node
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";

import { atRepositoryRoot } from "@/test/helpers/repository-root";

type Metric = { total: number; covered: number; skipped: number; pct: number };
type FileSummary = { lines: Metric; statements: Metric; functions: Metric; branches: Metric };

test(
  "writes a coverage summary that counts the lines of scripts/ci, including the gate code run as pnpm gate subprocesses",
  () => {
    // The suite itself runs under coverage in CI: the inner run gets its own raw and report directories so it never
    // wipes the outer run's NODE_V8_COVERAGE directory nor overwrites its ./coverage report.
    const scratch = mkdtempSync(join(tmpdir(), "coverage-run-"));
    onTestFinished(() => rmSync(scratch, { recursive: true, force: true }));
    const reportsDir = join(scratch, "report");

    const run = spawnSync(
      "pnpm",
      [
        "exec",
        "c8",
        "--temp-directory",
        join(scratch, "raw"),
        "--reports-dir",
        reportsDir,
        "pnpm",
        "test",
        "test/ci/node-version-gate.test.ts",
      ],
      {
        cwd: atRepositoryRoot(""),
        encoding: "utf8",
        env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" },
      },
    );

    const summaryPath = join(reportsDir, "coverage-summary.json");
    expect(
      existsSync(summaryPath),
      `no coverage summary written; exit ${run.status}\n${run.stdout}\n${run.stderr}`,
    ).toBe(true);
    const summary: Record<string, FileSummary> = JSON.parse(readFileSync(summaryPath, "utf8"));

    expect(summary.total.lines.total).toBeGreaterThan(0);
    expect(summary[atRepositoryRoot("scripts/ci/gates/node-version.ts")]?.lines.covered).toBeGreaterThan(0);
  },
  300_000,
);
