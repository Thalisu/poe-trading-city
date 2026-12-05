// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));
const atRoot = (name: string) => `${repositoryRoot}${name}`;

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
