import { readGithubTarget } from "../lib/github.ts";
import { sameRuleset, sameSettings } from "../rules/compare.ts";
import { readLiveRules, type LiveRules } from "../rules/live.ts";
import { readVersionedRules, type VersionedRules } from "../rules/versioned.ts";
import type { Gate, Outcome, Violation } from "./types.ts";

export type Sides = {
  readonly kind: "checkout";
  readonly checkout: VersionedRules;
};

/** Compares GitHub's active rulesets (matched by name) and repository settings with the versioned files. */
export function judgeDrift({
  live,
  sides,
}: {
  live: LiveRules;
  sides: Sides;
}): Outcome {
  const { rulesets, settings } = sides.checkout;
  const active = live.rulesets.filter(
    ({ enforcement }) => enforcement === "active",
  );
  const violations: Violation[] = [];
  for (const { path, ruleset } of rulesets) {
    const match = active.find(({ name }) => name === ruleset.name);
    if (!sameRuleset({ versioned: ruleset, live: match?.answer }))
      violations.push({
        at: { kind: "file", file: path },
        rule: "ruleset differs",
        message: `ruleset ${ruleset.name} on GitHub differs from the checked-out files`,
      });
  }
  if (!sameSettings({ versioned: settings.settings, live: live.repository }))
    violations.push({
      at: { kind: "file", file: settings.path },
      rule: "setting differs",
      message:
        "repository settings on GitHub differ from the checked-out files",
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
