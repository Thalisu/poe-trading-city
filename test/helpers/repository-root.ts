import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

/** Absolute path of a file at the repository root, for tests that read repository configuration as data. */
export const atRepositoryRoot = (name: string) => `${repositoryRoot}${name}`;

/**
 * Absolute path of the git work tree this checkout belongs to, for tests that run a gate over the repository's own
 * tree. It is the repository root, except inside a Stryker sandbox: Stryker copies the checkout under `.stryker-tmp/`,
 * which is no git repository, instruments the mutated files, reformats `tsconfig.json` and adds its own setup files
 * there, so the sandbox fails the format, duplication and dead-code gates, while the enclosing work tree git resolves
 * still holds the files as written.
 */
export const repositoryWorkTree = (): string =>
  execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: repositoryRoot,
    encoding: "utf8",
  }).trim();

/** The parsed JSON of a file at the repository root, or `null` when the file does not exist. */
export const readJsonAtRoot = (name: string): unknown => {
  const path = atRepositoryRoot(name);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
};
