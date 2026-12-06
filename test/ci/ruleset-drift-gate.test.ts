// @vitest-environment node
import { expect, test } from "vitest";

import { asGitHubAnswers } from "@/test/factories/github-ruleset";
import { startFakeGitHub } from "@/test/helpers/fake-github";
import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import { readJsonAtRoot } from "@/test/helpers/repository-root";

const settings = {
  squash_merge_commit_title: "PR_TITLE",
  squash_merge_commit_message: "PR_BODY",
  delete_branch_on_merge: true,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const rulesOf = (ruleset: unknown): Record<string, unknown>[] => {
  if (!isRecord(ruleset) || !Array.isArray(ruleset.rules)) {
    throw new Error("the versioned ruleset has no rules array");
  }
  return ruleset.rules.filter(isRecord);
};

const withRuleParameters = (
  ruleset: unknown,
  type: string,
  parameters: Record<string, unknown>,
): unknown =>
  Object.assign({}, ruleset, {
    rules: rulesOf(ruleset).map((rule) =>
      rule.type === type
        ? Object.assign({}, rule, {
            parameters: Object.assign({}, rule.parameters, parameters),
          })
        : rule,
    ),
  });

type GitHubRulesetSummary = { id: number; name: string; enforcement: string };

const asFileText = (json: unknown): string =>
  `${JSON.stringify(json, null, 2)}\n`;

const gitDataRoutesForBase = (development: unknown) => ({
  "GET /repos/acme/trading-exile/git/trees/development": {
    json: {
      sha: "base-tree-sha",
      truncated: false,
      tree: [
        { path: ".github", type: "tree", sha: "github-dir-sha" },
        {
          path: ".github/rulesets/development.json",
          type: "blob",
          sha: "base-development-sha",
        },
        {
          path: ".github/repository-settings.json",
          type: "blob",
          sha: "base-settings-sha",
        },
        { path: "package.json", type: "blob", sha: "base-package-sha" },
      ],
    },
  },
  "GET /repos/acme/trading-exile/git/blobs/base-development-sha": {
    json: {
      encoding: "base64",
      content: Buffer.from(asFileText(development)).toString("base64"),
    },
  },
  "GET /repos/acme/trading-exile/git/blobs/base-settings-sha": {
    json: {
      encoding: "base64",
      content: Buffer.from(asFileText(settings)).toString("base64"),
    },
  },
});

/** Without `baseDevelopment` the gate runs on a push; with it, on a pull request into `development`, whose files GitHub's Git Data API answers. */
const runDriftGate = async ({
  development,
  githubDevelopment,
  unversionedGitHubRulesets = [],
  githubSettings = settings,
  baseDevelopment,
}: {
  development: unknown;
  githubDevelopment: unknown;
  unversionedGitHubRulesets?: GitHubRulesetSummary[];
  githubSettings?: Record<string, unknown>;
  baseDevelopment?: unknown;
}) => {
  const tree = plantTree({
    ".github/rulesets/development.json": asFileText(development),
    ".github/repository-settings.json": asFileText(settings),
  });
  const github = await startFakeGitHub({
    repository: "acme/trading-exile",
    routes: {
      ...(baseDevelopment === undefined
        ? {}
        : gitDataRoutesForBase(baseDevelopment)),
      "GET /repos/acme/trading-exile": {
        json: Object.assign({}, githubSettings, {
          full_name: "acme/trading-exile",
        }),
      },
      "GET /repos/acme/trading-exile/rulesets": {
        json: [
          { id: 11, name: "development", enforcement: "active" },
          ...unversionedGitHubRulesets,
        ],
      },
      "GET /repos/acme/trading-exile/rulesets/11": {
        json: asGitHubAnswers({ id: 11, body: githubDevelopment }),
      },
      ...Object.fromEntries(
        unversionedGitHubRulesets.map(({ id, name, enforcement }) => [
          `GET /repos/acme/trading-exile/rulesets/${id}`,
          {
            json: asGitHubAnswers({
              id,
              body: { name, enforcement, target: "branch", rules: [] },
            }),
          },
        ]),
      ),
    },
  });

  return runGateCli({
    id: "ruleset-drift",
    tree,
    env: {
      ...github.env,
      ...(baseDevelopment === undefined
        ? { GITHUB_EVENT_NAME: "push" }
        : {
            GITHUB_EVENT_NAME: "pull_request",
            GITHUB_BASE_REF: "development",
          }),
    },
  });
};

test("on a push, passes when GitHub's active rulesets and repository settings match the versioned files", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");

  const run = await runDriftGate({
    development,
    githubDevelopment: development,
  });

  expect({ code: run.code, lastLine: run.lines.at(-1) }).toEqual({
    code: 0,
    lastLine: "Ruleset drift gate PASSED",
  });
});

