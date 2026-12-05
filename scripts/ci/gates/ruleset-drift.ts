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
  against,
}: {
  name: string;
  difference: RulesetDifference;
  against: string;
}): Pick<Violation, "rule" | "message"> {
  switch (difference.kind) {
    case "rule-differs":
      return {
        rule: "rule differs",
        message: `ruleset ${name}: rule ${difference.ruleType} on GitHub differs from ${against}`,
      };
    case "rule-only-on-github":
      return {
        rule: "rule only on GitHub",
        message: `ruleset ${name}: rule ${difference.ruleType} is on GitHub and not in ${against}`,
      };
    case "rule-missing-on-github":
      return {
        rule: "rule missing on GitHub",
        message: `ruleset ${name}: rule ${difference.ruleType} is in ${against} and not on GitHub`,
      };
    case "field-differs":
      return {
        rule: "field differs",
        message: `ruleset ${name}: ${difference.field} on GitHub differs from ${against}`,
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

function violationOf({
  drift,
  against,
}: {
  drift: Drift;
  against: string;
}): Violation {
  switch (drift.kind) {
    case "ruleset-missing-on-github":
      return {
        at: { kind: "file", file: drift.path },
        rule: "ruleset missing on GitHub",
        message: `ruleset ${drift.ruleset} is in ${against} and not active on GitHub`,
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
        ...describe({
          name: drift.ruleset,
          difference: drift.difference,
          against,
        }),
      };
    case "setting-differs":
      return {
        at: { kind: "file", file: drift.path },
        rule: "setting differs",
        message: `repository setting ${drift.key} on GitHub differs from ${against}`,
      };
    default: {
      const _exhaustive: never = drift;
      return _exhaustive;
    }
  }
}

/**
 * Passes when GitHub yields no drift against one side as a whole: the base's files first, then the head's, or the plain checkout on a push.
 * When no side matches, names the drifts of the side with fewer of them: on a pull request with a versioned base, the base's side only when it has strictly fewer than the head's; otherwise the checkout's.
 * Every drift message on a pull request names the side it is counted against.
 */
export function judgeDrift({
  live,
  sides,
}: {
  live: LiveRules;
  sides: Sides;
}): Outcome {
  const checkoutDrifts = driftsOf({ live, rules: sides.checkout });
  if (sides.kind === "checkout") {
    return outcomeOf({
      drifts: checkoutDrifts,
      against: "the checked-out files",
      warnings: [],
    });
  }
  const headSide = "the head's files";
  if (sides.base.kind !== "versioned") {
    if (checkoutDrifts.length === 0)
      return { kind: "clean", warnings: ["GitHub matches the head's files"] };
    return outcomeOf({
      drifts: checkoutDrifts,
      against: headSide,
      warnings: [],
    });
  }
  const { ref, rules } = sides.base;
  const baseSide = `the base's files (${ref})`;
  const baseDrifts = driftsOf({ live, rules });
  if (baseDrifts.length === 0)
    return { kind: "clean", warnings: [`GitHub matches ${baseSide}`] };
  if (checkoutDrifts.length === 0)
    return { kind: "clean", warnings: ["GitHub matches the head's files"] };
  const useBase = baseDrifts.length < checkoutDrifts.length;
  return outcomeOf({
    drifts: useBase ? baseDrifts : checkoutDrifts,
    against: useBase ? baseSide : headSide,
    warnings: [
      `GitHub differs from ${baseSide} in ${baseDrifts.length} place(s) and from the head's files in ${checkoutDrifts.length} place(s); naming the differences from ${useBase ? baseSide : headSide}`,
    ],
  });
}

function outcomeOf({
  drifts,
  against,
  warnings,
}: {
  drifts: readonly Drift[];
  against: string;
  warnings: readonly string[];
}): Outcome {
  const [first, ...rest] = drifts.map((drift) =>
    violationOf({ drift, against }),
  );
  if (first === undefined) return { kind: "clean", warnings: [] };
  return { kind: "violations", violations: [first, ...rest], warnings };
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
