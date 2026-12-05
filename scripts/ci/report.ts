import type { Gate, Outcome } from "./gates/types.ts";

export function report(gate: Pick<Gate, "id" | "title">, outcome: Outcome): string {
  switch (outcome.kind) {
    case "clean":
      return [...outcome.warnings, `${gate.title} gate PASSED`].join("\n");
    case "violations":
      return [...outcome.warnings, `${gate.title} gate FAILED`].join("\n");
    case "cannot-run":
      return `${gate.title} gate cannot run: ${outcome.cause}`;
    default: {
      const _exhaustive: never = outcome;
      return _exhaustive;
    }
  }
}

export function usage(message: string): string {
  return `${message}\nusage: pnpm gate <gate-id> [--cwd <dir>]`;
}
