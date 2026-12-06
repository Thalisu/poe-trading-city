// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

import { atRepositoryRoot } from "@/test/helpers/repository-root";

const oneTimeSetupSection = () => {
  const readme = readFileSync(atRepositoryRoot("README.md"), "utf8");
  const sections = readme.split(/^(?=## )/m);
  return sections.find((section) => /^## .*setup/i.test(section)) ?? "";
};

test("lists the one-time setup: the AI review secret, Vercel's production branch, the rulesets apply, the pull_request_target allowance of the source guard and the hand checks", () => {
  const section = oneTimeSetupSection();

  expect({
    aiReviewSecret: /CLAUDE_CODE_OAUTH_TOKEN/.test(section),
    secretMadeWith: /claude setup-token/.test(section),
    vercelProductionBranch:
      /vercel/i.test(section) &&
      /production branch[^\n]*`production`/i.test(section),
    developmentDeploysPreviewsOnly: /`development`[^\n]*preview/i.test(section),
    rulesetsApply: /pnpm rulesets:apply/.test(section),
    adminTokenVariables:
      /GITHUB_TOKEN/.test(section) && /GITHUB_REPOSITORY/.test(section),
    sourceGuardEventPolicy:
      /pull_request_target/.test(section) &&
      /actions\/policies/.test(section) &&
      /production-source-guard\.yml/.test(section),
    handCheckFeatureIntoProductionRefused:
      /pull request[^\n]*feature[^\n]*`production`[^\n]*refused/i.test(section),
    handCheckForkIntoProductionRefused:
      /pull request[^\n]*fork[^\n]*`production`[^\n]*refused/i.test(section),
    handCheckDevelopmentSquashOnly: /`development`[^\n]*squash/i.test(section),
    handCheckProductionMergeCommitOnly: /`production`[^\n]*merge commit/i.test(
      section,
    ),
    handCheckDirectPushRefused:
      /direct push[^\n]*`production`[^\n]*refused/i.test(section),
  }).toEqual({
    aiReviewSecret: true,
    secretMadeWith: true,
    vercelProductionBranch: true,
    developmentDeploysPreviewsOnly: true,
    rulesetsApply: true,
    adminTokenVariables: true,
    sourceGuardEventPolicy: true,
    handCheckFeatureIntoProductionRefused: true,
    handCheckForkIntoProductionRefused: true,
    handCheckDevelopmentSquashOnly: true,
    handCheckProductionMergeCommitOnly: true,
    handCheckDirectPushRefused: true,
  });
});
