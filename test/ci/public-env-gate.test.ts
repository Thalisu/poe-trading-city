// @vitest-environment node
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

// Joined at runtime so this file holds no literal public env name for the gate to flag at the repository root.
const publicEnvName = (suffix: string) => `${"NEXT_"}${"PUBLIC_"}${suffix}`;

test("fails with one annotation at each NEXT_PUBLIC_ reference in source, root .env, workflow and next.config.ts while the allowlist is empty", async () => {
  const tree = plantTree({
    ".gitignore": ".env*\n",
    ".env": `# local overrides\n${publicEnvName("SITE_URL")}=http://localhost:3000\n`,
    "src/site.ts": `export const name = "fixture";\n\nexport const siteUrl = process.env.${publicEnvName("SITE_URL")};\n`,
    ".github/workflows/ci.yml": `name: ci

on:
  pull_request:

jobs:
  build:
    runs-on: ubuntu-24.04
    env:
      ${publicEnvName("THEME")}: dark
    steps:
      - run: echo build
`,
    "next.config.ts": `import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: {
    ${publicEnvName("BUILD_LABEL")}: "fixture",
  },
};

export default nextConfig;
`,
  });

  const { code, lines } = await runGateCli({ id: "public-env", tree });
  const annotations = lines.filter((line) => line.startsWith("::error"));
  const at = (file: string, line: number) =>
    annotations.filter((annotation) =>
      annotation.startsWith(
        `::error file=${file},line=${line},title=Public env: not-allowlisted::`,
      ),
    ).length;

  expect({
    exitCode: code,
    lastLineFailed: lines.at(-1)?.startsWith("Public env gate FAILED") ?? false,
    annotations: annotations.length,
    atSource: at("src/site.ts", 3),
    atEnvFile: at(".env", 2),
    atWorkflow: at(".github/workflows/ci.yml", 10),
    atNextConfig: at("next.config.ts", 5),
  }).toEqual({
    exitCode: 1,
    lastLineFailed: true,
    annotations: 4,
    atSource: 1,
    atEnvFile: 1,
    atWorkflow: 1,
    atNextConfig: 1,
  });
}, 60_000);

test("reports a NEXT_PUBLIC_ name only in the tracked source file, not in a Markdown doc or a git-ignored source file", async () => {
  const tree = plantTree({
    ".gitignore": "src/local.ts\n",
    "src/site.ts": `export const name = "fixture";\n\nexport const siteUrl = process.env.${publicEnvName("SITE_URL")};\n`,
    "docs/setup.md": `# Setup\n\nSet \`${publicEnvName("SITE_URL")}\` to the public origin.\n`,
    "src/local.ts": `export const localUrl = process.env.${publicEnvName("SITE_URL")};\n`,
  });

  const { code, lines } = await runGateCli({ id: "public-env", tree });
  const annotations = lines.filter((line) => line.startsWith("::error"));

  expect({ exitCode: code, annotations }).toEqual({
    exitCode: 1,
    annotations: [
      expect.stringMatching(
        /^::error file=src\/site\.ts,line=3,title=Public env: not-allowlisted::/,
      ),
    ],
  });
}, 60_000);
