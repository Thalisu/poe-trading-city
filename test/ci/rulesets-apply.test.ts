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
