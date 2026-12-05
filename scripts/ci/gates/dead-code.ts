import { sep } from "node:path";

import type { Gate, Location, Violation } from "./types.ts";

type KnipFinding =
  | { kind: "unused-file"; at: Location }
  | { kind: "unused-export"; at: Location; name: string }
  | { kind: "unused-dependency"; at: Location; name: string; dev: boolean };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toPosix(path: string): string {
  return path.split(sep).join("/");
}

function namedEntries(value: unknown): { name: string; line: number | null }[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const entries: unknown[] = value;
  const named: { name: string; line: number | null }[] = [];
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry.name !== "string") return null;
    named.push({
      name: entry.name,
      line: typeof entry.line === "number" && entry.line >= 1 ? entry.line : null,
    });
  }
  return named;
}

function parseFindings(stdout: string): KnipFinding[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.issues)) return null;
  const issues: unknown[] = parsed.issues;
  const findings: KnipFinding[] = [];
  for (const issue of issues) {
    if (!isRecord(issue) || typeof issue.file !== "string") return null;
    const file = toPosix(issue.file);
    const files = namedEntries(issue.files);
    const exports = namedEntries(issue.exports);
    const dependencies = namedEntries(issue.dependencies);
    const devDependencies = namedEntries(issue.devDependencies);
    if (files === null || exports === null || dependencies === null || devDependencies === null) {
      return null;
    }
    for (const entry of files) {
      findings.push({ kind: "unused-file", at: { kind: "file", file: toPosix(entry.name) } });
    }
    for (const entry of exports) {
      findings.push({
        kind: "unused-export",
        at:
          entry.line === null
            ? { kind: "file", file }
            : { kind: "line", file, line: entry.line },
        name: entry.name,
      });
    }
    for (const entry of dependencies) {
      findings.push({
        kind: "unused-dependency",
        at: { kind: "file", file },
        name: entry.name,
        dev: false,
      });
    }
    for (const entry of devDependencies) {
      findings.push({
        kind: "unused-dependency",
        at: { kind: "file", file },
        name: entry.name,
        dev: true,
      });
    }
  }
  return findings;
}

function toViolation(finding: KnipFinding): Violation {
  switch (finding.kind) {
    case "unused-file":
      return { at: finding.at, rule: "unused-file", message: "Unused file" };
    case "unused-export":
      return {
        at: finding.at,
        rule: "unused-export",
        message: `Unused export ${finding.name}`,
      };
    case "unused-dependency":
      return {
        at: finding.at,
        rule: "unused-dependency",
        message: `Unused ${finding.dev ? "devDependency" : "dependency"} ${finding.name}`,
      };
    default: {
      const _exhaustive: never = finding;
      return _exhaustive;
    }
  }
}

export const gate: Gate<"dead-code", "knip"> = {
  id: "dead-code",
  title: "Dead code",
  requires: ["knip"],
  async check(ctx) {
    const { code, stdout, stderr } = await ctx.exec({
      tool: "knip",
      args: ["--reporter", "json", "--no-progress", "--no-config-hints"],
    });
    if (code !== 0 && code !== 1) {
      throw new Error(`knip exited with code ${code}: ${stderr.trim()}`);
    }
    if (code === 0) return { kind: "clean", warnings: [] };
    const findings = parseFindings(stdout);
    if (findings === null) {
      throw new Error(`knip printed output that is not a JSON report: ${stderr.trim()}`);
    }
    const [first, ...rest] = findings.map(toViolation);
    if (first === undefined) {
      throw new Error(`knip exited with code 1 but reported no findings: ${stderr.trim()}`);
    }
    return { kind: "violations", violations: [first, ...rest], warnings: [] };
  },
};
