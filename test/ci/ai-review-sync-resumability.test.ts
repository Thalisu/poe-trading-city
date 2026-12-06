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

test.each([
  { kind: "the sync worker's source", touched: "src/sync/worker.ts" },
  {
    kind: "the sync worker's scheduled workflow",
    touched: ".github/workflows/sync.yml",
  },
])(
  "pnpm gate ai-review asks the sync-resumability reviewer what happens when a run dies halfway and when a scheduled run overlaps the previous one, on a diff touching only $kind ($touched)",
  async ({ touched }) => {
    withoutOAuthToken();
    const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
    const tree = plantTree({ "README.md": "fixture\n" });
    const diffMarker = "reviewed-sync-change-marker";
    const { base, head } = commitOnTop(tree, {
      [touched]: `${diffMarker}\n`,
    });

    const { code, lines } = await runAiReview({ claude, tree, base, head });

    const [deployReadiness = "", syncResumability = ""] =
      claude.receivedStdins();
    const diffAt = syncResumability.indexOf("diff --git");
    const prompt = syncResumability.slice(0, Math.max(diffAt, 0));
    expect({
      code,
      lastLine: lines.at(-1),
      reviewersAsked: claude.receivedStdins().length,
      deployReadinessFirst: /supabase migration/i.test(deployReadiness),
      diffHandedOver: diffAt >= 0 && syncResumability.includes(diffMarker),
      asksAboutRunDyingHalfway: /halfway/i.test(prompt),
      asksAboutOverlappingScheduledRun:
        /overlap|still running|still going/i.test(prompt),
    }).toEqual({
      code: 0,
      lastLine: "AI review gate PASSED",
      reviewersAsked: 2,
      deployReadinessFirst: true,
      diffHandedOver: true,
      asksAboutRunDyingHalfway: true,
      asksAboutOverlappingScheduledRun: true,
    });
  },
  60_000,
);
