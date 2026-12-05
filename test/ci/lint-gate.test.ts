// @vitest-environment node
import { expect, test } from "vitest";

import { linkToolchain, plantTree, runGateCli } from "@/test/helpers/gate-cli";

test(
  "fails with one line annotation at the lint error and none at the clean file",
  async () => {
    const tree = plantTree({
      "eslint.config.mjs": 'export default [{ files: ["**/*.js"], rules: { "no-debugger": "error" } }];\n',
      "src/clean.js": "export const greeting = 'hello';\n",
      "src/broken.js": "export function pause() {\n  const value = 1;\n  debugger;\n  return value;\n}\n",
    });
    linkToolchain({ tree });

    const { lines } = await runGateCli({ id: "lint", tree });
    const annotations = lines.filter((line) => line.startsWith("::error"));

    expect({
      lastLineFailed: lines.at(-1)?.startsWith("Lint gate FAILED") ?? false,
      annotations: annotations.length,
      atErrorLine: annotations.filter((annotation) =>
        annotation.startsWith("::error file=src/broken.js,line=3,"),
      ).length,
      atClean: annotations.filter((annotation) => annotation.startsWith("::error file=src/clean.js,"))
        .length,
    }).toEqual({
      lastLineFailed: true,
      annotations: 1,
      atErrorLine: 1,
      atClean: 0,
    });
  },
  60_000,
);
