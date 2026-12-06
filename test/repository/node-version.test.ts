// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

import { atRepositoryRoot } from "@/test/helpers/repository-root";

const readOptional = (name: string) => {
  const path = atRepositoryRoot(name);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
};

// pnpm-lock.yaml is two YAML documents; the root importer of the last one records the manifest's specifiers.
const rootImporterSpecifier = (lockfile: string, dependency: string) => {
  const documents = lockfile.split(/^---$/m);
  const lastDocument = documents[documents.length - 1];
  const rootImporter = lastDocument
    .split(/^importers:$/m)[1]
    ?.split(/^ {2}\.:$/m)[1]
    ?.split(/^(?! {3}| *$)/m)[0];
  const entry = rootImporter?.match(
    new RegExp(`^ {6}'?${dependency}'?:\\n {8}specifier: (.+)$`, "m"),
  );
  return entry?.[1] ?? null;
};

test("names Node 26 in .nvmrc, engines.node and the @types/node range", () => {
  const manifest: {
    engines?: { node?: unknown };
    devDependencies?: Record<string, string>;
  } = JSON.parse(readFileSync(atRepositoryRoot("package.json"), "utf8"));
  const typesNodeRange = manifest.devDependencies?.["@types/node"];

  expect({
    nvmrc: readOptional(".nvmrc")?.trim() ?? null,
    enginesNode: manifest.engines?.node,
    typesNodeRange,
    lockedTypesNodeSpecifier: rootImporterSpecifier(
      readFileSync(atRepositoryRoot("pnpm-lock.yaml"), "utf8"),
      "@types/node",
    ),
  }).toEqual({
    nvmrc: "26",
    enginesNode: "26",
    typesNodeRange: expect.stringMatching(/^\^26(\.|$)/),
    lockedTypesNodeSpecifier: typesNodeRange,
  });
});
