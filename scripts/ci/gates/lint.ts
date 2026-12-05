import { existsSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { isRecord } from "../lib/json.ts";
import type { Gate, Location } from "./types.ts";

type LintFinding = {
  severity: "error" | "warning";
  at: Location;
  rule: string;
  message: string;
};

function parseFindings(stdout: string, cwd: string): LintFinding[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const findings: LintFinding[] = [];
  const results: unknown[] = parsed;
  for (const result of results) {
    if (!isRecord(result)) return null;
    const { filePath, messages: rawMessages } = result;
    if (typeof filePath !== "string" || !Array.isArray(rawMessages))
      return null;
    const messages: unknown[] = rawMessages;
    const file = relative(cwd, filePath).split(sep).join("/");
    for (const entry of messages) {
      if (!isRecord(entry)) return null;
      const { severity, line, ruleId, message } = entry;
      if (typeof message !== "string") return null;
      if (severity !== 1 && severity !== 2) continue;
      findings.push({
        severity: severity === 2 ? "error" : "warning",
        at: {
          kind: "line",
          file,
          line: typeof line === "number" && line >= 1 ? line : 1,
        },
        rule: typeof ruleId === "string" ? ruleId : "eslint",
        message,
      });
    }
  }
  return findings;
}

const LINTED_EXTENSIONS = [
  "js",
  "jsx",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "mts",
  "cts",
];

export const gate: Gate<"lint", "eslint"> = {
  id: "lint",
  title: "Lint",
  requires: ["eslint"],
  async check(ctx) {
    const targets = (
      await ctx.files(LINTED_EXTENSIONS.map((extension) => `*.${extension}`))
    ).filter((file) => existsSync(join(ctx.cwd, file)));
    if (targets.length === 0) return { kind: "clean", warnings: [] };
    const { code, stdout, stderr } = await ctx.exec({
      tool: "eslint",
      args: ["--format", "json", "--no-warn-ignored", "--", ...targets],
    });
    if (code !== 0 && code !== 1) {
      throw new Error(`eslint exited with code ${code}: ${stderr.trim()}`);
    }
    const findings = parseFindings(stdout, ctx.cwd);
    if (findings === null) {
      throw new Error(
        `eslint printed output that is not a JSON report: ${stderr.trim()}`,
      );
    }
    const warnings = findings
      .filter((finding) => finding.severity === "warning")
      .map(
        (finding) =>
          `${finding.at.file}:${finding.at.kind === "line" ? finding.at.line : 1} ${finding.rule} ${finding.message}`,
      );
    const [first, ...rest] = findings
      .filter((finding) => finding.severity === "error")
      .map(({ at, rule, message }) => ({ at, rule, message }));
    if (first === undefined) return { kind: "clean", warnings };
    return { kind: "violations", violations: [first, ...rest], warnings };
  },
};
