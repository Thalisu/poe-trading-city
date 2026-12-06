// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

import { atRepositoryRoot as atRoot } from "@/test/helpers/repository-root";

test("declares pnpm as the repository's package manager", () => {
  const manifest: { packageManager?: unknown } = JSON.parse(
    readFileSync(atRoot("package.json"), "utf8"),
  );

  expect(manifest.packageManager).toMatch(/^pnpm@/);
});

test("keeps pnpm-lock.yaml as the only lockfile", () => {
  const lockfiles = [
    "pnpm-lock.yaml",
    "package-lock.json",
    "yarn.lock",
    "npm-shrinkwrap.json",
  ].filter((name) => existsSync(atRoot(name)));

  expect(lockfiles).toEqual(["pnpm-lock.yaml"]);
});
