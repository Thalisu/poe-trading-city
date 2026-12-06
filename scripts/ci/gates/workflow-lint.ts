import { join } from "node:path";
import { isRecord, parseJson } from "../lib/json.ts";
import type { Gate, Violation } from "./types.ts";

const ZIZMOR_CONFIG = join(import.meta.dirname, "workflow-lint.zizmor.yml");

const PATTERNS = [
  ".github/workflows/*.yml",
  ".github/workflows/*.yaml",
  ".github/**/action.yml",
  ".github/**/action.yaml",
];

function isPrimary(location: unknown): boolean {
  return (
    isRecord(location) &&
    isRecord(location.symbolic) &&
    location.symbolic.kind === "Primary"
  );
}

function parseFinding(value: unknown): Violation | null {
  if (
    !isRecord(value) ||
    typeof value.ident !== "string" ||
    typeof value.desc !== "string" ||
    !Array.isArray(value.locations)
  ) {
    return null;
  }
  const locations: unknown[] = value.locations;
  const primary = locations.find(isPrimary);
  if (
    !isRecord(primary) ||
    !isRecord(primary.symbolic) ||
    !isRecord(primary.symbolic.key) ||
    !isRecord(primary.symbolic.key.Local) ||
    typeof primary.symbolic.key.Local.verbatim_path !== "string" ||
    !isRecord(primary.concrete) ||
    !isRecord(primary.concrete.location) ||
    !isRecord(primary.concrete.location.start_point) ||
    typeof primary.concrete.location.start_point.row !== "number"
  ) {
    return null;
  }
  const annotation = primary.symbolic.annotation;
  return {
    at: {
      kind: "line",
      file: primary.symbolic.key.Local.verbatim_path,
      line: primary.concrete.location.start_point.row + 1,
    },
    rule: value.ident,
    message:
      typeof annotation === "string" && annotation !== ""
        ? `${value.desc}: ${annotation}`
        : value.desc,
  };
}

function parseFindings(text: string): Violation[] | null {
  const parsed = parseJson(text);
  if (!Array.isArray(parsed)) return null;
  const items: unknown[] = parsed;
  const findings: Violation[] = [];
  for (const item of items) {
    if (isRecord(item) && item.ignored === true) continue;
    const finding = parseFinding(item);
    if (finding === null) return null;
    findings.push(finding);
  }
  return findings;
}

export const gate: Gate<"workflow-lint", "zizmor"> = {
  id: "workflow-lint",
  title: "Workflow lint",
  requires: ["zizmor"],
  async check(ctx) {
    const targets = await ctx.files(PATTERNS);
    if (targets.length === 0) return { kind: "clean", warnings: [] };

    const { code, stdout, stderr } = await ctx.exec({
      tool: "zizmor",
      args: [
        "--offline",
        "--no-exit-codes",
        "--format",
        "json",
        "--config",
        ZIZMOR_CONFIG,
        ...targets,
      ],
    });
    if (code !== 0) {
      throw new Error(`zizmor exited with code ${code}: ${stderr.trim()}`);
    }
    const findings = parseFindings(stdout);
    if (findings === null) {
      throw new Error(
        `zizmor wrote a report that is not readable: ${stderr.trim()}`,
      );
    }
    const [first, ...rest] = findings;
    if (first === undefined) return { kind: "clean", warnings: [] };
    return { kind: "violations", violations: [first, ...rest], warnings: [] };
  },
};
