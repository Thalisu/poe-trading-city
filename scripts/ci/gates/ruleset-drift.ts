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
import type { SettingKey } from "../rules/settings.ts";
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

type Drifts = {
  readonly drifts: readonly Drift[];
  readonly hiddenBypassActors: readonly string[];
  readonly hiddenSettings: readonly SettingKey[];
};

function driftsOf({
  live,
  rules,
}: {
  live: LiveRules;
  rules: VersionedRules;
}): Drifts {
  const { rulesets, settings } = rules;
  const { matched, missingOnGithub, unversioned } = matchRulesets({
    versioned: rulesets,
    listed: live.rulesets,
  });
  const drifts: Drift[] = [];
  const hiddenBypassActors: string[] = [];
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
    const { differences, bypassActors } = compareRuleset({
      versioned: ruleset,
      live: pair.live.answer,
    });
    if (bypassActors === "hidden" && !hiddenBypassActors.includes(ruleset.name))
      hiddenBypassActors.push(ruleset.name);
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
  const { differing, hidden } = compareSettings({
    versioned: settings.settings,
    live: live.repository,
  });
  for (const key of differing)
    drifts.push({ kind: "setting-differs", path: settings.path, key });
  return { drifts, hiddenBypassActors, hiddenSettings: hidden };
}

function hiddenWarnings({
  bypassActors,
  settings,
}: {
  bypassActors: readonly string[];
  settings: readonly SettingKey[];
}): readonly string[] {
  return [
    ...(bypassActors.length === 0
      ? []
      : [
          `GitHub returned no bypass_actors to this token for ruleset ${bypassActors.join(", ")}; their bypass actors were not compared`,
        ]),
    ...settings.map(
      (key) =>
        `GitHub returned no ${key} to this token; that setting was not compared`,
    ),
  ];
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

// Passes when GitHub matches one side as a whole: the base's files first, then the head's, or the checkout on a push.
// With no match, names the drifts of the side with fewer: the base's only when strictly fewer than the head's, else the checkout's.
// Last, warns of each matched ruleset whose answer carried no bypass_actors and of each versioned setting the repository answer left out, since those were not compared.
function judgeDrift({
  live,
  sides,
}: {
  live: LiveRules;
  sides: Sides;
}): Outcome {
  const checkoutSide = driftsOf({ live, rules: sides.checkout });
  if (sides.kind === "checkout") {
    return outcomeOf({
      ...checkoutSide,
      against: "the checked-out files",
      warnings: [],
    });
  }
  const headSide = "the head's files";
  if (sides.base.kind !== "versioned") {
    if (checkoutSide.drifts.length === 0)
      return outcomeOf({
        ...checkoutSide,
        against: headSide,
        warnings: ["GitHub matches the head's files"],
      });
    return outcomeOf({ ...checkoutSide, against: headSide, warnings: [] });
  }
  const { ref, rules } = sides.base;
  const baseSideName = `the base's files (${ref})`;
  const baseSide = driftsOf({ live, rules });
  if (baseSide.drifts.length === 0)
    return outcomeOf({
      ...baseSide,
      against: baseSideName,
      warnings: [`GitHub matches ${baseSideName}`],
    });
  if (checkoutSide.drifts.length === 0)
    return outcomeOf({
      ...checkoutSide,
      against: headSide,
      warnings: ["GitHub matches the head's files"],
    });
  const useBase = baseSide.drifts.length < checkoutSide.drifts.length;
  return outcomeOf({
    ...(useBase ? baseSide : checkoutSide),
    against: useBase ? baseSideName : headSide,
    warnings: [
      `GitHub differs from ${baseSideName} in ${baseSide.drifts.length} place(s) and from the head's files in ${checkoutSide.drifts.length} place(s); naming the differences from ${useBase ? baseSideName : headSide}`,
    ],
  });
}

function outcomeOf({
  drifts,
  hiddenBypassActors,
  hiddenSettings,
  against,
  warnings,
}: Drifts & {
  against: string;
  warnings: readonly string[];
}): Outcome {
  const allWarnings = [
    ...warnings,
    ...hiddenWarnings({
      bypassActors: hiddenBypassActors,
      settings: hiddenSettings,
    }),
  ];
  const [first, ...rest] = drifts.map((drift) =>
    violationOf({ drift, against }),
  );
  if (first === undefined) return { kind: "clean", warnings: allWarnings };
  return {
    kind: "violations",
    violations: [first, ...rest],
    warnings: allWarnings,
  };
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
