import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  PUBLIC_ENV_ALLOWLIST,
  type PublicEnvName,
} from "./public-env.allowlist.ts";
import type { Gate, Location, Violation } from "./types.ts";

type Reference = {
  readonly name: PublicEnvName;
  readonly at: Extract<Location, { kind: "line" }>;
};

const SOURCE_PATTERNS = [
  ...["ts", "tsx", "js", "jsx", "mjs", "cjs"].map((ext) => `*.${ext}`),
  ".github/workflows/*.yml",
  ".github/workflows/*.yaml",
  "next.config.*",
];

const REFERENCE = /NEXT_PUBLIC_[A-Z0-9_]+/g;

function isPublicEnvName(value: string): value is PublicEnvName {
  return value.startsWith("NEXT_PUBLIC_");
}

function isEnvFileName(name: string): boolean {
  return name === ".env" || name.startsWith(".env.");
}

/** `.env*` is git-ignored, so `ctx.files` never lists it. */
async function rootEnvFiles(cwd: string): Promise<string[]> {
  const entries = await readdir(cwd, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && isEnvFileName(entry.name))
    .map((entry) => entry.name);
}

function referencesIn(file: string, text: string): Reference[] {
  const references: Reference[] = [];
  text.split("\n").forEach((content, index) => {
    for (const [match] of content.matchAll(REFERENCE)) {
      if (isPublicEnvName(match)) {
        references.push({
          name: match,
          at: { kind: "line", file, line: index + 1 },
        });
      }
    }
  });
  return references;
}

export const gate: Gate<"public-env", "git"> = {
  id: "public-env",
  title: "Public env",
  requires: ["git"],
  async check(ctx) {
    const listed = await ctx.files(SOURCE_PATTERNS);
    const sources = [...new Set([...listed, ...(await rootEnvFiles(ctx.cwd))])];
    const violations: Violation[] = [];
    for (const file of sources) {
      let text: string;
      try {
        text = await readFile(join(ctx.cwd, file), "utf8");
      } catch (error) {
        if (
          error instanceof Error &&
          "code" in error &&
          error.code === "ENOENT"
        ) {
          continue;
        }
        throw error;
      }
      for (const { name, at } of referencesIn(file, text)) {
        if (PUBLIC_ENV_ALLOWLIST.includes(name)) continue;
        violations.push({
          at,
          rule: "not-allowlisted",
          message: `${name} is not on the allowlist in scripts/ci/gates/public-env.allowlist.ts`,
        });
      }
    }
    const [first, ...rest] = violations;
    if (first === undefined) return { kind: "clean", warnings: [] };
    return { kind: "violations", violations: [first, ...rest], warnings: [] };
  },
};
