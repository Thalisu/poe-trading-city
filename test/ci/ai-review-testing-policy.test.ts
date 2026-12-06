// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

import {
  commitOnTop,
  plantFakeClaude,
  reviewerResult,
  runAiReview,
  withoutOAuthToken,
} from "@/test/helpers/ai-review";
import { plantTree } from "@/test/helpers/gate-cli";
import { atRepositoryRoot } from "@/test/helpers/repository-root";

test.each([
  { kind: "a unit test file", touched: "lib/foo.test.ts" },
  { kind: "a unit test file", touched: "lib/foo.test.tsx" },
  { kind: "a shared test asset", touched: "test/helpers/clock.ts" },
  { kind: "a shared test asset", touched: "test/mocks/stripe.ts" },
  { kind: "a shared test asset", touched: "test/factories/invoice.ts" },
  { kind: "a shared test asset", touched: "test/fixtures/order.json" },
  { kind: "a shared test asset", touched: "e2e/pages/login.ts" },
  { kind: "a shared test asset", touched: "e2e/data/users.ts" },
  { kind: "a shared test asset", touched: "e2e/backend/seed.ts" },
  { kind: "a shared test asset", touched: "e2e/fixtures/auth.ts" },
  { kind: "an E2E flow", touched: "e2e/checkout.spec.ts" },
])(
  "pnpm gate ai-review asks the testing-policy reviewer, handing it the project's Testing Policy after its prompt and before the diff, on a diff touching only $kind ($touched)",
  async ({ touched }) => {
    withoutOAuthToken();
    const policy = readFileSync(
      atRepositoryRoot(".claude/testing-policy/policy.md"),
      "utf8",
    );
    const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
    const tree = plantTree({ "README.md": "fixture\n" });
    const diffMarker = "reviewed-test-change-marker";
    const { base, head } = commitOnTop(tree, {
      [touched]: `${diffMarker}\n`,
    });

    const { code, lines } = await runAiReview({ claude, tree, base, head });

    const [deployReadiness = "", testingPolicy = ""] = claude.receivedStdins();
    const policyAt = testingPolicy.indexOf(policy);
    const leadingText = testingPolicy.slice(0, Math.max(policyAt, 0));
    expect({
      code,
      lastLine: lines.at(-1),
      reviewersAsked: claude.receivedStdins().length,
      deployReadinessFirst: /supabase migration/i.test(deployReadiness),
      policyHandedOver: policyAt >= 0,
      promptBeforePolicy:
        leadingText.trim() !== "" && !deployReadiness.startsWith(leadingText),
      diffAfterPolicy:
        testingPolicy.indexOf(diffMarker, policyAt + policy.length) >= 0,
    }).toEqual({
      code: 0,
      lastLine: "AI review gate PASSED",
      reviewersAsked: 2,
      deployReadinessFirst: true,
      policyHandedOver: true,
      promptBeforePolicy: true,
      diffAfterPolicy: true,
    });
  },
  60_000,
);
