// @vitest-environment node
import { expect, test } from "vitest";

import { linkToolchain, plantTree, runGateCli } from "@/test/helpers/gate-cli";

test(
  "fails with one annotation at the unused file, the unused export and the unused dependency, and none at the entry",
  async () => {
    const tree = plantTree({
      "package.json": `${JSON.stringify(
        {
          name: "dead-code-fixture",
          version: "1.0.0",
          private: true,
          type: "module",
          dependencies: { "left-pad": "1.3.0" },
        },
        null,
        2,
      )}\n`,
      "knip.json": `${JSON.stringify({ entry: ["src/main.ts"], project: ["src/**/*.ts"] }, null, 2)}\n`,
      "src/main.ts": "import { used } from './helpers.ts';\n\nconsole.log(used());\n",
      "src/helpers.ts":
        "export const used = (): string => 'used';\n\nexport const unused = (): string => 'unused';\n",
      "src/orphan.ts": "export const orphan = (): string => 'orphan';\n",
    });
    linkToolchain({ tree });

    const { lines } = await runGateCli({ id: "dead-code", tree });
    const annotations = lines.filter((line) => line.startsWith("::error"));
    const annotatedAt = (path: string) =>
      annotations.filter((annotation) => annotation.startsWith(`::error file=${path},`)).length;

    expect({
      lastLineFailed: lines.at(-1)?.startsWith("Dead code gate FAILED") ?? false,
      atUnusedFile: annotations.filter((annotation) =>
        annotation.startsWith("::error file=src/orphan.ts,title="),
      ).length,
      atUnusedExport: annotatedAt("src/helpers.ts"),
      atUnusedDependency: annotations.filter((annotation) =>
        annotation.startsWith("::error file=package.json,title="),
      ).length,
      atEntry: annotatedAt("src/main.ts"),
    }).toEqual({
      lastLineFailed: true,
      atUnusedFile: 1,
      atUnusedExport: 1,
      atUnusedDependency: 1,
      atEntry: 0,
    });
  },
  60_000,
);
