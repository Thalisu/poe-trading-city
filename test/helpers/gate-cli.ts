import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished } from "vitest";

import { atRepositoryRoot } from "@/test/helpers/repository-root";

export type GateRun = {
  code: number;
  lines: readonly string[];
  stderr: readonly string[];
};

/**
 * Plants `files` (relative path → content) in a fresh temporary git repository with every file committed,
 * and removes the repository when the current test finishes. Returns the repository's absolute path.
 */
export const plantTree = (files: Record<string, string>): string => {
  const tree = mkdtempSync(join(tmpdir(), "gate-tree-"));
  onTestFinished(() => rmSync(tree, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(tree, path)), { recursive: true });
    writeFileSync(join(tree, path), content);
  }
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=gate-test",
        "-c",
        "user.email=gate-test@example.invalid",
        ...args,
      ],
      { cwd: tree, stdio: "ignore" },
    );
  git("init", "--quiet");
  git("add", "--all");
  git("commit", "--quiet", "--no-verify", "--message", "fixture");
  return tree;
};

/**
 * Runs `git <args>` in `tree` as the fixture author and returns its trimmed stdout.
 */
export const git = (tree: string, ...args: string[]): string =>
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

/**
 * Writes `content` at `path` in `tree` (deletes the file when `content` is `null`), commits the change and
 * returns the new commit's hash.
 */
export const commitFile = (
  tree: string,
  path: string,
  content: string | null,
): string => {
  if (content === null) rmSync(join(tree, path));
  else {
    mkdirSync(dirname(join(tree, path)), { recursive: true });
    writeFileSync(join(tree, path), content);
  }
  git(tree, "add", "--all");
  git(tree, "commit", "--quiet", "--no-verify", "--message", `touch ${path}`);
  return git(tree, "rev-parse", "HEAD");
};

/**
 * Links the repository root's `node_modules` into `tree` as `node_modules`, so the gates find the repository's
 * toolchain in the tree's own `node_modules/.bin`, and lists it in the tree's `.git/info/exclude` so git never sees it.
 * A tree planted without this call is a tree where every tool is missing.
 */
export const linkToolchain = ({ tree }: { tree: string }): void => {
  symlinkSync(
    atRepositoryRoot("node_modules"),
    join(tree, "node_modules"),
    "dir",
  );
  mkdirSync(join(tree, ".git", "info"), { recursive: true });
  appendFileSync(join(tree, ".git", "info", "exclude"), "/node_modules\n");
};

const nonEmptyLines = (text: string) =>
  text.split(/\r?\n/).filter((line) => line.trim() !== "");

const withoutGithubVariables = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const kept = { ...env };
  for (const name of Object.keys(kept))
    if (name.startsWith("GITHUB_")) delete kept[name];
  return kept;
};

/**
 * Runs `pnpm gate <id> --cwd <tree>` from the repository root, the way the maintainer and CI run a gate.
 * `lines` holds the gate's own report (the child's stdout), so its last line is the gate's verdict; `stderr` holds
 * the rest, including pnpm's script banner and its `ELIFECYCLE` trailer on a non-zero exit. Both drop empty lines.
 * The gate never sees the runner's own `GITHUB_*` variables, so a run on CI reads only what `env` sets on top.
 */
export const runGateCli = ({
  id,
  tree,
  env = {},
}: {
  id: string;
  tree: string;
  env?: Readonly<Record<string, string>>;
}): Promise<GateRun> =>
  new Promise((resolve, reject) => {
    const child = spawn("pnpm", ["gate", id, "--cwd", tree], {
      cwd: atRepositoryRoot(""),
      env: {
        ...withoutGithubVariables(process.env),
        ...env,
        FORCE_COLOR: "0",
        NO_COLOR: "1",
      },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) =>
      resolve({
        code: code ?? 1,
        lines: nonEmptyLines(stdout),
        stderr: nonEmptyLines(stderr),
      }),
    );
  });
