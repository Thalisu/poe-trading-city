import { resolve } from "node:path";

import { isGateId, type GateId } from "./gates/index.ts";
import type { Gate, GateContext, Outcome } from "./gates/types.ts";

export type Invocation =
  | { kind: "run"; id: GateId; cwd: string }
  | { kind: "usage-error"; message: string };

export type ExitCode = 0 | 1 | 2 | 64;

export function parseInvocation(
  argv: readonly string[],
  processCwd: string,
): Invocation {
  const [id, ...rest] = argv;
  if (id === undefined)
    return { kind: "usage-error", message: "missing gate id" };
  if (!isGateId(id))
    return { kind: "usage-error", message: `unknown gate "${id}"` };

  let cwd = processCwd;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] !== "--cwd") {
      return {
        kind: "usage-error",
        message: `unexpected argument "${rest[i]}"`,
      };
    }
    const dir = rest[i + 1];
    if (dir === undefined)
      return { kind: "usage-error", message: "--cwd needs a directory" };
    cwd = resolve(processCwd, dir);
    i++;
  }
  return { kind: "run", id, cwd };
}

export async function runGate(gate: Gate, ctx: GateContext): Promise<Outcome> {
  const missing = gate.requires.find((tool) => !ctx.hasTool(tool));
  if (missing !== undefined) {
    return {
      kind: "cannot-run",
      cause: `required tool "${missing}" is not installed`,
    };
  }
  try {
    return await gate.check(ctx);
  } catch (thrown) {
    return {
      kind: "cannot-run",
      cause: thrown instanceof Error ? thrown.message : String(thrown),
    };
  }
}

export function exitCodeOf(outcome: Outcome): ExitCode {
  switch (outcome.kind) {
    case "clean":
    case "skipped":
      return 0;
    case "violations":
    case "rejected":
      return 1;
    case "cannot-run":
      return 2;
    default: {
      const _exhaustive: never = outcome;
      return _exhaustive;
    }
  }
}
