// @vitest-environment node
import { expect, test } from "vitest";

import { linkToolchain, plantTree, runGateCli } from "@/test/helpers/gate-cli";

test(
  "fails with one file-level annotation at the unformatted file and none at the formatted one",
  async () => {
    const tree = plantTree({
      ".prettierrc.json": "{}\n",
      "src/formatted.ts": 'export const greeting = "hello";\n',
      "src/unformatted.ts": "export const   greeting   =   'hello'\n",
    });
    linkToolchain({ tree });

    const { lines } = await runGateCli({ id: "format", tree });
    const annotations = lines.filter((line) => line.startsWith("::error"));
    const annotationsAt = (file: string) =>
      annotations.filter((annotation) => annotation.startsWith(`::error file=${file},`)).length;

    expect({
      lastLineFailed: lines.at(-1)?.startsWith("Format gate FAILED") ?? false,
      atUnformatted: annotationsAt("src/unformatted.ts"),
      atFormatted: annotationsAt("src/formatted.ts"),
    }).toEqual({
      lastLineFailed: true,
      atUnformatted: 1,
      atFormatted: 0,
    });
  },
  60_000,
);
