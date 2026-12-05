import { isRecord } from "../lib/json.ts";

const MERGE_METHODS = ["merge", "squash", "rebase"] as const;
const ENFORCEMENTS = ["active", "evaluate", "disabled"] as const;
const BYPASS_MODES = ["always", "pull_request"] as const;
const ACTOR_TYPES = [
  "RepositoryRole",
  "OrganizationAdmin",
  "Integration",
  "Team",
  "DeployKey",
] as const;
const RULE_TYPES = [
  "deletion",
  "non_fast_forward",
  "pull_request",
  "required_status_checks",
] as const;

export type MergeMethod = (typeof MERGE_METHODS)[number];
export type Enforcement = (typeof ENFORCEMENTS)[number];
export type BypassMode = (typeof BYPASS_MODES)[number];
export type ActorType = (typeof ACTOR_TYPES)[number];

export type BypassActor = {
  readonly actorId: number | null;
  readonly actorType: ActorType;
  readonly bypassMode: BypassMode;
};

export type RefCondition = {
  readonly include: readonly string[];
  readonly exclude: readonly string[];
};

export type Rule =
  | { readonly kind: "deletion" }
  | { readonly kind: "non_fast_forward" }
  | {
      readonly kind: "pull_request";
      readonly requiredApprovingReviewCount: number;
      readonly dismissStaleReviewsOnPush: boolean;
      readonly requireCodeOwnerReview: boolean;
      readonly requireLastPushApproval: boolean;
      readonly requiredReviewThreadResolution: boolean;
      readonly allowedMergeMethods: readonly MergeMethod[];
    }
  | {
      readonly kind: "required_status_checks";
      readonly strict: boolean;
      readonly contexts: readonly string[];
    };

export type Ruleset = {
  readonly name: string;
  readonly target: "branch";
  readonly enforcement: Enforcement;
  readonly conditions: { readonly refName: RefCondition };
  readonly bypassActors: readonly BypassActor[];
  readonly rules: readonly Rule[];
};

export type Parsed<T> =
  | { readonly kind: "parsed"; readonly value: T }
  | { readonly kind: "invalid"; readonly reason: string };

export const parsed = <T>(value: T): Parsed<T> => ({ kind: "parsed", value });
const invalid = (reason: string): Parsed<never> => ({
  kind: "invalid",
  reason,
});

function join(path: string, key: string): string {
  return path === "" ? key : `${path}.${key}`;
}

function asObject(
  value: unknown,
  path: string,
  subject = "ruleset",
): Parsed<Record<string, unknown>> {
  return isRecord(value)
    ? parsed(value)
    : invalid(`${path === "" ? subject : path} must be an object`);
}

/**
 * `"versioned"` rejects a key GitHub's request body does not take. `"live"` reads GitHub's answers, which carry read-only keys and any rule parameter GitHub adds later, so it reads only the keys the versioned file sets and ignores the rest.
 */
export type KeyMode = "versioned" | "live";

export function asKeyedObject(
  value: unknown,
  path: string,
  keys: readonly string[],
  mode: KeyMode,
  subject?: string,
): Parsed<Record<string, unknown>> {
  const object = asObject(value, path, subject);
  if (object.kind === "invalid") return object;
  if (mode === "versioned") {
    for (const key of Object.keys(object.value)) {
      if (!keys.includes(key)) {
        return invalid(`${join(path, key)} is not a key GitHub takes`);
      }
    }
  }
  for (const key of keys) {
    if (!(key in object.value)) return invalid(`${join(path, key)} is missing`);
  }
  return object;
}

export function asExactObject(
  value: unknown,
  path: string,
  keys: readonly string[],
  subject?: string,
): Parsed<Record<string, unknown>> {
  return asKeyedObject(value, path, keys, "versioned", subject);
}

function asString(value: unknown, path: string): Parsed<string> {
  return typeof value === "string"
    ? parsed(value)
    : invalid(`${path} must be a string`);
}

export function asBoolean(value: unknown, path: string): Parsed<boolean> {
  return typeof value === "boolean"
    ? parsed(value)
    : invalid(`${path} must be a boolean`);
}

function asInteger(value: unknown, path: string): Parsed<number> {
  return typeof value === "number" && Number.isInteger(value)
    ? parsed(value)
    : invalid(`${path} must be an integer`);
}

