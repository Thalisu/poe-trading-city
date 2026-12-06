import {
  asBoolean,
  asExactObject,
  asOneOf,
  parsed,
  type Parsed,
} from "./model.ts";

const SQUASH_TITLES = ["PR_TITLE", "COMMIT_OR_PR_TITLE"] as const;
const SQUASH_MESSAGES = ["PR_BODY", "COMMIT_MESSAGES", "BLANK"] as const;

/** The snake_case keys of .github/repository-settings.json, as GitHub's repository answer names them. */
export type SettingKey =
  | "squash_merge_commit_title"
  | "squash_merge_commit_message"
  | "delete_branch_on_merge";

export type RepositorySettings = {
  readonly squashMergeCommitTitle: (typeof SQUASH_TITLES)[number];
  readonly squashMergeCommitMessage: (typeof SQUASH_MESSAGES)[number];
  readonly deleteBranchOnMerge: boolean;
};

/** Validates the versioned repository settings file into its domain type. */
export function parseRepositorySettings({
  json,
}: {
  json: unknown;
}): Parsed<RepositorySettings> {
  const root = asExactObject(
    json,
    "",
    [
      "squash_merge_commit_title",
      "squash_merge_commit_message",
      "delete_branch_on_merge",
    ],
    "repository settings",
  );
  if (root.kind === "invalid") return root;
  const title = asOneOf(
    root.value.squash_merge_commit_title,
    "squash_merge_commit_title",
    SQUASH_TITLES,
  );
  if (title.kind === "invalid") return title;
  const message = asOneOf(
    root.value.squash_merge_commit_message,
    "squash_merge_commit_message",
    SQUASH_MESSAGES,
  );
  if (message.kind === "invalid") return message;
  const deleteBranch = asBoolean(
    root.value.delete_branch_on_merge,
    "delete_branch_on_merge",
  );
  if (deleteBranch.kind === "invalid") return deleteBranch;
  return parsed({
    squashMergeCommitTitle: title.value,
    squashMergeCommitMessage: message.value,
    deleteBranchOnMerge: deleteBranch.value,
  });
}
