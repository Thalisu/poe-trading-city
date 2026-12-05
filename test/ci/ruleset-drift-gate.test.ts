// @vitest-environment node
import { expect, test } from "vitest";

import { asGitHubAnswers } from "@/test/factories/github-ruleset";
import { startFakeGitHub } from "@/test/helpers/fake-github";
import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import { readJsonAtRoot } from "@/test/helpers/repository-root";

test("on a push, passes when GitHub's active rulesets and repository settings match the versioned files", async () => {
  const development = readJsonAtRoot(".github/rulesets/development.json");
  const settings = {
    squash_merge_commit_title: "PR_TITLE",
    squash_merge_commit_message: "PR_BODY",
    delete_branch_on_merge: true,
  };
  const tree = plantTree({
    ".github/rulesets/development.json": `${JSON.stringify(development, null, 2)}\n`,
    ".github/repository-settings.json": `${JSON.stringify(settings, null, 2)}\n`,
  });
  const github = await startFakeGitHub({
    repository: "acme/trading-city",
    routes: {
      "GET /repos/acme/trading-city": {
        json: Object.assign({}, settings, {
          full_name: "acme/trading-city",
        }),
      },
      "GET /repos/acme/trading-city/rulesets": {
        json: [{ id: 11, name: "development", enforcement: "active" }],
      },
      "GET /repos/acme/trading-city/rulesets/11": {
        json: asGitHubAnswers({ id: 11, body: development }),
      },
    },
  });

  const run = await runGateCli({
    id: "ruleset-drift",
    tree,
    env: { ...github.env, GITHUB_EVENT_NAME: "push" },
  });

  expect({ code: run.code, lastLine: run.lines.at(-1) }).toEqual({
    code: 0,
    lastLine: "Ruleset drift gate PASSED",
  });
});
