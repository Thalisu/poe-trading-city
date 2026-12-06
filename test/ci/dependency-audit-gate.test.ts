// @vitest-environment node
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

const vulnerableIniLockfile = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

importers:

  .:
    dependencies:
      ini:
        specifier: 1.3.5
        version: 1.3.5

packages:

  ini@1.3.5:
    resolution: {integrity: sha512-RZY5huIKCMRWDUqZlEi72f/lmXKMvuszcMBduliQ3nnWbx9X/ZBQO7DijMEYS9EhHBb2qacRUMtC7svLwe0lcw==}
    deprecated: Please update to ini >=1.3.6 to avoid a prototype pollution issue

snapshots:

  ini@1.3.5: {}
`;

test("fails with one annotation naming the vulnerable package, its version and the advisory", async () => {
  const tree = plantTree({
    "package.json": `${JSON.stringify(
      {
        name: "fixture",
        version: "1.0.0",
        private: true,
        dependencies: { ini: "1.3.5" },
      },
      null,
      2,
    )}\n`,
    "pnpm-lock.yaml": vulnerableIniLockfile,
  });

  const { lines } = await runGateCli({ id: "dependency-audit", tree });
  const annotations = lines.filter((line) => line.startsWith("::error"));

  expect({
    lastLineFailed:
      lines.at(-1)?.startsWith("Dependency audit gate FAILED") ?? false,
    annotations: annotations.length,
    namingAdvisory: annotations.filter(
      (annotation) =>
        annotation.startsWith(
          "::error file=pnpm-lock.yaml,title=Dependency audit: ",
        ) &&
        annotation.includes("ini@1.3.5") &&
        annotation.includes(
          "https://github.com/advisories/GHSA-qqgx-2p2h-9c37",
        ),
    ).length,
  }).toEqual({
    lastLineFailed: true,
    annotations: 1,
    namingAdvisory: 1,
  });
}, 60_000);
