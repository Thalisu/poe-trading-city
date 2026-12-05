// @vitest-environment node
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

const setupNodeWorkflow = (name: string) => `name: ${name}
on:
  push:
    branches: [development]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version-file: .nvmrc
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
