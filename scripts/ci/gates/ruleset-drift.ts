import { readGithubTarget } from "../lib/github.ts";
import {
  compareRuleset,
  compareSettings,
  type RulesetDifference,
} from "../rules/compare.ts";
import { matchRulesets, readLiveRules, type LiveRules } from "../rules/live.ts";
import {
  fetchVersionedRules,
  readVersionedRules,
  type BaseRules,
  type VersionedRules,
} from "../rules/versioned.ts";
import type { Gate, Outcome, Violation } from "./types.ts";

export type Sides =
  | { readonly kind: "checkout"; readonly checkout: VersionedRules }
  | {
      readonly kind: "pull-request";
      readonly base: BaseRules;
      readonly checkout: VersionedRules;
    };

type Drift =
  | {
      readonly kind: "ruleset-missing-on-github";
      readonly path: string;
      readonly ruleset: string;
    }
  | {
      readonly kind: "ruleset-unversioned";
      readonly ruleset: string;
      readonly id: number;
    }
  | {
      readonly kind: "ruleset-differs";
      readonly path: string;
      readonly ruleset: string;
      readonly difference: RulesetDifference;
    }
  | {
      readonly kind: "setting-differs";
      readonly path: string;
      readonly key: string;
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

function driftsOf({
  live,
  rules,
}: {
  live: LiveRules;
  rules: VersionedRules;
}): readonly Drift[] {
  const { rulesets, settings } = rules;
  const { matched, missingOnGithub, unversioned } = matchRulesets({
    versioned: rulesets,
    listed: live.rulesets,
  });
  const drifts: Drift[] = [];
  for (const file of rulesets) {
    const { ruleset } = file;
    if (missingOnGithub.includes(file)) {
      drifts.push({
        kind: "ruleset-missing-on-github",
        path: file.path,
        ruleset: ruleset.name,
      });
      continue;
    }
    const pair = matched.find(({ versioned }) => versioned === file);
    if (pair === undefined) continue;
    const { differences } = compareRuleset({
      versioned: ruleset,
      live: pair.live.answer,
    });
    for (const difference of differences)
      drifts.push({
        kind: "ruleset-differs",
        path: file.path,
        ruleset: ruleset.name,
        difference,
      });
  }
  for (const { name, id } of unversioned)
    drifts.push({ kind: "ruleset-unversioned", ruleset: name, id });
  for (const key of compareSettings({
    versioned: settings.settings,
    live: live.repository,
  }))
    drifts.push({ kind: "setting-differs", path: settings.path, key });
  return drifts;
}

function violationOf(drift: Drift): Violation {
  switch (drift.kind) {
    case "ruleset-missing-on-github":
      return {
        at: { kind: "file", file: drift.path },
        rule: "ruleset missing on GitHub",
        message: `ruleset ${drift.ruleset} is in the checked-out files and not active on GitHub`,
      };
    case "ruleset-unversioned":
      return {
        at: { kind: "file", file: ".github/rulesets" },
        rule: "ruleset not versioned",
        message: `ruleset ${drift.ruleset} (id ${drift.id}) is active on GitHub with no file under .github/rulesets`,
      };
    case "ruleset-differs":
      return {
        at: { kind: "file", file: drift.path },
        ...describe({ name: drift.ruleset, difference: drift.difference }),
      };
    case "setting-differs":
      return {
        at: { kind: "file", file: drift.path },
        rule: "setting differs",
        message: `repository setting ${drift.key} on GitHub differs from the checked-out files`,
      };
    default: {
      const _exhaustive: never = drift;
      return _exhaustive;
    }
  }
}

/** Compares GitHub's active rulesets (matched by name) and repository settings with the versioned files: the base's on a pull request whose base has some, the checkout's otherwise. */
export function judgeDrift({
  live,
  sides,
}: {
  live: LiveRules;
  sides: Sides;
}): Outcome {
  const base =
    sides.kind === "pull-request" && sides.base.kind === "versioned"
      ? sides.base
      : undefined;
  const baseDrifts =
    base === undefined ? undefined : driftsOf({ live, rules: base.rules });
  if (base !== undefined && baseDrifts?.length === 0)
    return {
      kind: "clean",
      warnings: [`GitHub matches the base's files (${base.ref})`],
    };
  const checkoutDrifts = driftsOf({ live, rules: sides.checkout });
  if (sides.kind === "pull-request" && checkoutDrifts.length === 0)
    return { kind: "clean", warnings: ["GitHub matches the head's files"] };
  const [first, ...rest] = (baseDrifts ?? checkoutDrifts).map(violationOf);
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
    let sides: Sides = { kind: "checkout", checkout };
    if (ctx.env["GITHUB_EVENT_NAME"] === "pull_request") {
      const ref = ctx.env["GITHUB_BASE_REF"];
      if (ref === undefined || ref === "")
        throw new Error("GITHUB_BASE_REF is empty on a pull_request run");
      sides = {
        kind: "pull-request",
        base: await fetchVersionedRules({ target, ref }),
        checkout,
      };
    }
    const live = await readLiveRules({ target });
    return judgeDrift({ live, sides });
  },
};
