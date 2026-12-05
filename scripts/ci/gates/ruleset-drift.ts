import { readGithubTarget } from "../lib/github.ts";
import {
  compareRuleset,
  compareSettings,
  type RulesetDifference,
} from "../rules/compare.ts";
import { matchRulesets, readLiveRules, type LiveRules } from "../rules/live.ts";
import { readVersionedRules, type VersionedRules } from "../rules/versioned.ts";
import type { Gate, Outcome, Violation } from "./types.ts";

export type Sides = {
  readonly kind: "checkout";
  readonly checkout: VersionedRules;
};

function describe({
  name,
  difference,
}: {
  name: string;
  difference: RulesetDifference;
}): Pick<Violation, "rule" | "message"> {
  switch (difference.kind) {
    case "rule-differs":
      return {
        rule: "rule differs",
        message: `ruleset ${name}: rule ${difference.ruleType} on GitHub differs from the checked-out files`,
      };
    case "rule-only-on-github":
      return {
        rule: "rule only on GitHub",
        message: `ruleset ${name}: rule ${difference.ruleType} is on GitHub and not in the checked-out files`,
      };
    case "rule-missing-on-github":
      return {
        rule: "rule missing on GitHub",
        message: `ruleset ${name}: rule ${difference.ruleType} is in the checked-out files and not on GitHub`,
      };
    case "field-differs":
      return {
        rule: "field differs",
        message: `ruleset ${name}: ${difference.field} on GitHub differs from the checked-out files`,
      };
    default: {
      const _exhaustive: never = difference;
      return _exhaustive;
    }
  }
}

/** Compares GitHub's active rulesets (matched by name) and repository settings with the versioned files. */
export function judgeDrift({
  live,
  sides,
}: {
  live: LiveRules;
  sides: Sides;
}): Outcome {
  const { rulesets, settings } = sides.checkout;
  const { matched, missingOnGithub, unversioned } = matchRulesets({
    versioned: rulesets,
    listed: live.rulesets,
  });
  const violations: Violation[] = [];
  for (const file of rulesets) {
    const at = { kind: "file", file: file.path } as const;
    const { ruleset } = file;
    if (missingOnGithub.includes(file)) {
      violations.push({
        at,
        rule: "ruleset missing on GitHub",
        message: `ruleset ${ruleset.name} is in the checked-out files and not active on GitHub`,
      });
      continue;
    }
    const pair = matched.find(({ versioned }) => versioned === file);
    if (pair === undefined) continue;
    const { differences } = compareRuleset({
      versioned: ruleset,
      live: pair.live.answer,
    });
    for (const difference of differences) {
      violations.push({ at, ...describe({ name: ruleset.name, difference }) });
    }
  }
  for (const { name, id } of unversioned)
    violations.push({
      at: { kind: "file", file: ".github/rulesets" },
      rule: "ruleset not versioned",
      message: `ruleset ${name} (id ${id}) is active on GitHub with no file under .github/rulesets`,
    });
  for (const key of compareSettings({
    versioned: settings.settings,
    live: live.repository,
  }))
    violations.push({
      at: { kind: "file", file: settings.path },
      rule: "setting differs",
      message: `repository setting ${key} on GitHub differs from the checked-out files`,
    });
  const [first, ...rest] = violations;
  if (first === undefined) return { kind: "clean", warnings: [] };
  return { kind: "violations", violations: [first, ...rest], warnings: [] };
}

export const gate: Gate<"ruleset-drift"> = {
  id: "ruleset-drift",
  title: "Ruleset drift",
  requires: [],
  async check(ctx) {
    const target = readGithubTarget(ctx.env);
    const checkout = await readVersionedRules({ root: ctx.repoRoot });
    const live = await readLiveRules({ target });
    return judgeDrift({ live, sides: { kind: "checkout", checkout } });
  },
};
