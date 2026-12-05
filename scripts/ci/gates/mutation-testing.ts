import { listChangedFiles, type ChangedFile } from "../lib/pull-request.ts";
import { runStryker, type Mutant, type StrykerReport } from "../lib/stryker.ts";
import type { Gate, Outcome, Violation } from "./types.ts";

export type MutationTargets =
  | { readonly kind: "none"; readonly changed: number }
  | { readonly kind: "some"; readonly files: readonly [string, ...string[]] };

const TEST_FILE = /\.(test|spec)\.ts$/;
const CONFIG_FILE = /(^|\/)[^/]*\.config\.ts$/;

function isMutationTarget(path: string): boolean {
  if (!path.endsWith(".ts") || path.endsWith(".d.ts")) return false;
  if (TEST_FILE.test(path) || CONFIG_FILE.test(path)) return false;
  const firstSegment = path.split("/")[0] ?? "";
  if (
    firstSegment.startsWith(".") ||
    firstSegment === "test" ||
    firstSegment === "e2e"
  ) {
    return false;
  }
  return true;
}

/**
 * Selects the files mutation testing targets from the files a Release changes.
 * Keeps every present `.ts` source file, in input order, `scripts/ci/**` included.
 * Drops removed files, `.d.ts`, `.tsx` and other non-`.ts` files, tests (`*.test.ts`,
 * `*.spec.ts`, anything under top-level `test/` or `e2e/`) and configuration
 * (`*.config.ts`, anything under a top-level dot directory such as `.github/`).
 */
export function selectMutationTargets(
  changed: readonly ChangedFile[],
): MutationTargets {
  const files = changed
    .filter((file) => file.kind === "present" && isMutationTarget(file.path))
    .map((file) => file.path);
  const [first, ...rest] = files;
  if (first === undefined) return { kind: "none", changed: changed.length };
  return { kind: "some", files: [first, ...rest] };
}

const SCORE_FLOOR = 80;

function describeMutant(mutant: Mutant): string {
  const replaced =
    mutant.replacement === null ? "" : ` (replaced with ${mutant.replacement})`;
  return mutant.status === "NoCoverage"
    ? `${mutant.mutator} mutant has no covering test${replaced}`
    : `${mutant.mutator} mutant survived${replaced}`;
}

/**
 * Judges a Stryker report against the score floor of 80.
 * Score is (Killed + Timeout) over (Killed + Timeout + Survived + NoCoverage);
 * CompileError, RuntimeError and Ignored mutants are left out. Below the floor
 * every Survived or NoCoverage mutant becomes a violation at its file and line.
 */
export function judgeMutationReport(report: StrykerReport): Outcome {
  const missed = report.mutants.filter(
    (mutant) => mutant.status === "Survived" || mutant.status === "NoCoverage",
  );
  const caught = report.mutants.filter(
    (mutant) => mutant.status === "Killed" || mutant.status === "Timeout",
  ).length;
  const counted = caught + missed.length;
  if (counted === 0) {
    return {
      kind: "clean",
      warnings: ["No mutant was generated, so there is no mutation score"],
    };
  }
  const score = (caught / counted) * 100;
  if (score >= SCORE_FLOOR) {
    return {
      kind: "clean",
      warnings: [
        `Mutation score ${score.toFixed(2)} meets the floor of ${SCORE_FLOOR}`,
      ],
    };
  }
  const [first, ...rest] = missed.map((mutant): Violation => ({
    at: { kind: "line", file: mutant.file, line: mutant.line },
    rule: mutant.status,
    message: describeMutant(mutant),
  }));
  const warnings = [
    `Mutation score ${score.toFixed(2)} is below the floor of ${SCORE_FLOOR}`,
  ];
  if (first === undefined) return { kind: "clean", warnings };
  return { kind: "violations", violations: [first, ...rest], warnings };
}

export const gate: Gate<"mutation-testing"> = {
  id: "mutation-testing",
  title: "Mutation testing",
  requires: [],
  async check(ctx) {
    const targets = selectMutationTargets(await listChangedFiles(ctx));
    if (targets.kind === "none") {
      return {
        kind: "clean",
        warnings: [
          `The Release changes no file the gate mutates (${targets.changed} changed file(s), none a .ts source file)`,
        ],
      };
    }
    return judgeMutationReport(
      await runStryker({ cwd: ctx.cwd, files: targets.files }),
    );
  },
};
