import { isDeepStrictEqual } from "node:util";

import { isRecord } from "../lib/json.ts";
import {
  asArrayOf,
  asKeyedObject,
  parseBypassActor,
  parseRefCondition,
  parseRule,
  type Ruleset,
} from "./model.ts";
import type { RepositorySettings, SettingKey } from "./settings.ts";

const SETTING_KEYS: readonly SettingKey[] = [
  "squash_merge_commit_title",
  "squash_merge_commit_message",
  "delete_branch_on_merge",
];

export type RulesetField =
  "target" | "enforcement" | "conditions" | "bypass_actors";

const FIELDS: readonly RulesetField[] = [
  "target",
  "enforcement",
  "conditions",
  "bypass_actors",
];

export type RulesetDifference =
  | { readonly kind: "rule-missing-on-github"; readonly ruleType: string }
  | { readonly kind: "rule-only-on-github"; readonly ruleType: string }
  | { readonly kind: "rule-differs"; readonly ruleType: string }
  | { readonly kind: "field-differs"; readonly field: RulesetField };

/**
 * `bypassActors` is `"hidden"` when GitHub's answer omitted the `bypass_actors` key, as it does for a token without write access to the ruleset: that field was then not compared.
 */
export type RulesetComparison = {
  readonly differences: readonly RulesetDifference[];
  readonly bypassActors: "compared" | "hidden";
};

type LiveRule = { readonly type: string; readonly raw: unknown };

function readLiveRules({
  live,
  name,
}: {
  live: unknown;
  name: string;
}): readonly LiveRule[] {
  const rules = isRecord(live) ? live.rules : undefined;
  if (!Array.isArray(rules)) {
    throw new Error(`GitHub's answer for ruleset ${name} holds no rules array`);
  }
  return rules.map((raw: unknown, index) => {
    if (!isRecord(raw) || typeof raw.type !== "string") {
      throw new Error(
        `GitHub's answer for ruleset ${name} holds an unreadable rule at rules[${index}]`,
      );
    }
    return { type: raw.type, raw };
  });
}

/**
 * Names each place the live ruleset answer departs from the versioned ruleset, reading only the keys the versioned file sets: GitHub's read-only keys and the rule parameters it adds on its own are ignored.
 * Throws when the answer holds no readable rules array: GitHub holds at most one rule of each type per ruleset.
 */
export function compareRuleset({
  versioned,
  live,
}: {
  versioned: Ruleset;
  live: unknown;
}): RulesetComparison {
  const liveRules = readLiveRules({ live, name: versioned.name });
  const differences: RulesetDifference[] = [];
  for (const rule of versioned.rules) {
    const match = liveRules.find(({ type }) => type === rule.kind);
    if (match === undefined) {
      differences.push({ kind: "rule-missing-on-github", ruleType: rule.kind });
      continue;
    }
    const parsedRule = parseRule(match.raw, "rules", "live");
    if (
      parsedRule.kind === "invalid" ||
      !isDeepStrictEqual(parsedRule.value, rule)
    ) {
      differences.push({ kind: "rule-differs", ruleType: rule.kind });
    }
  }
  for (const { type } of liveRules) {
    if (!versioned.rules.some((rule) => rule.kind === type)) {
      differences.push({ kind: "rule-only-on-github", ruleType: type });
    }
  }
  const fields = isRecord(live) ? live : {};
  const conditions = asKeyedObject(
    fields.conditions,
    "conditions",
    ["ref_name"],
    "live",
  );
  const refName =
    conditions.kind === "parsed"
      ? parseRefCondition(
          conditions.value.ref_name,
          "conditions.ref_name",
          "live",
        )
      : conditions;
  const bypassActors = asArrayOf(
    fields.bypass_actors,
    "bypass_actors",
    (item, itemPath) => parseBypassActor(item, itemPath, "live"),
  );
  const bypassActorsState = "bypass_actors" in fields ? "compared" : "hidden";
  const fieldDiffers: Record<RulesetField, boolean> = {
    target: fields.target !== versioned.target,
    enforcement: fields.enforcement !== versioned.enforcement,
    conditions:
      refName.kind === "invalid" ||
      !isDeepStrictEqual(refName.value, versioned.conditions.refName),
    bypass_actors:
      bypassActorsState === "compared" &&
      (bypassActors.kind === "invalid" ||
        !isDeepStrictEqual(bypassActors.value, versioned.bypassActors)),
  };
  for (const field of FIELDS) {
    if (fieldDiffers[field]) differences.push({ kind: "field-differs", field });
  }
  return { differences, bypassActors: bypassActorsState };
}

/** True when the live ruleset answer, minus GitHub's read-only keys, holds the versioned ruleset. Throws where compareRuleset does. */
export function sameRuleset({
  versioned,
  live,
}: {
  versioned: Ruleset;
  live: unknown;
}): boolean {
  return compareRuleset({ versioned, live }).differences.length === 0;
}

/**
 * `differing` names, in file order, each versioned setting the live answer carries with another value; `hidden` names each one the answer leaves out, as it does for a token without push access: those were not compared.
 */
export type SettingsComparison = {
  readonly differing: readonly SettingKey[];
  readonly hidden: readonly SettingKey[];
};

/** Throws when the live answer is not an object. */
export function compareSettings({
  versioned,
  live,
}: {
  versioned: RepositorySettings;
  live: unknown;
}): SettingsComparison {
  if (!isRecord(live)) {
    throw new Error("GitHub's repository answer is not an object");
  }
  const expected: Record<SettingKey, unknown> = {
    squash_merge_commit_title: versioned.squashMergeCommitTitle,
    squash_merge_commit_message: versioned.squashMergeCommitMessage,
    delete_branch_on_merge: versioned.deleteBranchOnMerge,
  };
  const hidden = SETTING_KEYS.filter((key) => !(key in live));
  const differing = SETTING_KEYS.filter(
    (key) => key in live && live[key] !== expected[key],
  );
  return { differing, hidden };
}

/** True when the live repository answer carries the versioned squash and branch-deletion settings. Throws when the answer is not an object or leaves a versioned setting out: the token that applies them sees them all. */
export function sameSettings({
  versioned,
  live,
}: {
  versioned: RepositorySettings;
  live: unknown;
}): boolean {
  const { differing, hidden } = compareSettings({ versioned, live });
  if (hidden.length > 0) {
    throw new Error(`GitHub's repository answer holds no ${hidden.join(", ")}`);
  }
  return differing.length === 0;
}
