import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isRecord } from "../lib/json.ts";
import type { Gate } from "./types.ts";

type E2eRun = { readonly kind: "no-flow" } | { readonly kind: "ran"; readonly flowCount: number };

function countSpecs(suites: readonly unknown[]): number {
  let count = 0;
  for (const suite of suites) {
    if (!isRecord(suite)) continue;
    if (Array.isArray(suite.specs)) count += suite.specs.length;
    if (Array.isArray(suite.suites)) count += countSpecs(suite.suites);
  }
  return count;
}

function parsePlaywrightReport(json: unknown): E2eRun {
  if (!isRecord(json) || !Array.isArray(json.suites)) {
    throw new Error("the Playwright report lacks suites");
  }
  const flowCount = countSpecs(json.suites);
  return flowCount === 0 ? { kind: "no-flow" } : { kind: "ran", flowCount };
}

export const gate: Gate<"e2e", "playwright"> = {
  id: "e2e",
  title: "E2E",
  requires: ["playwright"],
  async check(ctx) {
    const dir = await mkdtemp(join(tmpdir(), "e2e-gate-"));
    try {
      const reportFile = join(dir, "report.json");
      const result = await ctx.exec({
        tool: "playwright",
        args: ["test", "--pass-with-no-tests", "--reporter=json"],
        env: { PLAYWRIGHT_JSON_OUTPUT_FILE: reportFile },
      });

      let text: string;
      try {
        text = await readFile(reportFile, "utf8");
      } catch (error) {
        throw new Error(
          `Playwright wrote no JSON report (exit code ${result.code}): ${result.stderr.slice(-500)}`,
          { cause: error },
        );
      }
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch (error) {
        throw new Error("the Playwright report is not JSON", { cause: error });
      }

      const run = parsePlaywrightReport(json);
      switch (run.kind) {
        case "no-flow":
          return { kind: "clean", warnings: ["no E2E flow to run"] };
        case "ran":
          if (result.code !== 0) {
            throw new Error(`Playwright exited with code ${result.code}`);
          }
          return { kind: "clean", warnings: [] };
        default: {
          const _exhaustive: never = run;
          return _exhaustive;
        }
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
};
