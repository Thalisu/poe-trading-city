import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished } from "vitest";

import { atRepositoryRoot } from "@/test/helpers/repository-root";

export type GateRun = { code: number; lines: readonly string[] };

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
      ["-c", "user.name=gate-test", "-c", "user.email=gate-test@example.invalid", ...args],
      { cwd: tree, stdio: "ignore" },
    );
  git("init", "--quiet");
  git("add", "--all");
  git("commit", "--quiet", "--no-verify", "--message", "fixture");
  return tree;
};

/**
 * Runs `pnpm gate <id> --cwd <tree>` from the repository root, the way the maintainer and CI run a gate.
 * `lines` holds stdout and stderr, in arrival order, without empty lines.
 */
export const runGateCli = ({ id, tree }: { id: string; tree: string }): Promise<GateRun> =>
  new Promise((resolve, reject) => {
    const child = spawn("pnpm", ["gate", id, "--cwd", tree], {
      cwd: atRepositoryRoot(""),
      env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" },
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", (code) =>
      resolve({
        code: code ?? 1,
        lines: output.split(/\r?\n/).filter((line) => line.trim() !== ""),
      }),
    );
  });
