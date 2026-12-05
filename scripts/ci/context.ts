import { execFile, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

import type { GateContext } from "./gates/types.ts";

const execFileAsync = promisify(execFile);

export function findRepoRoot(cwd: string): string {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return cwd;
  }
}

export function createContext(options: {
  cwd: string;
  repoRoot: string;
  env: Readonly<Record<string, string | undefined>>;
}): GateContext {
  const { cwd, repoRoot, env } = options;
  return {
    cwd,
    repoRoot,
    env,
    treeFile(name) {
      const path = join(cwd, name);
      return existsSync(path) ? path : null;
    },
    async files(patterns) {
      const { stdout } = await execFileAsync(
        "git",
        ["ls-files", "--cached", "--others", "--exclude-standard", "--", ...patterns],
        { cwd },
      );
      return stdout.split("\n").filter((line) => line !== "");
    },
  };
}
