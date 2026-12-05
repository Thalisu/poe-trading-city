// @vitest-environment node
import { expect, test } from "vitest";

import { linkToolchain, plantTree, runGateCli } from "@/test/helpers/gate-cli";

test(
  "fails with one line annotation at the type error and none at the clean file",
  async () => {
    const tree = plantTree({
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
          include: ["src"],
        },
        null,
        2,
      )}\n`,
      "src/clean.ts": "export const greeting: string = 'hello';\n",
      "src/broken.ts":
        "export function double(value: number): number {\n  return value * 2;\n}\n\nexport const result: number = double('two');\n",
    });
    linkToolchain({ tree });

    const { lines } = await runGateCli({ id: "typecheck", tree });
    const annotations = lines.filter((line) => line.startsWith("::error"));

    expect({
      lastLineFailed: lines.at(-1)?.startsWith("Typecheck gate FAILED") ?? false,
      annotations: annotations.length,
      atErrorLine: annotations.filter((annotation) =>
        annotation.startsWith("::error file=src/broken.ts,line=5,"),
      ).length,
      atClean: annotations.filter((annotation) => annotation.startsWith("::error file=src/clean.ts,"))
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
