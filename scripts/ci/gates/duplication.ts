import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";

import { isRecord } from "../lib/json.ts";
import type { Gate, Violation } from "./types.ts";

type Span = { file: string; start: number; end: number };
type Clone = { first: Span; second: Span; lines: number };

function parseSpan(value: unknown): Span | null {
  if (
    !isRecord(value) ||
    typeof value.name !== "string" ||
    typeof value.start !== "number" ||
    typeof value.end !== "number"
  ) {
    return null;
  }
  return { file: value.name, start: value.start, end: value.end };
}

function parseClones(text: string): Clone[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.duplicates)) return null;
  const duplicates: unknown[] = parsed.duplicates;
  const clones: Clone[] = [];
  for (const duplicate of duplicates) {
    if (!isRecord(duplicate) || typeof duplicate.lines !== "number")
      return null;
    const first = parseSpan(duplicate.firstFile);
    const second = parseSpan(duplicate.secondFile);
    if (first === null || second === null) return null;
    clones.push({ first, second, lines: duplicate.lines });
  }
  return clones;
}

function describe(span: Span, cwd: string, lines: number): string {
  const file = relative(cwd, span.file).split(sep).join("/");
  return `Duplicated block of ${lines} lines, also at ${file}:${span.start}-${span.end}`;
}

function toViolations(clone: Clone, cwd: string): [Violation, Violation] {
  const at = (span: Span, other: Span): Violation => ({
    at: {
      kind: "line",
      file: relative(cwd, span.file).split(sep).join("/"),
      line: span.start,
    },
    rule: "jscpd",
    message: describe(other, cwd, clone.lines),
  });
  return [at(clone.first, clone.second), at(clone.second, clone.first)];
}

export const gate: Gate<"duplication", "jscpd"> = {
  id: "duplication",
  title: "Duplication",
  requires: ["jscpd"],
  async check(ctx) {
    const outDir = await mkdtemp(join(tmpdir(), "jscpd-"));
    try {
      const { code, stderr } = await ctx.exec({
        tool: "jscpd",
        args: [
          "--silent",
          "--absolute",
          "--reporters",
          "json",
          "--output",
          outDir,
        ],
      });
      let text: string;
      try {
        text = await readFile(join(outDir, "jscpd-report.json"), "utf8");
      } catch {
        throw new Error(
          `jscpd exited with code ${code} and wrote no report: ${stderr.trim()}`,
        );
      }
      const clones = parseClones(text);
      if (clones === null) {
        throw new Error(
          `jscpd wrote a report that is not readable: ${stderr.trim()}`,
        );
      }
      const [first, ...rest] = clones.flatMap((clone) =>
        toViolations(clone, ctx.cwd),
      );
      if (first === undefined) return { kind: "clean", warnings: [] };
      return { kind: "violations", violations: [first, ...rest], warnings: [] };
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  },
};
