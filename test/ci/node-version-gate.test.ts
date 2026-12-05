// @vitest-environment node
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import { atRepositoryRoot } from "@/test/helpers/repository-root";

const lineOf = (content: string, needle: string) =>
  content.split("\n").findIndex((line) => line.includes(needle)) + 1;

const setupNodeWith = (source: string | { nodeVersion: string } | null) => {
  if (source === null) return "";
  if (typeof source === "string") return `\n        with:\n          node-version-file: ${source}`;
  return `\n        with:\n          node-version: ${source.nodeVersion}`;
};

/** `source` is the `node-version-file` the step reads, a literal `node-version`, or `null` for a step with no `with:`. */
const setupNodeWorkflow = (
  name: string,
  source: string | { nodeVersion: string } | null = ".nvmrc",
) => `name: ${name}
on:
  push:
    branches: [development]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5${setupNodeWith(source)}
      - run: pnpm test
`;

test(
  "passes and exits 0 when .nvmrc, engines.node and every setup-node step name the same version",
  async () => {
    const tree = plantTree({
      ".nvmrc": "26\n",
      "package.json": `${JSON.stringify({ name: "fixture", private: true, engines: { node: "26" } }, null, 2)}\n`,
      ".github/workflows/ci.yml": setupNodeWorkflow("CI"),
      ".github/workflows/sync.yml": setupNodeWorkflow("Sync"),
    });

    const { code, lines } = await runGateCli({ id: "node-version", tree });

    expect({ code, lastLine: lines.at(-1) }).toEqual({
      code: 0,
      lastLine: "Node version gate PASSED",
    });
  },
  60_000,
);

test(
  "passes on the repository's own .nvmrc, engines.node and workflows",
  async () => {
    const { code, lines } = await runGateCli({ id: "node-version", tree: atRepositoryRoot("") });

    expect({
      code,
      lastLine: lines.at(-1),
      annotations: lines.filter((line) => line.startsWith("::error")),
    }).toEqual({
      code: 0,
      lastLine: "Node version gate PASSED",
      annotations: [],
    });
  },
  60_000,
);

test(
  "fails with one annotation at each file and line that names another version than .nvmrc",
  async () => {
    const packageJson = `${JSON.stringify({ name: "fixture", private: true, engines: { node: "24" } }, null, 2)}\n`;
    const driftingWorkflow = setupNodeWorkflow("CI", ".tool-versions");
    const tree = plantTree({
      ".nvmrc": "26\n",
      "package.json": packageJson,
      ".github/workflows/ci.yml": driftingWorkflow,
      ".github/workflows/sync.yml": setupNodeWorkflow("Sync"),
    });

    const { code, lines } = await runGateCli({ id: "node-version", tree });
    const annotations = lines.filter((line) => line.startsWith("::error"));
    const annotationsAt = (file: string, line: number) =>
      annotations.filter((annotation) => annotation.startsWith(`::error file=${file},line=${line},`))
        .length;

    expect({
      failed: code !== 0,
      lastLineFailed: lines.at(-1)?.startsWith("Node version gate FAILED") ?? false,
      atEnginesNode: annotationsAt("package.json", lineOf(packageJson, '"node": "24"')),
      atDriftingStep: annotationsAt(
        ".github/workflows/ci.yml",
        lineOf(driftingWorkflow, "node-version-file:"),
      ),
      atNvmrc: annotations.filter((line) => line.startsWith("::error file=.nvmrc,")).length,
      atAgreeingWorkflow: annotations.filter((line) =>
        line.startsWith("::error file=.github/workflows/sync.yml,"),
      ).length,
      total: annotations.length,
    }).toEqual({
      failed: true,
      lastLineFailed: true,
      atEnginesNode: 1,
      atDriftingStep: 1,
      atNvmrc: 0,
      atAgreeingWorkflow: 0,
      total: 2,
    });
  },
  60_000,
);

