// @vitest-environment node
import { expect, test } from "vitest";

import {
  listWorkflowFiles,
  readLocalAction,
  readWorkflow,
  type Workflow,
  type WorkflowStep,
} from "@/test/helpers/workflows";

const conditionTerms = (condition: unknown) =>
  typeof condition === "string"
    ? condition
        .replace(/^\s*\$\{\{|\}\}\s*$/g, "")
        .split("&&")
        .map((term) => term.replace(/\s+/g, "").replace(/"/g, "'"))
        .sort()
    : null;

const jobsRunningOnPullRequestInto = (workflow: Workflow, branch: string) => {
  if (!(workflow.on?.pull_request?.branches ?? []).includes(branch)) return [];
  const context: Record<string, string> = {
    "github.event_name": "pull_request",
    "github.base_ref": branch,
  };
  const admits = (term: string) => {
    const match = /^([\w.]+)==('[^']*')$/.exec(term);
    if (!match || !(match[1] in context))
      throw new Error(`unrecognised job condition term: ${term}`);
    return `'${context[match[1]]}'` === match[2];
  };
  return Object.entries(workflow.jobs ?? {})
    .filter(([, job]) => (conditionTerms(job.if) ?? []).every(admits))
    .map(([id]) => id);
};

test("runs unit tests on ubuntu-latest with pnpm and the .nvmrc Node for pull requests into development and production and pushes to development", () => {
  const workflow = readWorkflow("ci.yml");
  const job = workflow.jobs?.["unit-tests"];
  const steps = job?.steps ?? [];
  const setupNode = steps.find((step) =>
    step.uses?.startsWith("actions/setup-node@"),
  );

  expect({
    pullRequestBranches: [
      ...(workflow.on?.pull_request?.branches ?? []),
    ].sort(),
    pushBranches: workflow.on?.push?.branches,
    runsOn: job?.["runs-on"],
    nodeVersionFile: setupNode?.with?.["node-version-file"],
    pinsLiteralNodeVersion: setupNode?.with
      ? "node-version" in setupNode.with
      : null,
    setsUpPnpm: steps.some((step) =>
      step.uses?.startsWith("pnpm/action-setup@"),
    ),
    installsWithPnpm: steps.some((step) =>
      /\bpnpm install\b/.test(step.run ?? ""),
    ),
    runsPnpmTest: steps.some((step) => /\bpnpm test\b/.test(step.run ?? "")),
  }).toEqual({
    pullRequestBranches: ["development", "production"],
    pushBranches: ["development"],
    runsOn: "ubuntu-latest",
    nodeVersionFile: ".nvmrc",
    pinsLiteralNodeVersion: false,
    setsUpPnpm: true,
    installsWithPnpm: true,
    runsPnpmTest: true,
  });
});

test("cancels the run still going on the old head when a new push lands on the same pull request or branch", () => {
  const { concurrency } = readWorkflow("ci.yml");
  const group =
    typeof concurrency === "string" ? concurrency : (concurrency?.group ?? "");

  expect({
    cancelsInProgress:
      typeof concurrency === "object" && concurrency["cancel-in-progress"],
    keyedOnWorkflow: /\bgithub\.workflow\b/.test(group),
    keyedOnPullRequestOrRef:
      /\bgithub\.(ref|head_ref|event\.pull_request\.number)\b/.test(group),
  }).toEqual({
    cancelsInProgress: true,
    keyedOnWorkflow: true,
    keyedOnPullRequestOrRef: true,
  });
});

test("gives every pull request a Node version verdict from its own static-gates step, run as pnpm gate node-version after a frozen-lockfile install on the .nvmrc Node", () => {
  const job = readWorkflow("ci.yml").jobs?.["static-gates"];
  const steps = job?.steps ?? [];
  const run = (index: number) => (steps[index]?.run ?? "").trim();
  const setupNode = steps.find((step) =>
    step.uses?.startsWith("actions/setup-node@"),
  );
  const installIndex = steps.findIndex(
    (_, index) => run(index) === "pnpm install --frozen-lockfile",
  );
  const gateIndexes = steps.flatMap((_, index) =>
    /\bpnpm gate\b/.test(run(index)) ? [index] : [],
  );

  expect({
    exists: job !== undefined,
    runsOn: job?.["runs-on"],
    checksOut: steps.some((step) => step.uses?.startsWith("actions/checkout@")),
    setsUpPnpm: steps.some((step) =>
      step.uses?.startsWith("pnpm/action-setup@"),
    ),
    nodeVersionFile: setupNode?.with?.["node-version-file"],
    pinsLiteralNodeVersion: setupNode?.with
      ? "node-version" in setupNode.with
      : null,
    installsWithFrozenLockfile: installIndex !== -1,
    gateStepsRunOneGateEach: gateIndexes.every((index) =>
      /^pnpm gate [\w-]+$/.test(run(index)),
    ),
    gateStepsFollowInstall:
      installIndex !== -1 && gateIndexes.every((index) => index > installIndex),
    firstGate: gateIndexes.length > 0 ? run(gateIndexes[0]) : null,
  }).toEqual({
    exists: true,
    runsOn: "ubuntu-latest",
    checksOut: true,
    setsUpPnpm: true,
    nodeVersionFile: ".nvmrc",
    pinsLiteralNodeVersion: false,
    installsWithFrozenLockfile: true,
    gateStepsRunOneGateEach: true,
    gateStepsFollowInstall: true,
    firstGate: "pnpm gate node-version",
  });
});

test("re-runs the pr-title gate when a pull request is opened, edited, pushed to or reopened, on the .nvmrc Node, with no title expression in any run line", () => {
  const workflow = readWorkflow("ci.yml");
  const pullRequest = workflow.on?.pull_request;
  const job = workflow.jobs?.["pr-title"];
  const steps = job?.steps ?? [];
  const setupNode = steps.find((step) =>
    step.uses?.startsWith("actions/setup-node@"),
  );
  const runLines = Object.values(workflow.jobs ?? {}).flatMap((anyJob) =>
    (anyJob.steps ?? []).flatMap((step) =>
      step.run === undefined ? [] : [step.run],
    ),
  );

  expect({
    activityTypes: [...(pullRequest?.types ?? [])].sort(),
    pullRequestBranches: [...(pullRequest?.branches ?? [])].sort(),
    exists: job !== undefined,
    runsOn: job?.["runs-on"],
    nodeVersionFile: setupNode?.with?.["node-version-file"],
    pinsLiteralNodeVersion: setupNode?.with
      ? "node-version" in setupNode.with
      : null,
    installsWithFrozenLockfile: steps.some(
      (step) => step.run?.trim() === "pnpm install --frozen-lockfile",
    ),
    runsPrTitleGate: steps.some(
      (step) => step.run?.trim() === "pnpm gate pr-title",
    ),
    runLinesWithExpressions: runLines.filter((line) => line.includes("${{")),
  }).toEqual({
    activityTypes: ["edited", "opened", "reopened", "synchronize"],
    pullRequestBranches: ["development", "production"],
    exists: true,
    runsOn: "ubuntu-latest",
    nodeVersionFile: ".nvmrc",
    pinsLiteralNodeVersion: false,
    installsWithFrozenLockfile: true,
    runsPrTitleGate: true,
    runLinesWithExpressions: [],
  });
});

test("runs the pr-title gate only on pull requests into development, so a Release pull request into production and a push to development are not judged by their title", () => {
  const job = readWorkflow("ci.yml").jobs?.["pr-title"];

  expect(job?.if).toBe(
    "github.event_name == 'pull_request' && github.base_ref == 'development'",
  );
});

test("never skips a job on a title edit, so a newer run cancelling the old one cannot show a red required check as skipped", () => {
  const jobs = readWorkflow("ci.yml").jobs ?? {};
  const readsActivityType = (condition: string) =>
    /\bgithub\.event\.action\b|\bedited\b/.test(condition);

  expect(
    Object.entries(jobs).flatMap(([id, job]) =>
      job.if !== undefined && readsActivityType(job.if) ? [id] : [],
    ),
  ).toEqual([]);
});

test("gives every pull request a verdict per static gate from its own static-gates step, running format, lint, typecheck, dead-code, duplication, sast, dependency-audit, secret-scan, workflow-lint, public-env and ruleset-drift after node-version", () => {
  const steps = readWorkflow("ci.yml").jobs?.["static-gates"]?.steps ?? [];
  const gateRuns = steps
    .map((step) => (step.run ?? "").trim())
    .filter((run) => /\bpnpm gate\b/.test(run));

  expect(gateRuns).toEqual([
    "pnpm gate node-version",
    "pnpm gate format",
    "pnpm gate lint",
    "pnpm gate typecheck",
    "pnpm gate dead-code",
    "pnpm gate duplication",
    "pnpm gate sast",
    "pnpm gate dependency-audit",
    "pnpm gate secret-scan",
    "pnpm gate workflow-lint",
    "pnpm gate public-env",
    "pnpm gate ruleset-drift",
  ]);
});

test("runs every static gate even after an earlier gate went red, skipping the gates only when the run was cancelled or the install failed", () => {
  const steps = readWorkflow("ci.yml").jobs?.["static-gates"]?.steps ?? [];
  const installId = steps.find(
    (step) => (step.run ?? "").trim() === "pnpm install --frozen-lockfile",
  )?.id;
  const runsAfterRedGate = `\${{ !cancelled() && steps.${installId}.outcome == 'success' }}`;
  const gates = steps.filter((step) => /\bpnpm gate\b/.test(step.run ?? ""));

  expect({
    installHasId: typeof installId === "string" && installId.length > 0,
    gateConditions: gates.map((step) => ({
      gate: (step.run ?? "").trim(),
      if: step.if?.trim(),
    })),
  }).toEqual({
    installHasId: true,
    gateConditions: [
      "node-version",
      "format",
      "lint",
      "typecheck",
      "dead-code",
      "duplication",
      "sast",
      "dependency-audit",
      "secret-scan",
      "workflow-lint",
      "public-env",
      "ruleset-drift",
    ].map((id) => ({ gate: `pnpm gate ${id}`, if: runsAfterRedGate })),
  });
});

test("hands the CI token, with read access to contents, only to the ruleset-drift step of static-gates", () => {
  const job = readWorkflow("ci.yml").jobs?.["static-gates"];
  const steps = job?.steps ?? [];
  const isRulesetDrift = (step: WorkflowStep) =>
    (step.run ?? "").trim() === "pnpm gate ruleset-drift";

  expect({
    rulesetDriftEnv: steps.find(isRulesetDrift)?.env,
    contentsPermission: job?.permissions?.contents,
    otherStepsWithToken: steps
      .filter((step) => !isRulesetDrift(step))
      .filter((step) =>
        /\bgithub\.token\b|\bsecrets\.GITHUB_TOKEN\b/.test(
          JSON.stringify({ env: step.env, with: step.with, run: step.run }),
        ),
      )
      .map((step) => step.name ?? step.uses ?? (step.run ?? "").trim()),
  }).toEqual({
    rulesetDriftEnv: { GITHUB_TOKEN: "${{ github.token }}" },
    contentsPermission: "read",
    otherStepsWithToken: [],
  });
});

test("runs mutation-testing only on pull requests into production, as its own job running its gate", () => {
  const job = readWorkflow("ci.yml").jobs?.["mutation-testing"];

  expect({
    exists: job !== undefined,
    condition: conditionTerms(job?.if),
    runsGate: (job?.steps ?? []).some(
      (step) => (step.run ?? "").trim() === "pnpm gate mutation-testing",
    ),
  }).toEqual({
    exists: true,
    condition: [
      "github.base_ref=='production'",
      "github.event_name=='pull_request'",
    ],
    runsGate: true,
  });
});

test("judges the source of every pull request into production on pull_request_target and reports the verdict as the production-source-guard commit status on its head commit, a name no job reports, so a fork's own workflow cannot satisfy that required check", () => {
  const workflowFiles = listWorkflowFiles();
  const workflows = workflowFiles.map((fileName) => readWorkflow(fileName));
  const guardWorkflows = workflows.filter((workflow) =>
    Object.values(workflow.jobs ?? {}).some((job) =>
      (job.steps ?? []).some(
        (step) =>
          (step.run ?? "").trim() === "pnpm gate production-source-guard",
      ),
    ),
  );
  const [guard] = guardWorkflows;
  const jobs = Object.entries(guard?.jobs ?? {});
  const judge = jobs.find(([, job]) =>
    (job.steps ?? []).some(
      (step) => (step.run ?? "").trim() === "pnpm gate production-source-guard",
    ),
  );
  const reporters = jobs.flatMap(([, job]) =>
    (job.steps ?? [])
      .filter((step) =>
        /\bgh api\b[\s\S]*\/statuses\/\$HEAD_SHA\b/.test(step.run ?? ""),
      )
      .map((step) => ({ job, step })),
  );
  const [reporter] = reporters;
  const needs = reporter?.job.needs;

  expect({
    guardWorkflows: guardWorkflows.length,
    trigger: guard?.on?.pull_request_target,
    otherTriggers: Object.keys(guard?.on ?? {}).filter(
      (event) => event !== "pull_request_target",
    ),
    reporters: reporters.length,
    reporterWaitsOnJudge: [needs ?? []].flat().includes(judge?.[0] ?? ""),
    reporterRunsUnlessCancelled: conditionTerms(reporter?.job.if),
    reportedCommit: reporter?.step.env?.HEAD_SHA,
    reportedContext: /\bcontext=production-source-guard\b/.test(
      reporter?.step.run ?? "",
    ),
    reportedState: reporter?.step.env?.VERDICT,
    jobsNamedLikeTheCheck: workflowFiles.flatMap((fileName, index) =>
      Object.entries(workflows[index].jobs ?? {})
        .filter(
          ([id, job]) =>
            id === "production-source-guard" ||
            (job as { name?: string }).name === "production-source-guard",
        )
        .map(([id]) => `${fileName} > ${id}`),
    ),
  }).toEqual({
    guardWorkflows: 1,
    trigger: {
      branches: ["production"],
      types: ["opened", "edited", "synchronize", "reopened"],
    },
    otherTriggers: [],
    reporters: 1,
    reporterWaitsOnJudge: true,
    reporterRunsUnlessCancelled: ["!cancelled()"],
    reportedCommit: "${{ github.event.pull_request.head.sha }}",
    reportedContext: true,
    reportedState: `\${{ needs.${judge?.[0]}.result == 'success' && 'success' || 'failure' }}`,
    jobsNamedLikeTheCheck: [],
  });
});

test("runs every job of a pull request into development on a pull request into production too, other than ai-review and pr-title", () => {
  const workflow = readWorkflow("ci.yml");
  const scopedToDevelopment = ["ai-review", "pr-title"];
  const developmentJobs = jobsRunningOnPullRequestInto(
    workflow,
    "development",
  ).filter((id) => !scopedToDevelopment.includes(id));
  const productionJobs = jobsRunningOnPullRequestInto(workflow, "production");

  expect({
    developmentRunsJobs: developmentJobs.length > 0,
    missingOnProduction: developmentJobs.filter(
      (id) => !productionJobs.includes(id),
    ),
  }).toEqual({
    developmentRunsJobs: true,
    missingOnProduction: [],
  });
});

test("runs coverage and e2e as checks of their own, keyed coverage and e2e, through pnpm gate on every pull request into development and production, with coverage not waiting on unit-tests", () => {
  const workflow = readWorkflow("ci.yml");
  const describeGateJob = (key: string) => {
    const job = workflow.jobs?.[key];
    return {
      exists: job !== undefined,
      runsGate: (job?.steps ?? []).some(
        (step) => (step.run ?? "").trim() === `pnpm gate ${key}`,
      ),
      restrictedByIf: job !== undefined && "if" in job,
    };
  };
  const coverageNeeds = workflow.jobs?.coverage?.needs ?? [];

  expect({
    pullRequestBranches: [
      ...(workflow.on?.pull_request?.branches ?? []),
    ].sort(),
    coverage: {
      ...describeGateJob("coverage"),
      waitsOnUnitTests: [coverageNeeds].flat().includes("unit-tests"),
    },
    e2e: describeGateJob("e2e"),
  }).toEqual({
    pullRequestBranches: ["development", "production"],
    coverage: {
      exists: true,
      runsGate: true,
      restrictedByIf: false,
      waitsOnUnitTests: false,
    },
    e2e: {
      exists: true,
      runsGate: true,
      restrictedByIf: false,
    },
  });
});

test("keeps the coverage summary of a push run as the coverage-summary artifact the next pull request reads its floor from, and keeps none from a pull request run", () => {
  const steps = readWorkflow("ci.yml").jobs?.coverage?.steps ?? [];
  const coverageRunIndex = steps.findIndex(
    (step) => (step.run ?? "").trim() === "pnpm test:coverage",
  );
  const uploadIndex = steps.findIndex(
    (step) =>
      step.uses?.startsWith("actions/upload-artifact@") &&
      step.with?.name === "coverage-summary",
  );
  const upload = steps[uploadIndex];

  expect({
    uploadsCoverageSummary: uploadIndex !== -1,
    path: upload?.with?.path,
    onlyOnPush: /\bgithub\.event_name\s*==\s*'push'/.test(upload?.if ?? ""),
    afterCoverageRun: coverageRunIndex !== -1 && uploadIndex > coverageRunIndex,
  }).toEqual({
    uploadsCoverageSummary: true,
    path: "coverage/coverage-summary.json",
    onlyOnPush: true,
    afterCoverageRun: true,
  });
});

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

test("checks out the whole history and puts semgrep, zizmor and gitleaks on PATH before the first security gate of static-gates and before the unit tests", () => {
  const securityGates = new Set([
    "pnpm gate sast",
    "pnpm gate dependency-audit",
    "pnpm gate secret-scan",
    "pnpm gate workflow-lint",
    "pnpm gate public-env",
  ]);
  const jobs = readWorkflow("ci.yml").jobs ?? {};
  const staticSteps = jobs["static-gates"]?.steps ?? [];
  const unitSteps = jobs["unit-tests"]?.steps ?? [];
  const run = (step: { run?: string }) => (step.run ?? "").trim();
  const usesSecurityTools = (step: { uses?: string }) =>
    step.uses === "$/.github/actions/security-tools";
  const toolsIndex = staticSteps.findIndex(usesSecurityTools);
  const installIndex = staticSteps.findIndex(
    (step) => run(step) === "pnpm install --frozen-lockfile",
  );
  const firstSecurityGateIndex = staticSteps.findIndex((step) =>
    securityGates.has(run(step)),
  );
  const unitToolsIndex = unitSteps.findIndex(usesSecurityTools);
  const unitTestIndex = unitSteps.findIndex(
    (step) => run(step) === "pnpm test",
  );
  const action = readLocalAction("security-tools");
  const actionRuns = (action?.runs?.steps ?? []).map(run);

  expect({
    checkoutFetchDepth: staticSteps.find((step) =>
      step.uses?.startsWith("actions/checkout@"),
    )?.with?.["fetch-depth"],
    toolsAfterInstall: toolsIndex !== -1 && toolsIndex > installIndex,
    toolsBeforeFirstSecurityGate:
      toolsIndex !== -1 &&
      firstSecurityGateIndex !== -1 &&
      toolsIndex < firstSecurityGateIndex,
    unitTestsGetToolsBeforePnpmTest:
      unitToolsIndex !== -1 &&
      unitTestIndex !== -1 &&
      unitToolsIndex < unitTestIndex,
    actionExists: action !== undefined,
    actionUsing: action?.runs?.using,
    installedTools: ["semgrep", "zizmor", "gitleaks"].filter((tool) =>
      actionRuns.some((line) => new RegExp(`\\b${tool}\\b`).test(line)),
    ),
    addsToGithubPath: actionRuns.some((line) => line.includes("GITHUB_PATH")),
  }).toEqual({
    checkoutFetchDepth: 0,
    toolsAfterInstall: true,
    toolsBeforeFirstSecurityGate: true,
    unitTestsGetToolsBeforePnpmTest: true,
    actionExists: true,
    actionUsing: "composite",
    installedTools: ["semgrep", "zizmor", "gitleaks"],
    addsToGithubPath: true,
  });
});
