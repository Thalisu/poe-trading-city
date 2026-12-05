// @vitest-environment node
import { expect, test } from "vitest";

import type { ChangedFile } from "@/scripts/ci/lib/pull-request";
import { startFakeGitHub } from "@/test/helpers/fake-github";
import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import { plantEventPayload } from "@/test/helpers/github-event";

test("targets every present .ts source file a Release changes, gate code included, and leaves out tests, .d.ts, .tsx, configuration and removed files", async () => {
  // Imported per test so later subprocess cases in this file still run while the module cannot load.
  const { selectMutationTargets } = await import("@/scripts/ci/gates/mutation-testing");
  const changed: ChangedFile[] = [
    { kind: "present", path: "worker/sync.ts" },
    { kind: "present", path: "lib/domain/pricing.test.ts" },
    { kind: "present", path: "scripts/ci/gates/node-version.ts" },
    { kind: "present", path: "e2e/login.spec.ts" },
    { kind: "present", path: "lib/domain/orders.spec.ts" },
    { kind: "present", path: "test/helpers/gate-cli.ts" },
    { kind: "present", path: "types/env.d.ts" },
    { kind: "present", path: "next.config.ts" },
    { kind: "present", path: "playwright.config.ts" },
    { kind: "present", path: ".github/scripts/label.ts" },
    { kind: "present", path: ".claude/hooks/guard.ts" },
    { kind: "present", path: ".agents/tools/scan.ts" },
    { kind: "present", path: "app/page.tsx" },
    { kind: "present", path: "README.md" },
    { kind: "removed", path: "lib/domain/legacy.ts" },
    { kind: "present", path: "lib/domain/pricing.ts" },
  ];

  expect(selectMutationTargets(changed)).toEqual({
    kind: "some",
    files: ["worker/sync.ts", "scripts/ci/gates/node-version.ts", "lib/domain/pricing.ts"],
  });
});

test(
  "pnpm gate mutation-testing passes a Release that changes no file the gate mutates, saying so above the verdict",
  async () => {
    const github = await startFakeGitHub({
      "GET /repos/o/trading-city/pulls/7": { changed_files: 4 },
      "GET /repos/o/trading-city/pulls/7/files": [
        { filename: "README.md", status: "modified" },
        { filename: ".github/workflows/ci.yml", status: "modified" },
        { filename: "next.config.ts", status: "modified" },
        { filename: "test/ci/x.test.ts", status: "added" },
      ],
    });
    const eventPath = plantEventPayload({
      repository: { full_name: "o/trading-city" },
      pull_request: { number: 7 },
    });
    // No Stryker toolchain in the tree: a gate that tried to start Stryker would end on COULD NOT RUN.
    const tree = plantTree({ "README.md": "fixture\n" });

    const { code, lines } = await runGateCli({
      id: "mutation-testing",
      tree,
      env: { ...github.env, GITHUB_EVENT_PATH: eventPath },
    });

    expect({ code, lastTwoLines: lines.slice(-2) }).toEqual({
      code: 0,
      lastTwoLines: [
        expect.stringMatching(/^The Release changes no file the gate mutates/),
        "Mutation testing gate PASSED",
      ],
    });
  },
  60_000,
);
