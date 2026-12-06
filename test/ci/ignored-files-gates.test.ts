// @vitest-environment node
import { expect, test } from "vitest";

import { linkToolchain, plantTree, runGateCli } from "@/test/helpers/gate-cli";

const lintTree = {
  ".gitignore": "/test-results/\n",
  "eslint.config.mjs":
    'export default [{ files: ["**/*.js"], rules: { "no-debugger": "error" } }];\n',
  "src/clean.js": "export const greeting = 'hello';\n",
  "test-results/broken.js":
    "export function pause() {\n  const value = 1;\n  debugger;\n  return value;\n}\n",
};

const typecheckTree = {
  ".gitignore": "/.next/\n",
  "tsconfig.json": `${JSON.stringify(
    {
      compilerOptions: {
        strict: true,
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        types: [],
        noEmit: true,
      },
      include: ["src", ".next/dev/types/**/*.ts"],
    },
    null,
    2,
  )}\n`,
  "src/clean.ts": "export const greeting: string = 'hello';\n",
  ".next/dev/types/broken.ts":
    "export function double(value: number): number {\n  return value * 2;\n}\n\nexport const result: number = double('two');\n",
};

test.each([
  { id: "lint", verdict: "Lint gate PASSED", files: lintTree },
  { id: "typecheck", verdict: "Typecheck gate PASSED", files: typecheckTree },
])(
  "$id gate passes when its only error sits in a git-ignored file",
  async ({ id, verdict, files }) => {
    const tree = plantTree(files);
    linkToolchain({ tree });

    const { code, lines } = await runGateCli({ id, tree });

    expect({
      code,
      lastLinePassed: lines.at(-1)?.startsWith(verdict) ?? false,
      annotations: lines.filter((line) => line.startsWith("::error")),
    }).toEqual({ code: 0, lastLinePassed: true, annotations: [] });
  },
  60_000,
);
