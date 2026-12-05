import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

/** Absolute path of a file at the repository root, for tests that read repository configuration as data. */
export const atRepositoryRoot = (name: string) => `${repositoryRoot}${name}`;
