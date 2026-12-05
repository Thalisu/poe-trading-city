import type { Gate, Location } from "./types.ts";

type TscDiagnostic =
  | { kind: "located"; at: Location; code: string; message: string }
  | { kind: "global"; code: string; message: string };

const LOCATED = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/;
const GLOBAL = /^error (TS\d+): (.*)$/;

function parseDiagnostics(stdout: string): TscDiagnostic[] {
  const diagnostics: TscDiagnostic[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const located = LOCATED.exec(line);
    if (located !== null) {
      const [, file = "", lineNumber = "1", code = "", message = ""] = located;
      diagnostics.push({
        kind: "located",
        at: {
          kind: "line",
          file: file.replaceAll("\\", "/"),
          line: Number(lineNumber),
        },
        code,
        message,
      });
      continue;
    }
    const global = GLOBAL.exec(line);
    if (global !== null) {
      const [, code = "", message = ""] = global;
      diagnostics.push({ kind: "global", code, message });
    }
  }
  return diagnostics;
}

export const gate: Gate<"typecheck", "tsc"> = {
  id: "typecheck",
  title: "Typecheck",
  requires: ["tsc"],
  async check(ctx) {
    const { code, stdout, stderr } = await ctx.exec({
      tool: "tsc",
      args: ["--noEmit", "--pretty", "false"],
    });
    if (code === 0) return { kind: "clean", warnings: [] };
    const diagnostics = parseDiagnostics(stdout);
    const violations: { at: Location; rule: string; message: string }[] = [];
    for (const diagnostic of diagnostics) {
      if (diagnostic.kind === "global") {
        throw new Error(
          `tsc reported ${diagnostic.code} without a location: ${diagnostic.message}`,
        );
      }
      violations.push({
        at: diagnostic.at,
        rule: diagnostic.code,
        message: diagnostic.message,
      });
    }
    const [first, ...rest] = violations;
    if (first === undefined) {
      throw new Error(
        `tsc exited with code ${code} and no diagnostics: ${stdout.trim()} ${stderr.trim()}`.trim(),
      );
    }
    return { kind: "violations", violations: [first, ...rest], warnings: [] };
  },
};