test("on a push, passes when GitHub's answer holds the versioned ruleset plus the parameter keys GitHub adds on its own", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");
  const githubDevelopment = withRuleParameters(
    withRuleParameters(development, "pull_request", {
      required_reviewers: [],
      require_extra_approval_for_unattributed_changes: false,
    }),
    "required_status_checks",
    { do_not_enforce_on_create: false },
  );

  const run = await runDriftGate({ development, githubDevelopment });

  expect({ code: run.code, lastLine: run.lines.at(-1) }).toEqual({
    code: 0,
    lastLine: "Ruleset drift gate PASSED",
  });
});

test("on a push, fails naming the ruleset and each rule GitHub holds differently from the versioned file", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");
  const githubDevelopment = withRuleParameters(
    withRuleParameters(development, "pull_request", {
      required_approving_review_count: 1,
    }),
    "required_status_checks",
    {
      required_status_checks: [
        { context: "static-gates" },
        { context: "unit-tests" },
      ],
    },
  );

  const run = await runDriftGate({ development, githubDevelopment });

  expect({
    code: run.code,
    lastLineIsFailure: run.lines
      .at(-1)
      ?.startsWith("Ruleset drift gate FAILED"),
    errors: run.lines.filter((line) => line.startsWith("::error")),
  }).toEqual({
    code: 1,
    lastLineIsFailure: true,
    errors: [
      "::error file=.github/rulesets/development.json,title=Ruleset drift: rule differs::ruleset development: rule pull_request on GitHub differs from the checked-out files",
      "::error file=.github/rulesets/development.json,title=Ruleset drift: rule differs::ruleset development: rule required_status_checks on GitHub differs from the checked-out files",
    ],
  });
});

test("on a push, fails naming an active ruleset on GitHub that has no versioned file", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");

  const run = await runDriftGate({
    development,
    githubDevelopment: development,
    unversionedGitHubRulesets: [
      { id: 42, name: "legacy-protection", enforcement: "active" },
    ],
  });

  expect({
    code: run.code,
    lastLineIsFailure: run.lines
      .at(-1)
      ?.startsWith("Ruleset drift gate FAILED"),
    errors: run.lines.filter((line) => line.startsWith("::error")),
  }).toEqual({
    code: 1,
    lastLineIsFailure: true,
    errors: [
      "::error file=.github/rulesets,title=Ruleset drift: ruleset not versioned::ruleset legacy-protection (id 42) is active on GitHub with no file under .github/rulesets",
    ],
  });
});

test("on a push, fails naming the repository setting GitHub holds differently from the versioned file", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");

  const run = await runDriftGate({
    development,
    githubDevelopment: development,
    githubSettings: { ...settings, delete_branch_on_merge: false },
  });

  expect({
    code: run.code,
    lastLineIsFailure: run.lines
      .at(-1)
      ?.startsWith("Ruleset drift gate FAILED"),
    errors: run.lines.filter((line) => line.startsWith("::error")),
  }).toEqual({
    code: 1,
    lastLineIsFailure: true,
    errors: [
      "::error file=.github/repository-settings.json,title=Ruleset drift: setting differs::repository setting delete_branch_on_merge on GitHub differs from the checked-out files",
    ],
  });
});

