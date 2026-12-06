import type { Gate, Outcome } from "./gates/types.ts";

export function report(
  gate: Pick<Gate, "id" | "title">,
  outcome: Outcome,
): string {
  switch (outcome.kind) {
    case "clean":
      return [...outcome.warnings, `${gate.title} gate PASSED`].join("\n");
    case "violations":
      return [
        ...outcome.warnings,
        ...outcome.violations.flatMap(({ at, rule, message }) => {
          switch (at.kind) {
            case "line":
              return [
                `::error file=${at.file},line=${at.line},title=${gate.title}: ${rule}::${message}`,
                `${at.file}:${at.line} ${rule} ${message}`,
              ];
            case "file":
              return [
                `::error file=${at.file},title=${gate.title}: ${rule}::${message}`,
                `${at.file} ${rule} ${message}`,
              ];
            case "commit":
              return [
                `::error file=${at.file},line=${at.line},title=${gate.title}: ${rule}::commit ${at.commit}: ${message}`,
                `${at.file}:${at.line} ${rule} commit ${at.commit}: ${message}`,
              ];
            default: {
              const _exhaustive: never = at;
              return _exhaustive;
            }
          }
        }),
        `${gate.title} gate FAILED: ${outcome.violations.length} violation(s) in ${new Set(outcome.violations.map((v) => v.at.file)).size} file(s)`,
      ].join("\n");
    case "rejected":
      return `${gate.title} gate FAILED: ${outcome.reason}`;
    case "skipped":
      return `${gate.title} gate SKIPPED: ${outcome.reason}`;
    case "cannot-run":
      return `${gate.title} gate COULD NOT RUN: ${outcome.cause}`;
    case "rejected":
      return `${gate.title} gate FAILED: ${outcome.reason}`;
    default: {
      const _exhaustive: never = outcome;
      return _exhaustive;
    }
  }
}

export function usage(message: string): string {
  return `${message}\nusage: pnpm gate <gate-id> [--cwd <dir>]`;
}
