import { execFileSync, spawn } from "node:child_process";
import {
  accessSync,
  appendFileSync,
  constants,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { onTestFinished } from "vitest";

import { main } from "@/scripts/ci/gate";
import type { SystemToolName } from "@/scripts/ci/tools";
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

// The runner's NODE_ENV is Vitest's `test`; a gate must see the environment of a maintainer's shell, not the runner's.
const withoutRunnerVariables = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const kept = { ...env };
  for (const name of Object.keys(kept))
    if (name.startsWith("GITHUB_") || name === "NODE_ENV") delete kept[name];
  return kept;
};

const onTestPath = (command: string): string => {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (dir === "") continue;
    const candidate = join(dir, command);
    try {
      if (!statSync(candidate).isFile()) continue;
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      continue;
    }
  }
  throw new Error(`"${command}" is not on the test's own PATH`);
};

const pathHolding = (commands: readonly string[]): string => {
  const bin = mkdtempSync(join(tmpdir(), "gate-path-"));
  onTestFinished(() => rmSync(bin, { recursive: true, force: true }));
  for (const command of commands)
    symlinkSync(onTestPath(command), join(bin, command));
  return bin;
};

const gateEnvironment = ({
  env,
  onPath,
}: {
  env: Readonly<Record<string, string>>;
  onPath: readonly SystemToolName[] | undefined;
}): NodeJS.ProcessEnv => ({
  ...withoutRunnerVariables(process.env),
  ...env,
  ...(onPath === undefined ? {} : { PATH: pathHolding(["node", ...onPath]) }),
  FORCE_COLOR: "0",
  NO_COLOR: "1",
});

/**
 * Runs the gate `id` over `tree` by calling the CLI's own `main` in this process, with the same arguments
 * `pnpm gate <id> --cwd <tree>` hands it, so the gate's module is covered by the test that runs it (a child
 * process's coverage never reaches the runner, and mutation testing then reads every mutant as uncovered).
 * `lines` holds the gate's own report (what the CLI writes to stdout), so its last line is the gate's verdict;
 * `stderr` holds what the CLI writes to stderr, a usage error for instance. Both drop empty lines.
 * Every `GITHUB_`-prefixed variable is dropped from the inherited environment, so a run inside a CI job never reads
 * that job's own event; `env` is laid over what remains.
 * With `onPath`, the gate's `PATH` is a fresh directory holding only `node` and the listed commands (each resolved
 * on the test's own `PATH`). The gate looks its system tools up on that `PATH`, but the `git` calls it makes itself
 * still use the test's own.
 */
export const runGateCli = async ({
  id,
  tree,
  env = {},
  onPath,
}: {
  id: string;
  tree: string;
  env?: Readonly<Record<string, string>>;
  onPath?: readonly SystemToolName[];
}): Promise<GateRun> => {
  let stdout = "";
  let stderr = "";
  const code = await main([id, "--cwd", tree], {
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
    cwd: atRepositoryRoot(""),
    env: gateEnvironment({ env, onPath }),
  });
  return { code, lines: nonEmptyLines(stdout), stderr: nonEmptyLines(stderr) };
};

/**
 * Runs `pnpm gate <id> --cwd <tree>` from the repository root as a child process, the way the maintainer and CI
 * run a gate, so the CLI entry itself is exercised. Output and environment are as for `runGateCli`, except that
 * `stderr` also holds pnpm's script banner and its `ELIFECYCLE` trailer on a non-zero exit.
 */
export const runGateProcess = ({
  id,
  tree,
  env = {},
}: {
  id: string;
  tree: string;
  env?: Readonly<Record<string, string>>;
}): Promise<GateRun> =>
  runPnpmAtRoot({ args: ["gate", id, "--cwd", tree], env, stdin: "pipe" });

const runPnpmAtRoot = ({
  args,
  env,
  stdin,
}: {
  args: readonly string[];
  env: Readonly<Record<string, string>>;
  stdin: "pipe" | "ignore";
}): Promise<GateRun> =>
  new Promise((resolve, reject) => {
    const options = {
      cwd: atRepositoryRoot(""),
      env: gateEnvironment({ env, onPath: undefined }),
    };
    const child =
      stdin === "ignore"
        ? spawn("pnpm", args, { ...options, stdio: ["ignore", "pipe", "pipe"] })
        : spawn("pnpm", args, options);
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

/**
 * Runs `pnpm rulesets:apply --cwd <tree>` from the repository root, the way the maintainer applies the versioned
 * rulesets and repository settings. Output and environment are as for `runGateCli`; stdin is closed, so a command
 * that asks for confirmation fails instead of hanging.
 */
export const runRulesetsApply = ({
  tree,
  env = {},
}: {
  tree: string;
  env?: Readonly<Record<string, string>>;
}): Promise<GateRun> =>
  runPnpmAtRoot({
    args: ["rulesets:apply", "--cwd", tree],
    env,
    stdin: "ignore",
  });
