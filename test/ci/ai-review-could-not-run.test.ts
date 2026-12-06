// @vitest-environment node
import { existsSync } from "node:fs";
import { expect, test } from "vitest";

import {
  plantFakeClaude,
  reviewerResult,
  runReviewOfOneChange,
  withoutOAuthToken,
} from "@/test/helpers/ai-review";

test.each([
  {
    failure: "the claude CLI exits non-zero",
    fake: { answer: "", stderr: "claude: authentication failed", exitCode: 1 },
  },
  {
    failure: "the claude CLI prints stdout that is not JSON",
    fake: { answer: "not json" },
  },
  {
    failure: "the claude CLI reports an error",
    fake: {
      answer: JSON.stringify({
        type: "result",
        is_error: true,
        result: "rate limited",
      }),
    },
  },
  {
    failure: "the answer is neither a finding nor the no-findings answer",
    fake: { answer: reviewerResult("Looks fine to me.") },
  },
  {
    failure: "one finding line carries a severity outside low, medium and high",
    fake: {
      answer: reviewerResult(
        "- **low** `README.md:1`: typo\n- **critical** `app/page.tsx:3`: unknown severity",
      ),
    },
  },
])(
  "pnpm gate ai-review ends on COULD NOT RUN and hands no review to the comment step when $failure",
  async ({ fake }) => {
    withoutOAuthToken();

    const { code, lines, reviewFile } = await runReviewOfOneChange(
      plantFakeClaude(fake),
    );

    expect({
      code,
      lastLine: lines.at(-1),
      reviewHandedOver: existsSync(reviewFile),
    }).toEqual({
      code: 2,
      lastLine: expect.stringMatching(/^AI review gate COULD NOT RUN:/),
      reviewHandedOver: false,
    });
  },
  60_000,
);

test("pnpm gate ai-review ends on COULD NOT RUN carrying the reason and the API status the claude CLI reported on stdout when it exits non-zero with nothing on stderr", async () => {
  withoutOAuthToken();

  const { code, lines, reviewFile } = await runReviewOfOneChange(
    plantFakeClaude({
      answer: JSON.stringify({
        type: "result",
        subtype: "success",
        is_error: true,
        api_error_status: 401,
        result: "Failed to authenticate. API Error: 401 Invalid bearer token",
      }),
      exitCode: 1,
    }),
  );

  expect({
    code,
    lastLine: lines.at(-1),
    reviewHandedOver: existsSync(reviewFile),
  }).toEqual({
    code: 2,
    lastLine: expect.stringMatching(
      /^AI review gate COULD NOT RUN:(?=.*\b401\b.*Failed to authenticate\. API Error: 401 Invalid bearer token|.*Failed to authenticate\. API Error: 401 Invalid bearer token.*\b401\b)/,
    ),
    reviewHandedOver: false,
  });
}, 60_000);

test("pnpm gate ai-review ends on COULD NOT RUN carrying at most the last 500 characters of the claude CLI's stdout when it exits non-zero with stdout that is not JSON and nothing on stderr", async () => {
  withoutOAuthToken();
  const dropped = "^".repeat(600);
  const kept = "the session expired, log in again <end>".padStart(500, "kept ");

  const { code, lines, reviewFile } = await runReviewOfOneChange(
    plantFakeClaude({ answer: `${dropped}${kept}`, exitCode: 1 }),
  );

  expect({
    code,
    lastLine: lines.at(-1),
    reviewHandedOver: existsSync(reviewFile),
  }).toEqual({
    code: 2,
    lastLine: expect.stringMatching(
      new RegExp(`^AI review gate COULD NOT RUN:[^^]*${kept}[^^]*$`),
    ),
    reviewHandedOver: false,
  });
}, 60_000);

test("pnpm gate ai-review ends on COULD NOT RUN saying the claude CLI left no output on stdout or stderr when it exits non-zero having printed nothing on either stream", async () => {
  withoutOAuthToken();

  const { code, lines, reviewFile } = await runReviewOfOneChange(
    plantFakeClaude({ answer: "", stderr: "", exitCode: 1 }),
  );

  expect({
    code,
    lastLine: lines.at(-1),
    reviewHandedOver: existsSync(reviewFile),
  }).toEqual({
    code: 2,
    lastLine: expect.stringMatching(
      /^AI review gate COULD NOT RUN:.*no output on stdout or stderr/,
    ),
    reviewHandedOver: false,
  });
}, 60_000);

test("pnpm gate ai-review ends on COULD NOT RUN carrying the reason the claude CLI reported on stdout, with no API status attached, when it exits non-zero with nothing on stderr and its error result names no API status", async () => {
  withoutOAuthToken();

  const { code, lines, reviewFile } = await runReviewOfOneChange(
    plantFakeClaude({
      answer: JSON.stringify({
        type: "result",
        subtype: "success",
        is_error: true,
        result: "Usage limit reached for this organization, resets at 5pm",
      }),
      exitCode: 1,
    }),
  );

  expect({
    code,
    lastLine: lines.at(-1),
    reviewHandedOver: existsSync(reviewFile),
  }).toEqual({
    code: 2,
    lastLine: expect.stringMatching(
      /^AI review gate COULD NOT RUN:(?![\s\S]*API status)[\s\S]*Usage limit reached for this organization, resets at 5pm/i,
    ),
    reviewHandedOver: false,
  });
}, 60_000);