test("on a push, passes and warns naming the setting when GitHub's repository answer omits a versioned setting", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");

  const run = await runDriftGate({
    development,
    githubDevelopment: development,
    githubSettings: {
      squash_merge_commit_title: settings.squash_merge_commit_title,
      squash_merge_commit_message: settings.squash_merge_commit_message,
    },
  });

  expect({ code: run.code, lastLines: run.lines.slice(-2) }).toEqual({
    code: 0,
    lastLines: [
      "GitHub returned no delete_branch_on_merge to this token; that setting was not compared",
      "Ruleset drift gate PASSED",
    ],
  });
});

test("on a push, still names a present setting that differs when GitHub's repository answer omits another", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");

  const run = await runDriftGate({
    development,
    githubDevelopment: development,
    githubSettings: {
      squash_merge_commit_title: "COMMIT_OR_PR_TITLE",
      squash_merge_commit_message: settings.squash_merge_commit_message,
    },
  });

  expect({
    code: run.code,
    errors: run.lines.filter((line) => line.startsWith("::error")),
    warned: run.lines.some((line) =>
      line.includes("that setting was not compared"),
    ),
  }).toEqual({
    code: 1,
    errors: [
      "::error file=.github/repository-settings.json,title=Ruleset drift: setting differs::repository setting squash_merge_commit_title on GitHub differs from the checked-out files",
    ],
    warned: true,
  });
});

test("on a pull request that edits a rule, passes while GitHub still matches the base's versioned files", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");
  const editedDevelopment = withRuleParameters(development, "pull_request", {
    required_approving_review_count: 1,
  });

  const run = await runDriftGate({
    development: editedDevelopment,
    githubDevelopment: development,
    baseDevelopment: development,
  });

  expect({ code: run.code, lastLines: run.lines.slice(-2) }).toEqual({
    code: 0,
    lastLines: [
      "GitHub matches the base's files (development)",
      "Ruleset drift gate PASSED",
    ],
  });
});

test("on a pull request whose base still holds the old files, passes when GitHub matches the head's versioned files", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");
  const editedDevelopment = withRuleParameters(development, "pull_request", {
    required_approving_review_count: 1,
  });

  const run = await runDriftGate({
    development: editedDevelopment,
    githubDevelopment: editedDevelopment,
    baseDevelopment: development,
  });

  expect({ code: run.code, lastLines: run.lines.slice(-2) }).toEqual({
    code: 0,
    lastLines: ["GitHub matches the head's files", "Ruleset drift gate PASSED"],
  });
});

test("on a pull request, fails naming only the rule changed by hand on GitHub, not the pull request's own edit", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");
  const editedDevelopment = withRuleParameters(development, "pull_request", {
    required_approving_review_count: 1,
  });
  const githubDevelopment = withRuleParameters(
    editedDevelopment,
    "required_status_checks",
    {
      required_status_checks: [
        { context: "static-gates" },
        { context: "unit-tests" },
      ],
    },
  );

  const run = await runDriftGate({
    development: editedDevelopment,
    githubDevelopment,
    baseDevelopment: development,
  });

  expect({
    code: run.code,
    lastLineIsFailure: run.lines
      .at(-1)
      ?.startsWith("Ruleset drift gate FAILED"),
    errors: run.lines.filter((line) => line.startsWith("::error")),
  }).toEqual({
    code: 1,
    lastLineIsFailure: true,
    errors: [
      "::error file=.github/rulesets/development.json,title=Ruleset drift: rule differs::ruleset development: rule required_status_checks on GitHub differs from the head's files",
    ],
  });
});

test("on a push, passes and warns the bypass actors were not compared when GitHub answers a ruleset without bypass_actors", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");
  if (!isRecord(development)) {
    throw new Error("the versioned ruleset is not an object");
  }
  const githubDevelopment = Object.fromEntries(
    Object.entries(development).filter(([key]) => key !== "bypass_actors"),
  );

  const run = await runDriftGate({ development, githubDevelopment });

  expect({ code: run.code, lastLines: run.lines.slice(-2) }).toEqual({
    code: 0,
    lastLines: [
      "GitHub returned no bypass_actors to this token for ruleset development; their bypass actors were not compared",
      "Ruleset drift gate PASSED",
    ],
  });
});
