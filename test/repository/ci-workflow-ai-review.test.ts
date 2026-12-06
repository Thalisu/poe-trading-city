// @vitest-environment node
import { expect, test } from "vitest";

import {
  conditionTerms,
  jobsRunningOnPullRequestInto,
} from "@/test/helpers/workflow-conditions";
import { readWorkflow, type WorkflowStep } from "@/test/helpers/workflows";

test("runs ai-review only on pull requests into development, once every other job of that pull request is green", () => {
  const workflow = readWorkflow("ci.yml");
  const { "ai-review": job, ...otherJobs } = workflow.jobs ?? {};
  const jobsItWaitsFor = jobsRunningOnPullRequestInto(
    { ...workflow, jobs: otherJobs },
    "development",
  ).sort();

  expect({
    condition: conditionTerms(job?.if),
    statusFunctions:
      (job?.if ?? "").match(/\b(always|cancelled|failure|success)\s*\(/g) ?? [],
    needs: [job?.needs ?? []].flat().sort(),
  }).toEqual({
    condition: [
      "github.base_ref=='development'",
      "github.event_name=='pull_request'",
    ],
    statusFunctions: [],
    needs: jobsItWaitsFor,
  });
});

test("reviews each new pull request head again, checking out that head commit with full history and no persisted credentials instead of GitHub's merge ref", () => {
  const workflow = readWorkflow("ci.yml");
  const checkout = (workflow.jobs?.["ai-review"]?.steps ?? []).find((step) =>
    step.uses?.startsWith("actions/checkout@"),
  );

  expect({
    rerunsOnNewHead: (workflow.on?.pull_request?.types ?? []).includes(
      "synchronize",
    ),
    ref: checkout?.with?.ref,
    fetchDepth: checkout?.with?.["fetch-depth"],
    persistCredentials: checkout?.with?.["persist-credentials"],
  }).toEqual({
    rerunsOnNewHead: true,
    ref: "${{ github.event.pull_request.head.sha }}",
    fetchDepth: 0,
    persistCredentials: false,
  });
});

test("hands the Claude OAuth token only to the review step and a GitHub token only to the comment step, which runs only when the review succeeded", () => {
  const workflow = readWorkflow("ci.yml");
  const job = workflow.jobs?.["ai-review"];
  const steps = job?.steps ?? [];
  const isReview = (step: WorkflowStep) =>
    (step.run ?? "").trim() === "pnpm gate ai-review";
  const isComment = (step: WorkflowStep) =>
    (step.run ?? "").trim() === "pnpm gate ai-review-comment";
  const reviewStep = steps.find(isReview);
  const commentStep = steps.find(isComment);
  const places = [
    { at: "workflow env", text: JSON.stringify(workflow.env ?? {}) },
    { at: "job env", text: JSON.stringify(job?.env ?? {}) },
    ...steps.map((step, index) => ({
      at: isReview(step)
        ? "review step"
        : isComment(step)
          ? "comment step"
          : `step ${index}`,
      text: JSON.stringify({ env: step.env, with: step.with, run: step.run }),
    })),
  ];
  const placesMatching = (pattern: RegExp) =>
    places.filter(({ text }) => pattern.test(text)).map(({ at }) => at);

  expect({
    reviewEnv: reviewStep?.env,
    commentEnv: commentStep?.env,
    oauthTokenAt: placesMatching(/\bsecrets\.CLAUDE_CODE_OAUTH_TOKEN\b/),
    githubTokenAt: placesMatching(
      /\bgithub\.token\b|\bsecrets\.GITHUB_TOKEN\b/,
    ),
    commentCondition: conditionTerms(commentStep?.if),
  }).toEqual({
    reviewEnv: {
      CLAUDE_CODE_OAUTH_TOKEN: "${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}",
    },
    commentEnv: { GITHUB_TOKEN: "${{ github.token }}" },
    oauthTokenAt: ["review step"],
    githubTokenAt: ["comment step"],
    commentCondition: ["steps.review.outcome=='success'"],
  });
});
