// @vitest-environment node
import { expect, test } from "vitest";

import { startFakeGitHub } from "@/test/helpers/fake-github";
import { runRulesetsApply } from "@/test/helpers/gate-cli";
import {
  atRepositoryRoot,
  readJsonAtRoot,
} from "@/test/helpers/repository-root";

test("on a repository with no ruleset, rulesets:apply creates both rulesets and applies the repository settings without asking for confirmation", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");
  const production = readJsonAtRoot(".github/rulesets/production.json");
  const settings = readJsonAtRoot(".github/repository-settings.json");
  const github = await startFakeGitHub({
    repository: "acme/trading-city",
    routes: {
      "GET /repos/acme/trading-city": {
        json: {
          full_name: "acme/trading-city",
          permissions: { admin: true },
          squash_merge_commit_title: "COMMIT_OR_PR_TITLE",
          squash_merge_commit_message: "COMMIT_MESSAGES",
          delete_branch_on_merge: false,
        },
      },
      "GET /repos/acme/trading-city/rulesets": { json: [] },
      "POST /repos/acme/trading-city/rulesets": {
        status: 201,
        json: { id: 1, name: "created" },
      },
      "PATCH /repos/acme/trading-city": {
        json: { full_name: "acme/trading-city" },
      },
    },
  });

  const run = await runRulesetsApply({
    tree: atRepositoryRoot(""),
    env: github.env,
  });

  expect(run.lines).toEqual([
    "ruleset development: created",
    "ruleset production: created",
    "repository settings: updated",
  ]);
  expect(run.code).toBe(0);
  expect(github.requests.filter((request) => request.method !== "GET")).toEqual(
    [
      {
        method: "POST",
        pathname: "/repos/acme/trading-city/rulesets",
        body: development,
      },
      {
        method: "POST",
        pathname: "/repos/acme/trading-city/rulesets",
        body: production,
      },
      {
        method: "PATCH",
        pathname: "/repos/acme/trading-city",
        body: settings,
      },
    ],
  );
});

const asGitHubAnswers = ({ id, body }: { id: number; body: unknown }) =>
  Object.assign({}, body, {
    id,
    source: "acme/trading-city",
    source_type: "Repository",
    node_id: `RRS_${id}`,
    _links: {
      self: {
        href: `https://api.github.com/repos/acme/trading-city/rulesets/${id}`,
      },
    },
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    current_user_can_bypass: "always",
  });

test("on a repository already carrying the rulesets, rulesets:apply leaves what matches the versioned files unchanged and updates the ruleset that differs", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");
  const production = readJsonAtRoot(".github/rulesets/production.json");
  const settings = readJsonAtRoot(".github/repository-settings.json");
  const productionLive: unknown = JSON.parse(
    JSON.stringify(production).replace(
      '"allowed_merge_methods":["merge"]',
      '"allowed_merge_methods":["squash"]',
    ),
  );
  expect(productionLive).not.toEqual(production);
  const github = await startFakeGitHub({
    repository: "acme/trading-city",
    routes: {
      "GET /repos/acme/trading-city": {
        json: Object.assign({}, settings, {
          full_name: "acme/trading-city",
          permissions: { admin: true },
        }),
      },
      "GET /repos/acme/trading-city/rulesets": {
        json: [
          { id: 11, name: "development", target: "branch" },
          { id: 12, name: "production", target: "branch" },
        ],
      },
      "GET /repos/acme/trading-city/rulesets/11": {
        json: asGitHubAnswers({ id: 11, body: development }),
      },
      "GET /repos/acme/trading-city/rulesets/12": {
        json: asGitHubAnswers({ id: 12, body: productionLive }),
      },
      "PUT /repos/acme/trading-city/rulesets/11": {
        json: asGitHubAnswers({ id: 11, body: development }),
      },
      "PUT /repos/acme/trading-city/rulesets/12": {
        json: asGitHubAnswers({ id: 12, body: production }),
      },
      "PATCH /repos/acme/trading-city": {
        json: { full_name: "acme/trading-city" },
      },
    },
  });

  const run = await runRulesetsApply({
    tree: atRepositoryRoot(""),
    env: github.env,
  });

  expect(run.lines).toEqual([
    "ruleset development: unchanged",
    "ruleset production: updated",
    "repository settings: unchanged",
  ]);
  expect(run.code).toBe(0);
  expect(github.requests.filter((request) => request.method !== "GET")).toEqual(
    [
      {
        method: "PUT",
        pathname: "/repos/acme/trading-city/rulesets/12",
        body: production,
      },
    ],
  );
});

