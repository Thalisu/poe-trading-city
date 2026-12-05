// @vitest-environment node
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

test("fails with one annotation at the semgrep finding and none at the clean file", async () => {
  const tree = plantTree({
    "src/clean.ts": 'export const greeting = "hello";\n',
    "src/unsafe.ts":
      'import https from "node:https";\n\nexport const agent = new https.Agent({ rejectUnauthorized: false });\n',
  });

  const { lines } = await runGateCli({ id: "sast", tree });
  const annotations = lines.filter((line) => line.startsWith("::error"));

  expect({
    lastLineFailed: lines.at(-1)?.startsWith("SAST gate FAILED") ?? false,
    annotations: annotations.length,
    atFinding: annotations.filter((annotation) =>
      annotation.startsWith("::error file=src/unsafe.ts,line=3,title=SAST: "),
    ).length,
    atClean: annotations.filter((annotation) =>
      annotation.startsWith("::error file=src/clean.ts,"),
    ).length,
  }).toEqual({
    lastLineFailed: true,
    annotations: 1,
    atFinding: 1,
    atClean: 0,
  });
}, 60_000);
