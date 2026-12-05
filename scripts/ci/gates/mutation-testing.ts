import { listChangedFiles, type ChangedFile } from "../lib/pull-request.ts";
import type { Gate } from "./types.ts";

export type MutationTargets =
  | { readonly kind: "none"; readonly changed: number }
  | { readonly kind: "some"; readonly files: readonly [string, ...string[]] };

const TEST_FILE = /\.(test|spec)\.ts$/;
const CONFIG_FILE = /(^|\/)[^/]*\.config\.ts$/;

function isMutationTarget(path: string): boolean {
  if (!path.endsWith(".ts") || path.endsWith(".d.ts")) return false;
  if (TEST_FILE.test(path) || CONFIG_FILE.test(path)) return false;
  const firstSegment = path.split("/")[0] ?? "";
  if (firstSegment.startsWith(".") || firstSegment === "test" || firstSegment === "e2e") {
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
export function selectMutationTargets(changed: readonly ChangedFile[]): MutationTargets {
  const files = changed
    .filter((file) => file.kind === "present" && isMutationTarget(file.path))
    .map((file) => file.path);
  const [first, ...rest] = files;
  if (first === undefined) return { kind: "none", changed: changed.length };
  return { kind: "some", files: [first, ...rest] };
}

export const gate: Gate<"mutation-testing"> = {
  id: "mutation-testing",
  title: "Mutation testing",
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
    throw new Error("Stryker is not wired yet");
  },
};