test(
  "reports every setup-node step that does not read node-version-file, even one whose literal equals .nvmrc",
  async () => {
    const literalWorkflow = setupNodeWorkflow("CI", { nodeVersion: "26" });
    const bareWorkflow = setupNodeWorkflow("Sync", null);
    const tree = plantTree({
      ".nvmrc": "26\n",
      "package.json": `${JSON.stringify({ name: "fixture", private: true, engines: { node: "26" } }, null, 2)}\n`,
      ".github/workflows/ci.yml": literalWorkflow,
      ".github/workflows/sync.yml": bareWorkflow,
    });

    const { code, lines } = await runGateCli({ id: "node-version", tree });
    const annotations = lines.filter((line) => line.startsWith("::error"));
    const annotationsIn = (file: string) =>
      annotations.filter((annotation) => annotation.startsWith(`::error file=${file},`));
    const annotationsAt = (file: string, line: number) =>
      annotationsIn(file).filter((annotation) =>
        annotation.startsWith(`::error file=${file},line=${line},`),
      ).length;

    expect({
      failed: code !== 0,
      lastLineFailed: lines.at(-1)?.startsWith("Node version gate FAILED") ?? false,
      atLiteralStep: annotationsAt(
        ".github/workflows/ci.yml",
        lineOf(literalWorkflow, "node-version: 26"),
      ),
      inLiteralWorkflow: annotationsIn(".github/workflows/ci.yml").length,
      atBareStep: annotationsAt(
        ".github/workflows/sync.yml",
        lineOf(bareWorkflow, "uses: actions/setup-node"),
      ),
      inBareWorkflow: annotationsIn(".github/workflows/sync.yml").length,
      atNvmrc: annotationsIn(".nvmrc").length,
      atPackageJson: annotationsIn("package.json").length,
    }).toEqual({
      failed: true,
      lastLineFailed: true,
      atLiteralStep: 1,
      inLiteralWorkflow: 1,
      atBareStep: 1,
      inBareWorkflow: 1,
      atNvmrc: 0,
      atPackageJson: 0,
    });
  },
  60_000,
);

test(
  "cannot run, naming the workflow, when a workflow file does not parse as YAML",
  async () => {
    const tree = plantTree({
      ".nvmrc": "26\n",
      "package.json": `${JSON.stringify({ name: "fixture", private: true, engines: { node: "26" } }, null, 2)}\n`,
      ".github/workflows/ci.yml": setupNodeWorkflow("CI"),
      ".github/workflows/broken.yml": "name: Broken\non: [push\njobs:\n  build:\n    runs-on: ubuntu-latest\n",
    });

    const { code, lines } = await runGateCli({ id: "node-version", tree });
    const lastLine = lines.at(-1) ?? "";

    expect({
      failed: code !== 0,
      lastLineCouldNotRun: lastLine.startsWith("Node version gate COULD NOT RUN: "),
      lastLineNamesFile: lastLine.includes(".github/workflows/broken.yml"),
      passedLines: lines.filter((line) => line.startsWith("Node version gate PASSED")).length,
    }).toEqual({
      failed: true,
      lastLineCouldNotRun: true,
      lastLineNamesFile: true,
      passedLines: 0,
    });
  },
  60_000,
);

test(
  "cannot run, naming package.json, when package.json is not valid JSON",
  async () => {
    const tree = plantTree({
      ".nvmrc": "26\n",
      "package.json": '{\n  "name": "fixture",\n  "private": true,\n  "engines": { "node": "26" },\n}\n',
      ".github/workflows/ci.yml": setupNodeWorkflow("CI"),
    });

    const { code, lines } = await runGateCli({ id: "node-version", tree });
    const lastLine = lines.at(-1) ?? "";

    expect({
      exitedAsCannotRun: code !== 0 && code !== 1,
      lastLineCouldNotRun: lastLine.startsWith("Node version gate COULD NOT RUN: "),
      lastLineNamesFile: lastLine.includes("package.json"),
      verdictLines: lines.filter(
        (line) =>
          line.startsWith("Node version gate PASSED") || line.startsWith("Node version gate FAILED"),
      ).length,
    }).toEqual({
      exitedAsCannotRun: true,
      lastLineCouldNotRun: true,
      lastLineNamesFile: true,
      verdictLines: 0,
    });
  },
  60_000,
);
