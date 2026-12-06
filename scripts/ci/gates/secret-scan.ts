import { isRecord, parseJson } from "../lib/json.ts";
import type { Gate, Location, Violation } from "./types.ts";

type Leak = {
  readonly at: Extract<Location, { kind: "commit" }>;
  readonly rule: string;
  readonly description: string;
};

function parseLeak(value: unknown): Leak | null {
  if (
    !isRecord(value) ||
    typeof value.RuleID !== "string" ||
    typeof value.Description !== "string" ||
    typeof value.File !== "string" ||
    typeof value.StartLine !== "number" ||
    typeof value.Commit !== "string"
  ) {
    return null;
  }
  return {
    at: {
      kind: "commit",
      commit: value.Commit,
      file: value.File,
      line: value.StartLine,
    },
    rule: value.RuleID,
    description: value.Description,
  };
}

function parseLeaks(text: string): Leak[] | null {
  if (text.trim() === "") return [];
  const parsed = parseJson(text);
  if (!Array.isArray(parsed)) return null;
  const items: unknown[] = parsed;
  const leaks = new Map<string, Leak>();
  for (const item of items) {
    const leak = parseLeak(item);
    if (leak === null) return null;
    const key = JSON.stringify([
      leak.at.commit,
      leak.at.file,
      leak.at.line,
      leak.rule,
    ]);
    if (!leaks.has(key)) leaks.set(key, leak);
  }
  return [...leaks.values()];
}

export const gate: Gate<"secret-scan", "gitleaks" | "git"> = {
  id: "secret-scan",
  title: "Secret scan",
  requires: ["gitleaks", "git"],
  async check(ctx) {
    const shallow = await ctx.exec({
      tool: "git",
      args: ["rev-parse", "--is-shallow-repository"],
    });
    const answer = shallow.stdout.trim();
    if (shallow.code !== 0 || (answer !== "true" && answer !== "false")) {
      throw new Error(
        `git could not tell whether the checkout is shallow (exit ${shallow.code}): ${answer || shallow.stderr.trim()}`,
      );
    }
    if (answer === "true") {
      return {
        kind: "cannot-run",
        cause:
          "the checkout is shallow, so the whole history cannot be scanned",
      };
    }
    const { code, stdout, stderr } = await ctx.exec({
      tool: "gitleaks",
      args: [
        "git",
        ctx.cwd,
        "--redact",
        "--no-banner",
        "--exit-code",
        "1",
        "--report-format",
        "json",
        "--report-path",
        "-",
      ],
    });
    if (code !== 0 && code !== 1) {
      throw new Error(`gitleaks exited with code ${code}: ${stderr.trim()}`);
    }
    const leaks = parseLeaks(stdout);
    if (leaks === null) {
      throw new Error(
        `gitleaks wrote a report that is not readable: ${stderr.trim()}`,
      );
    }
    const [first, ...rest] = leaks.map(
      ({ at, rule, description }): Violation => ({
        at,
        rule,
        message: description,
      }),
    );
    if (first === undefined) {
      if (code === 1) {
        throw new Error("gitleaks reported leaks but none were parsed");
      }
      return { kind: "clean", warnings: [] };
    }
    if (code === 0) {
      throw new Error("gitleaks exited 0 but leaks were parsed");
    }
    return { kind: "violations", violations: [first, ...rest], warnings: [] };
  },
};
