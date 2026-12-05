import { execFile, execFileSync, spawn } from "node:child_process";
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
  const toolPath = (tool: string) => join(cwd, "node_modules", ".bin", tool);
  return {
    cwd,
    repoRoot,
    env,
    hasTool(tool) {
      return existsSync(toolPath(tool));
    },
    treeFile(name) {
      const path = join(cwd, name);
      return existsSync(path) ? path : null;
    },
    async files(patterns) {
      const { stdout } = await execFileAsync(
        "git",
        [
          "ls-files",
          "--cached",
          "--others",
          "--exclude-standard",
          "--",
          ...patterns,
        ],
        { cwd },
      );
      return stdout.split("\n").filter((line) => line !== "");
    },
    exec({ tool, args, env: extraEnv = {} }) {
      return new Promise((resolve, reject) => {
        const child = spawn(toolPath(tool), args, {
          cwd,
          // Next's type augmentation makes NODE_ENV mandatory on ProcessEnv; a child's env need not carry it.
          env: { ...env, ...extraEnv } as NodeJS.ProcessEnv,
          stdio: ["ignore", "pipe", "pipe"],
        });
        const stdout: Buffer[] = [];
        const stderr: Buffer[] = [];
        child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
        child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
        child.on("error", reject);
        child.on("close", (code, signal) => {
          if (code === null) {
            reject(new Error(`${tool} died on signal ${signal}`));
            return;
          }
          resolve({
            code,
            stdout: Buffer.concat(stdout).toString("utf8"),
            stderr: Buffer.concat(stderr).toString("utf8"),
          });
        });
      });
    },
  };
}
