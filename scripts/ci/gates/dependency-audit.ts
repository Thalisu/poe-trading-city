import { isRecord, parseJson } from "../lib/json.ts";
import type { Gate, Violation } from "./types.ts";

const SEVERITIES = ["info", "low", "moderate", "high", "critical"] as const;

type AuditSeverity = (typeof SEVERITIES)[number];

type Advisory = {
  id: string;
  url: string;
  title: string;
  severity: AuditSeverity;
  module: string;
  versions: readonly [string, ...string[]];
};

function isSeverity(value: unknown): value is AuditSeverity {
  return SEVERITIES.some((severity) => severity === value);
}

function parseAdvisory(value: unknown): Advisory | null {
  if (
    !isRecord(value) ||
    typeof value.url !== "string" ||
    typeof value.title !== "string" ||
    typeof value.module_name !== "string" ||
    !isSeverity(value.severity) ||
    !Array.isArray(value.findings)
  ) {
    return null;
  }
  const findings: unknown[] = value.findings;
  const versions = [
    ...new Set(
      findings.flatMap((finding) =>
        isRecord(finding) && typeof finding.version === "string"
          ? [finding.version]
          : [],
      ),
    ),
  ];
  const [first, ...rest] = versions;
  if (first === undefined) return null;
  const id =
    typeof value.github_advisory_id === "string"
      ? value.github_advisory_id
      : String(value.id);
  return {
    id,
    url: value.url,
    title: value.title,
    severity: value.severity,
    module: value.module_name,
    versions: [first, ...rest],
  };
}

function parseAdvisories(text: string): Advisory[] | null {
  const parsed = parseJson(text);
  if (!isRecord(parsed) || !isRecord(parsed.advisories)) return null;
  const advisories: Advisory[] = [];
  for (const value of Object.values(parsed.advisories)) {
    const advisory = parseAdvisory(value);
    if (advisory === null) return null;
    advisories.push(advisory);
  }
  return advisories;
}

function toViolation(advisory: Advisory): Violation {
  return {
    at: { kind: "file", file: "pnpm-lock.yaml" },
    rule: advisory.id,
    message: `${advisory.module}@${advisory.versions.join(", ")} (${advisory.severity}): ${advisory.title} ${advisory.url}`,
  };
}

export const gate: Gate<"dependency-audit", "pnpm"> = {
  id: "dependency-audit",
  title: "Dependency audit",
  requires: ["pnpm"],
  async check(ctx) {
    const { code, stdout, stderr } = await ctx.exec({
      tool: "pnpm",
      args: ["audit", "--json"],
    });
    if (code !== 0 && code !== 1) {
      throw new Error(`pnpm audit exited with code ${code}: ${stderr.trim()}`);
    }
    const advisories = parseAdvisories(stdout);
    if (advisories === null) {
      throw new Error(
        `pnpm audit wrote output that is not readable: ${stderr.trim()}`,
      );
    }
    const [first, ...rest] = advisories.map(toViolation);
    if (first === undefined) {
      if (code === 1) {
        throw new Error("pnpm audit reported advisories but none were parsed");
      }
      return { kind: "clean", warnings: [] };
    }
    return { kind: "violations", violations: [first, ...rest], warnings: [] };
  },
};
