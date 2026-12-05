// @vitest-environment node
import { expect, test } from "vitest";

import type { ChangedFile } from "@/scripts/ci/lib/pull-request";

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
