// @vitest-environment node
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

const alphanumerics =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

// Assembled at runtime so this file never holds a token-shaped literal that a scanner or push protection would flag.
const fakeGithubToken = () =>
  ["gh", "p_"].join("") +
  Array.from(
    { length: 36 },
    (_, index) => alphanumerics[(index * 17 + 5) % alphanumerics.length],
  ).join("");

const git = (tree: string, ...args: string[]) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=gate-test",
      "-c",
      "user.email=gate-test@example.invalid",
      ...args,
    ],
    { cwd: tree, encoding: "utf8" },
  ).trim();

const commitFile = (tree: string, path: string, content: string | null) => {
  if (content === null) rmSync(join(tree, path));
  else {
    mkdirSync(dirname(join(tree, path)), { recursive: true });
    writeFileSync(join(tree, path), content);
  }
  git(tree, "add", "--all");
  git(tree, "commit", "--quiet", "--no-verify", "--message", `touch ${path}`);
  return git(tree, "rev-parse", "HEAD");
};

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
