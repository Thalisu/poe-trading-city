// @vitest-environment node
import { expect, test } from "vitest";

import {
  commitOnTop,
  plantFakeClaude,
  reviewerResult,
  runAiReview,
  withoutOAuthToken,
} from "@/test/helpers/ai-review";
import { plantTree } from "@/test/helpers/gate-cli";

test("pnpm gate ai-review passes and prints, above its verdict, one warning naming the reviewer and the path for each mandatory path that matches no tracked file", async () => {
  withoutOAuthToken();
  const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
  const tree = plantTree({
    "README.md": "fixture\n",
    "lib/a.test.ts": "fixture\n",
    "test/helpers/h.ts": "fixture\n",
    "src/sync/worker.ts": "fixture\n",
  });
  const { base, head } = commitOnTop(tree, {
    "README.md": "fixture, edited\n",
  });

  const { code, lines } = await runAiReview({ claude, tree, base, head });

  const unmatched = [
    ["testing-policy", "**/*.test.tsx"],
    ["testing-policy", "test/mocks/**"],
    ["testing-policy", "test/factories/**"],
    ["testing-policy", "test/fixtures/**"],
    ["testing-policy", "e2e/*.spec.ts"],
    ["testing-policy", "e2e/pages/**"],
    ["testing-policy", "e2e/data/**"],
    ["testing-policy", "e2e/backend/**"],
    ["testing-policy", "e2e/fixtures/**"],
    ["sync-resumability", ".github/workflows/sync.yml"],
  ];
  expect({
    code,
    lastLine: lines.at(-1),
    warnings: lines
      .slice(0, -1)
      .filter((line) => line.includes("matches no tracked file"))
      .toSorted(),
  }).toEqual({
    code: 0,
    lastLine: "AI review gate PASSED",
    warnings: unmatched
      .map(
        ([reviewer, pattern]) =>
          `${reviewer}: mandatory path ${pattern} matches no tracked file`,
      )
      .toSorted(),
  });
}, 60_000);
