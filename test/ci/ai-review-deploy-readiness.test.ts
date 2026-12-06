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
  { touched: "README.md", content: "fixture, edited\n" },
  {
    touched: "app/page.tsx",
    content: "export default function Page() {\n  return null;\n}\n",
  },
])(
  "pnpm gate ai-review asks the deploy-readiness reviewer for the Supabase migration, Vercel environment variable and repository secret a Release needs, on a diff touching only $touched",
  async ({ touched, content }) => {
    withoutOAuthToken();
    const claude = plantFakeClaude({
      answer: JSON.stringify({
        type: "result",
        is_error: false,
        result: "No findings.",
      }),
    });
    const tree = plantTree({
      "README.md": "fixture\n",
      "app/page.tsx": "export default function Page() {}\n",
    });
    const { base, head } = commitOnTop(tree, { [touched]: content });

    const { code, lines } = await runAiReview({ claude, tree, base, head });

    expect({
      code,
      lastLine: lines.at(-1),
      reviewerPrompts: claude.receivedStdins(),
    }).toEqual({
      code: 0,
      lastLine: "AI review gate PASSED",
      reviewerPrompts: [
        expect.stringMatching(
          /^(?=[\s\S]*supabase migration)(?=[\s\S]*vercel environment variable)(?=[\s\S]*repository secret)/i,
        ),
      ],
    });
  },
  60_000,
);

test("pnpm gate ai-review hands the deploy-readiness reviewer the repository's hosting and setup docs after its prompt and before the diff, on a diff touching only README.md", async () => {
  withoutOAuthToken();
  const hosting = readFileSync(atRepositoryRoot("docs/hosting.md"), "utf8");
  const setup = readFileSync(atRepositoryRoot("SETUP.md"), "utf8");
  const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
  const tree = plantTree({ "README.md": "fixture\n" });
  const diffMarker = "reviewed-readme-change-marker";
  const { base, head } = commitOnTop(tree, {
    "README.md": `${diffMarker}\n`,
  });

  const { code, lines } = await runAiReview({ claude, tree, base, head });

  const [deployReadiness = ""] = claude.receivedStdins();
  const hostingAt = deployReadiness.indexOf(hosting);
  const setupAt = deployReadiness.indexOf(setup, hostingAt + hosting.length);
  expect({
    code,
    lastLine: lines.at(-1),
    deployReadinessAsked: /supabase migration/i.test(deployReadiness),
    hostingHandedOver: hostingAt >= 0,
    promptBeforeHosting:
      hostingAt > 0 && deployReadiness.slice(0, hostingAt).trim() !== "",
    setupAfterHosting: hostingAt >= 0 && setupAt >= 0,
    diffAfterSetup:
      setupAt >= 0 &&
      deployReadiness.indexOf(diffMarker, setupAt + setup.length) >= 0,
  }).toEqual({
    code: 0,
    lastLine: "AI review gate PASSED",
    deployReadinessAsked: true,
    hostingHandedOver: true,
    promptBeforeHosting: true,
    setupAfterHosting: true,
    diffAfterSetup: true,
  });
}, 60_000);
