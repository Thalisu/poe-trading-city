import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

/** Absolute path of a file at the repository root, for tests that read repository configuration as data. */
export const atRepositoryRoot = (name: string) => `${repositoryRoot}${name}`;

/** The parsed JSON of a file at the repository root, or `null` when the file does not exist. */
export const readJsonAtRoot = (name: string): unknown => {
  const path = atRepositoryRoot(name);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
};
