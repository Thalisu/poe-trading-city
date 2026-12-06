import { execFile, execFileSync, spawn } from "node:child_process";
import { accessSync, constants, existsSync, statSync } from "node:fs";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

import type { GateContext } from "./gates/types.ts";
import { TOOLS, type ToolName } from "./tools.ts";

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

function findOnPath(
  name: string,
  pathVariable: string | undefined,
): string | null {
  for (const dir of (pathVariable ?? "").split(delimiter)) {
    if (dir === "") continue;
    const candidate = join(dir, name);
    try {
      if (!statSync(candidate).isFile()) continue;
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      continue;
    }
  }
  return null;
}

export function createContext(options: {
  cwd: string;
  repoRoot: string;
  env: Readonly<Record<string, string | undefined>>;
}): GateContext {
  const { cwd, repoRoot, env } = options;
  const toolPath = (tool: ToolName): string | null => {
    const kind = TOOLS[tool];
    switch (kind) {
      case "package": {
        const path = join(cwd, "node_modules", ".bin", tool);
        return existsSync(path) ? path : null;
      }
      case "system":
        return findOnPath(tool, env.PATH);
      default: {
        const _exhaustive: never = kind;
        return _exhaustive;
      }
    }
  };
  return {
    cwd,
    repoRoot,
    env,
    hasTool(tool) {
      return toolPath(tool) !== null;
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
        const path = toolPath(tool);
        if (path === null) {
          reject(new Error(`${tool} is not installed`));
          return;
        }
        const child = spawn(path, args, {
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
