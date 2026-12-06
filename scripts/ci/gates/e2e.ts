import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

import { isRecord } from "../lib/json.ts";
import type { Gate, Location, Violation } from "./types.ts";

type FailedFlow = {
  readonly at: Location;
  readonly title: string;
  readonly error: string;
};

type E2eRun =
  | { readonly kind: "no-flow" }
  | {
      readonly kind: "ran";
      readonly flowCount: number;
      readonly failed: readonly FailedFlow[];
    };

const ANSI_ESCAPE = /\u001b\[[0-9;]*m/g;

function firstErrorLine(spec: Record<string, unknown>): string {
  if (!Array.isArray(spec.tests)) return "";
  for (const test of spec.tests) {
    if (!isRecord(test) || !Array.isArray(test.results)) continue;
    for (const result of test.results) {
      if (!isRecord(result) || !isRecord(result.error)) continue;
      const message = result.error.message;
      if (typeof message === "string") {
        return message.replace(ANSI_ESCAPE, "").split("\n", 1)[0]?.trim() ?? "";
      }
    }
  }
  return "";
}

function hasUnexpectedTest(spec: Record<string, unknown>): boolean {
  return (
    Array.isArray(spec.tests) &&
    spec.tests.some((test) => isRecord(test) && test.status === "unexpected")
  );
}

type Walk = { flowCount: number; readonly failed: FailedFlow[] };

function walkSuites(
  suites: readonly unknown[],
  describePath: readonly string[],
  rootDir: string,
  cwd: string,
  walk: Walk,
): void {
  for (const suite of suites) {
    if (!isRecord(suite)) continue;
    if (Array.isArray(suite.specs)) {
      for (const spec of suite.specs) {
        if (!isRecord(spec)) continue;
        walk.flowCount += 1;
        if (!hasUnexpectedTest(spec)) continue;
        if (typeof spec.file !== "string" || typeof spec.line !== "number") {
          throw new Error(
            "a failed flow in the Playwright report lacks its file or line",
          );
        }
        const title = [
          ...describePath,
          typeof spec.title === "string" ? spec.title : "",
        ].join(" > ");
        walk.failed.push({
          at: {
            kind: "line",
            file: relative(cwd, resolve(rootDir, spec.file)),
            line: spec.line,
          },
          title,
          error: firstErrorLine(spec),
        });
      }
    }
    if (Array.isArray(suite.suites)) {
      const nested =
        describePath.length === 0 && suite.file === suite.title
          ? describePath
          : typeof suite.title === "string"
            ? [...describePath, suite.title]
            : describePath;
      walkSuites(suite.suites, nested, rootDir, cwd, walk);
    }
  }
}

function parsePlaywrightReport(json: unknown, cwd: string): E2eRun {
  if (!isRecord(json) || !Array.isArray(json.suites)) {
    throw new Error("the Playwright report lacks suites");
  }
  const rootDir =
    isRecord(json.config) && typeof json.config.rootDir === "string"
      ? json.config.rootDir
      : cwd;
  const walk: Walk = { flowCount: 0, failed: [] };
  walkSuites(json.suites, [], rootDir, cwd, walk);
  return walk.flowCount === 0
    ? { kind: "no-flow" }
    : { kind: "ran", flowCount: walk.flowCount, failed: walk.failed };
}

function toViolation(flow: FailedFlow): Violation {
  return {
    at: flow.at,
    rule: "flow-failed",
    message: flow.error === "" ? flow.title : `${flow.title}: ${flow.error}`,
  };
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

      const run = parsePlaywrightReport(json, ctx.cwd);
      switch (run.kind) {
        case "no-flow":
          return { kind: "clean", warnings: ["no E2E flow to run"] };
        case "ran": {
          const [first, ...rest] = run.failed;
          if (first !== undefined) {
            return {
              kind: "violations",
              violations: [toViolation(first), ...rest.map(toViolation)],
              warnings: [],
            };
          }
          if (result.code !== 0) {
            throw new Error(`Playwright exited with code ${result.code}`);
          }
          return { kind: "clean", warnings: [] };
        }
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