export function asOneOf<T extends string>(
  value: unknown,
  path: string,
  options: readonly T[],
): Parsed<T> {
  const match = options.find((option) => option === value);
  return match === undefined
    ? invalid(`${path} must be one of ${options.join(", ")}`)
    : parsed(match);
}

export function asArrayOf<T>(
  value: unknown,
  path: string,
  parseItem: (item: unknown, itemPath: string) => Parsed<T>,
): Parsed<readonly T[]> {
  if (!Array.isArray(value)) return invalid(`${path} must be an array`);
  const items: T[] = [];
  for (const [index, item] of value.entries()) {
    const result = parseItem(item, `${path}[${index}]`);
    if (result.kind === "invalid") return result;
    items.push(result.value);
  }
  return parsed(items);
}

export function parseRefCondition(
  value: unknown,
  path: string,
  mode: KeyMode,
): Parsed<RefCondition> {
  const object = asKeyedObject(value, path, ["include", "exclude"], mode);
  if (object.kind === "invalid") return object;
  const include = asArrayOf(
    object.value.include,
    join(path, "include"),
    asString,
  );
  if (include.kind === "invalid") return include;
  const exclude = asArrayOf(
    object.value.exclude,
    join(path, "exclude"),
    asString,
  );
  if (exclude.kind === "invalid") return exclude;
  return parsed({ include: include.value, exclude: exclude.value });
}

export function parseBypassActor(
  value: unknown,
  path: string,
  mode: KeyMode,
): Parsed<BypassActor> {
  const object = asKeyedObject(
    value,
    path,
    ["actor_id", "actor_type", "bypass_mode"],
    mode,
  );
  if (object.kind === "invalid") return object;
  const rawId = object.value.actor_id;
  const actorId =
    rawId === null ? parsed(null) : asInteger(rawId, join(path, "actor_id"));
  if (actorId.kind === "invalid") return actorId;
  const actorType = asOneOf(
    object.value.actor_type,
    join(path, "actor_type"),
    ACTOR_TYPES,
  );
  if (actorType.kind === "invalid") return actorType;
  const bypassMode = asOneOf(
    object.value.bypass_mode,
    join(path, "bypass_mode"),
    BYPASS_MODES,
  );
  if (bypassMode.kind === "invalid") return bypassMode;
  return parsed({
    actorId: actorId.value,
    actorType: actorType.value,
    bypassMode: bypassMode.value,
  });
}

function parsePullRequestRule(
  value: unknown,
  path: string,
  mode: KeyMode,
): Parsed<Rule> {
  const object = asKeyedObject(
    value,
    path,
    [
      "required_approving_review_count",
      "dismiss_stale_reviews_on_push",
      "require_code_owner_review",
      "require_last_push_approval",
      "required_review_thread_resolution",
      "allowed_merge_methods",
    ],
    mode,
  );
  if (object.kind === "invalid") return object;
  const at = (key: string) => join(path, key);
  const count = asInteger(
    object.value.required_approving_review_count,
    at("required_approving_review_count"),
  );
  if (count.kind === "invalid") return count;
  const dismiss = asBoolean(
    object.value.dismiss_stale_reviews_on_push,
    at("dismiss_stale_reviews_on_push"),
  );
  if (dismiss.kind === "invalid") return dismiss;
  const codeOwner = asBoolean(
    object.value.require_code_owner_review,
    at("require_code_owner_review"),
  );
  if (codeOwner.kind === "invalid") return codeOwner;
  const lastPush = asBoolean(
    object.value.require_last_push_approval,
    at("require_last_push_approval"),
  );
  if (lastPush.kind === "invalid") return lastPush;
  const threads = asBoolean(
    object.value.required_review_thread_resolution,
    at("required_review_thread_resolution"),
  );
  if (threads.kind === "invalid") return threads;
  const methods = asArrayOf(
    object.value.allowed_merge_methods,
    at("allowed_merge_methods"),
    (item, itemPath) => asOneOf(item, itemPath, MERGE_METHODS),
  );
  if (methods.kind === "invalid") return methods;
  return parsed({
    kind: "pull_request",
    requiredApprovingReviewCount: count.value,
    dismissStaleReviewsOnPush: dismiss.value,
    requireCodeOwnerReview: codeOwner.value,
    requireLastPushApproval: lastPush.value,
    requiredReviewThreadResolution: threads.value,
    allowedMergeMethods: methods.value,
  });
}

