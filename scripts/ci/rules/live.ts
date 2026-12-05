import {
  githubJson,
  githubJsonPages,
  type GithubTarget,
} from "../lib/github.ts";
import { isRecord } from "../lib/json.ts";
import type { Enforcement } from "./model.ts";
import type { VersionedRuleset } from "./versioned.ts";

export type ListedRuleset = {
  readonly id: number;
  readonly name: string;
  readonly enforcement: Enforcement;
};

export type LiveRuleset = ListedRuleset & { readonly answer: unknown };

export type LiveRules = {
  readonly rulesets: readonly LiveRuleset[];
  readonly repository: unknown;
};

export type RulesetMatch<L extends ListedRuleset> = {
  readonly matched: readonly {
    readonly versioned: VersionedRuleset;
    readonly live: L;
  }[];
  readonly missingOnGithub: readonly VersionedRuleset[];
  /** Listed rulesets with enforcement "active" whose name matches no versioned file. */
  readonly unversioned: readonly L[];
};

/** Pairs versioned rulesets with the active listed ruleset of the same name. */
export function matchRulesets<L extends ListedRuleset>({
  versioned,
  listed,
}: {
  versioned: readonly VersionedRuleset[];
  listed: readonly L[];
}): RulesetMatch<L> {
  const active = listed.filter(({ enforcement }) => enforcement === "active");
  const matched: { versioned: VersionedRuleset; live: L }[] = [];
  const missingOnGithub: VersionedRuleset[] = [];
  for (const file of versioned) {
    const live = active.find(({ name }) => name === file.ruleset.name);
    if (live === undefined) missingOnGithub.push(file);
    else matched.push({ versioned: file, live });
  }
  const names = new Set(versioned.map(({ ruleset }) => ruleset.name));
  return {
    matched,
    missingOnGithub,
    unversioned: active.filter(({ name }) => !names.has(name)),
  };
}

function isEnforcement(value: unknown): value is Enforcement {
  return value === "active" || value === "evaluate" || value === "disabled";
}

/** Lists the repository's rulesets; throws naming the entry when one has no readable id, name or enforcement. */
export async function listRulesets({
  target,
}: {
  target: GithubTarget;
}): Promise<readonly ListedRuleset[]> {
  const items = await githubJsonPages({ target, path: "/rulesets" });
  return items.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.id !== "number" ||
      typeof item.name !== "string" ||
      !isEnforcement(item.enforcement)
    )
      throw new Error(
        `GitHub API GET /rulesets answered an unreadable entry: ${JSON.stringify(item)}`,
      );
    return { id: item.id, name: item.name, enforcement: item.enforcement };
  });
}

/** Reads every live ruleset and the repository itself through the target's token. */
export async function readLiveRules({
  target,
}: {
  target: GithubTarget;
}): Promise<LiveRules> {
  const listed = await listRulesets({ target });
  const rulesets: LiveRuleset[] = [];
  for (const entry of listed)
    rulesets.push({
      ...entry,
      answer: await githubJson({ target, path: `/rulesets/${entry.id}` }),
    });
  const repository = await githubJson({ target, path: "" });
  return { rulesets, repository };
}
