// @vitest-environment node
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";

import {
  commitFile,
  git,
  plantTree,
  runGateCli,
} from "@/test/helpers/gate-cli";

const alphanumerics =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

// Assembled at runtime so this file never holds a token-shaped literal that a scanner or push protection would flag.
const fakeGithubToken = () =>
  ["gh", "p_"].join("") +
  Array.from(
    { length: 36 },
    (_, index) => alphanumerics[(index * 17 + 5) % alphanumerics.length],
  ).join("");

test("fails with one annotation at the commit that added a secret later deleted, without printing the secret", async () => {
  const secret = fakeGithubToken();
  const tree = plantTree({
    "README.md": "# fixture\n",
  });
  const addingCommit = commitFile(
    tree,
    "src/config.ts",
    `export const config = {\n  token: "${secret}",\n};\n`,
  );
  commitFile(tree, "src/config.ts", null);

  const { lines, stderr } = await runGateCli({ id: "secret-scan", tree });
  const annotations = lines.filter((line) => line.startsWith("::error"));

  expect({
    lastLineFailed:
      lines.at(-1)?.startsWith("Secret scan gate FAILED") ?? false,
    annotations: annotations.length,
    atAddingCommit: annotations.filter(
      (annotation) =>
        annotation.startsWith("::error file=src/config.ts,line=2,") &&
        annotation.includes(`commit ${addingCommit}`),
    ).length,
    secretPrinted: [...lines, ...stderr].some((line) => line.includes(secret)),
    fileAtHead: existsSync(join(tree, "src/config.ts")),
  }).toEqual({
    lastLineFailed: true,
    annotations: 1,
    atAddingCommit: 1,
    secretPrinted: false,
    fileAtHead: false,
  });
}, 60_000);

test("cannot run on a shallow clone, naming the shallow checkout instead of passing on one commit", async () => {
  const tree = plantTree({
    "README.md": "# fixture\n",
  });
  commitFile(tree, "src/greeting.ts", 'export const greeting = "hello";\n');
  const parent = mkdtempSync(join(tmpdir(), "gate-clone-"));
  onTestFinished(() => rmSync(parent, { recursive: true, force: true }));
  const clone = join(parent, "clone");
  git(parent, "clone", "--quiet", "--depth", "1", `file://${tree}`, clone);

  const { code, lines, stderr } = await runGateCli({
    id: "secret-scan",
    tree: clone,
  });
  const lastLine = lines.at(-1) ?? "";

  expect({
    couldNotRun: lastLine.startsWith("Secret scan gate COULD NOT RUN:"),
    namesShallow: lastLine.toLowerCase().includes("shallow"),
    exitedNonZero: code !== 0,
    printedPassed: [...lines, ...stderr].some((line) =>
      line.includes("PASSED"),
    ),
  }).toEqual({
    couldNotRun: true,
    namesShallow: true,
    exitedNonZero: true,
    printedPassed: false,
  });
}, 60_000);
