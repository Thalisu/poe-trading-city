// @vitest-environment node
import { expect, test } from "vitest";

import type { SystemToolName } from "@/scripts/ci/tools";
import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

test.each([
  { id: "format", title: "Format", tool: "prettier" },
  { id: "lint", title: "Lint", tool: "eslint" },
  { id: "typecheck", title: "Typecheck", tool: "tsc" },
  { id: "dead-code", title: "Dead code", tool: "knip" },
  { id: "duplication", title: "Duplication", tool: "jscpd" },
  { id: "sast", title: "SAST", tool: "semgrep", onPath: [] },
  {
    id: "dependency-audit",
    title: "Dependency audit",
    tool: "pnpm",
    onPath: [],
  },
  {
    id: "secret-scan",
    title: "Secret scan",
    tool: "gitleaks",
    onPath: ["git"],
  },
  {
    id: "workflow-lint",
    title: "Workflow lint",
    tool: "zizmor",
    onPath: ["git"],
  },
  { id: "public-env", title: "Public env", tool: "git", onPath: [] },
] satisfies {
  id: string;
  title: string;
  tool: string;
  onPath?: readonly SystemToolName[];
}[])(
  "$id gate could not run when $tool is not installed, naming the tool",
  async ({ id, title, tool, onPath }) => {
    const tree = plantTree({
      "src/greeting.ts": "export const greeting = 'hello';\n",
    });

    const { code, lines } = await runGateCli({ id, tree, onPath });

    expect({
      failed: code !== 0,
      lastLine: lines.at(-1),
      passedLines: lines.filter((line) => line.includes("PASSED")),
    }).toEqual({
      failed: true,
      lastLine: `${title} gate COULD NOT RUN: required tool "${tool}" is not installed`,
      passedLines: [],
    });
  },
  60_000,
);
