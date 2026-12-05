// @vitest-environment node
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

test.each([
  { id: "format", title: "Format", tool: "prettier" },
  { id: "lint", title: "Lint", tool: "eslint" },
  { id: "typecheck", title: "Typecheck", tool: "tsc" },
  { id: "dead-code", title: "Dead code", tool: "knip" },
  { id: "duplication", title: "Duplication", tool: "jscpd" },
])(
  "$id gate could not run when $tool is not installed, naming the tool",
  async ({ id, title, tool }) => {
    const tree = plantTree({
      "src/greeting.ts": "export const greeting = 'hello';\n",
    });

    const { code, lines } = await runGateCli({ id, tree });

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