test.each([
  { situation: "empty", token: "" },
  { situation: "unset", token: undefined },
])(
  "with the admin token $situation, rulesets:apply stops on one line naming the missing token and sends GitHub no request",
  async ({ token }) => {
    const github = await startFakeGitHub({
      repository: "acme/trading-city",
      routes: {},
    });
    const withoutToken = Object.fromEntries(
      Object.entries(github.env).filter(([name]) => name !== "GITHUB_TOKEN"),
    );

    const run = await runRulesetsApply({
      tree: atRepositoryRoot(""),
      env:
        token === undefined
          ? withoutToken
          : { ...withoutToken, GITHUB_TOKEN: token },
    });

    expect(run.lines).toEqual([
      "rulesets:apply stopped: GITHUB_TOKEN is empty; set it to a token with admin rights on acme/trading-city",
    ]);
    expect(run.code).toBe(1);
    expect(github.requests).toEqual([]);
  },
);

test("with a token that has no admin rights on the repository, rulesets:apply stops on one line naming the missing admin rights and applies nothing", async () => {
  const github = await startFakeGitHub({
    repository: "acme/trading-city",
    routes: {
      "GET /repos/acme/trading-city": {
        json: {
          full_name: "acme/trading-city",
          permissions: { admin: false },
          squash_merge_commit_title: "COMMIT_OR_PR_TITLE",
          squash_merge_commit_message: "COMMIT_MESSAGES",
          delete_branch_on_merge: false,
        },
      },
      "GET /repos/acme/trading-city/rulesets": { json: [] },
      "POST /repos/acme/trading-city/rulesets": {
        status: 201,
        json: { id: 1, name: "created" },
      },
      "PATCH /repos/acme/trading-city": {
        json: { full_name: "acme/trading-city" },
      },
    },
  });

  const run = await runRulesetsApply({
    tree: atRepositoryRoot(""),
    env: github.env,
  });

  expect(run.lines).toEqual([
    "rulesets:apply stopped: the token has no admin rights on acme/trading-city",
  ]);
  expect(run.code).toBe(1);
  expect(github.requests.filter((request) => request.method !== "GET")).toEqual(
    [],
  );
});

test("an active ruleset on GitHub with no versioned file is left in force, and rulesets:apply names it as one to version or delete by hand", async () => {
  const settings = readJsonAtRoot(".github/repository-settings.json");
  const legacy = {
    id: 42,
    name: "legacy-protection",
    target: "branch",
    enforcement: "active",
  };
  const github = await startFakeGitHub({
    repository: "acme/trading-city",
    routes: {
      "GET /repos/acme/trading-city": {
        json: Object.assign({}, settings, {
          full_name: "acme/trading-city",
          permissions: { admin: true },
        }),
      },
      "GET /repos/acme/trading-city/rulesets": { json: [legacy] },
      "GET /repos/acme/trading-city/rulesets/42": {
        json: asGitHubAnswers({ id: 42, body: legacy }),
      },
      "POST /repos/acme/trading-city/rulesets": {
        status: 201,
        json: { id: 1, name: "created" },
      },
      "PUT /repos/acme/trading-city/rulesets/42": {
        json: asGitHubAnswers({ id: 42, body: legacy }),
      },
      "DELETE /repos/acme/trading-city/rulesets/42": { json: {} },
    },
  });

  const run = await runRulesetsApply({
    tree: atRepositoryRoot(""),
    env: github.env,
  });

  expect(run.lines).toEqual([
    "ruleset development: created",
    "ruleset production: created",
    "repository settings: unchanged",
    "ruleset legacy-protection (id 42) is active on GitHub with no versioned file: version it under .github/rulesets/ or delete it by hand",
  ]);
  expect(run.code).toBe(0);
  expect(
    github.requests.filter(
      (request) =>
        request.method === "DELETE" ||
        (request.method !== "GET" &&
          request.pathname === "/repos/acme/trading-city/rulesets/42"),
    ),
  ).toEqual([]);
});
