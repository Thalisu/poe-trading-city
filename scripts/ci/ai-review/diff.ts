import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type { GateContext } from "../gates/types.ts";

const execFileAsync = promisify(execFile);

type Range = { readonly base: string; readonly head: string };

async function git(
  ctx: Pick<GateContext, "cwd">,
  args: readonly string[],
): Promise<string> {
  const { stdout } = await execFileAsync("git", [...args], {
    cwd: ctx.cwd,
    maxBuffer: 256 * 1024 * 1024,
  });
  return stdout;
}

/** Returns the unified diff from `base` to `head` (`git diff base...head`); rejects when git fails. */
export function readPullRequestDiff(
  ctx: Pick<GateContext, "cwd">,
  { base, head }: Range,
): Promise<string> {
  return git(ctx, ["diff", `${base}...${head}`]);
}

/** Returns the paths changed from `base` to `head` (`git diff --name-only base...head`); rejects when git fails. */
export async function readChangedFiles(
  ctx: Pick<GateContext, "cwd">,
  { base, head }: Range,
): Promise<readonly string[]> {
  const stdout = await git(ctx, ["diff", "--name-only", `${base}...${head}`]);
  return stdout.split("\n").filter((line) => line !== "");
}
