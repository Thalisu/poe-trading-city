import { isDeepStrictEqual } from "node:util";

import { isRecord } from "../lib/json.ts";
import { parseVersionedRuleset, type Ruleset } from "./model.ts";
import type { RepositorySettings } from "./settings.ts";

const READ_ONLY_KEYS: readonly string[] = [
  "id",
  "source",
  "source_type",
  "node_id",
  "_links",
  "created_at",
  "updated_at",
  "current_user_can_bypass",
];

/** True when the live ruleset answer, minus GitHub's read-only keys, parses to the versioned ruleset. */
export function sameRuleset({
  versioned,
  live,
}: {
  versioned: Ruleset;
  live: unknown;
}): boolean {
  if (!isRecord(live)) return false;
  const writable = Object.fromEntries(
    Object.entries(live).filter(([key]) => !READ_ONLY_KEYS.includes(key)),
  );
  const parsed = parseVersionedRuleset({ json: writable });
  return parsed.kind === "parsed" && isDeepStrictEqual(parsed.value, versioned);
}

/** True when the live repository answer carries the versioned squash and branch-deletion settings. */
export function sameSettings({
  versioned,
  live,
}: {
  versioned: RepositorySettings;
  live: unknown;
}): boolean {
  return (
    isRecord(live) &&
    live.squash_merge_commit_title === versioned.squashMergeCommitTitle &&
    live.squash_merge_commit_message === versioned.squashMergeCommitMessage &&
    live.delete_branch_on_merge === versioned.deleteBranchOnMerge
  );
}