function parseStatusChecksRule(
  value: unknown,
  path: string,
  mode: KeyMode,
): Parsed<Rule> {
  const object = asKeyedObject(
    value,
    path,
    ["strict_required_status_checks_policy", "required_status_checks"],
    mode,
  );
  if (object.kind === "invalid") return object;
  const strict = asBoolean(
    object.value.strict_required_status_checks_policy,
    join(path, "strict_required_status_checks_policy"),
  );
  if (strict.kind === "invalid") return strict;
  const contexts = asArrayOf(
    object.value.required_status_checks,
    join(path, "required_status_checks"),
    (item, itemPath): Parsed<string> => {
      const check = asKeyedObject(item, itemPath, ["context"], mode);
      if (check.kind === "invalid") return check;
      return asString(check.value.context, join(itemPath, "context"));
    },
  );
  if (contexts.kind === "invalid") return contexts;
  return parsed({
    kind: "required_status_checks",
    strict: strict.value,
    contexts: contexts.value,
  });
}

export function parseRule(
  value: unknown,
  path: string,
  mode: KeyMode,
): Parsed<Rule> {
  const head = asObject(value, path);
  if (head.kind === "invalid") return head;
  const type = asOneOf(head.value.type, join(path, "type"), RULE_TYPES);
  if (type.kind === "invalid") return type;
  switch (type.value) {
    case "deletion":
    case "non_fast_forward": {
      const bare = asKeyedObject(value, path, ["type"], mode);
      return bare.kind === "invalid" ? bare : parsed({ kind: type.value });
    }
    case "pull_request": {
      const rule = asKeyedObject(value, path, ["type", "parameters"], mode);
      return rule.kind === "invalid"
        ? rule
        : parsePullRequestRule(
            rule.value.parameters,
            join(path, "parameters"),
            mode,
          );
    }
    case "required_status_checks": {
      const rule = asKeyedObject(value, path, ["type", "parameters"], mode);
      return rule.kind === "invalid"
        ? rule
        : parseStatusChecksRule(
            rule.value.parameters,
            join(path, "parameters"),
            mode,
          );
    }
    default: {
      const _exhaustive: never = type.value;
      return _exhaustive;
    }
  }
}

/**
 * Strict: a key GitHub's request body does not take, or a missing required key, is invalid, since apply would silently drop it.
 */
export function parseVersionedRuleset({
  json,
}: {
  json: unknown;
}): Parsed<Ruleset> {
  const root = asExactObject(json, "", [
    "name",
    "target",
    "enforcement",
    "conditions",
    "bypass_actors",
    "rules",
  ]);
  if (root.kind === "invalid") return root;
  const name = asString(root.value.name, "name");
  if (name.kind === "invalid") return name;
  const target = asOneOf(root.value.target, "target", ["branch"] as const);
  if (target.kind === "invalid") return target;
  const enforcement = asOneOf(
    root.value.enforcement,
    "enforcement",
    ENFORCEMENTS,
  );
  if (enforcement.kind === "invalid") return enforcement;
  const conditions = asExactObject(root.value.conditions, "conditions", [
    "ref_name",
  ]);
  if (conditions.kind === "invalid") return conditions;
  const refName = parseRefCondition(
    conditions.value.ref_name,
    "conditions.ref_name",
    "versioned",
  );
  if (refName.kind === "invalid") return refName;
  const bypassActors = asArrayOf(
    root.value.bypass_actors,
    "bypass_actors",
    (item, itemPath) => parseBypassActor(item, itemPath, "versioned"),
  );
  if (bypassActors.kind === "invalid") return bypassActors;
  const rules = asArrayOf(root.value.rules, "rules", (item, itemPath) =>
    parseRule(item, itemPath, "versioned"),
  );
  if (rules.kind === "invalid") return rules;
  return parsed({
    name: name.value,
    target: target.value,
    enforcement: enforcement.value,
    conditions: { refName: refName.value },
    bypassActors: bypassActors.value,
    rules: rules.value,
  });
}
