import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { githubJson, type GithubTarget } from "../lib/github.ts";
import { parseVersionedRuleset, type Ruleset } from "./model.ts";
import {
  parseRepositorySettings,
  type RepositorySettings,
} from "./settings.ts";

export type VersionedRuleset = {
  readonly path: string;
  readonly body: unknown;
  readonly ruleset: Ruleset;
};

export type VersionedSettings = {
  readonly path: string;
  readonly body: unknown;
  readonly settings: RepositorySettings;
};

export type VersionedRules = {
  readonly rulesets: readonly VersionedRuleset[];
  readonly settings: VersionedSettings;
};

/** The versioned files of a base ref: parsed, or `unversioned` when the ref holds none. */
export type BaseRules =
  | {
      readonly kind: "versioned";
      readonly ref: string;
      readonly rules: VersionedRules;
    }
  | { readonly kind: "unversioned"; readonly ref: string };

const RULESETS_DIRECTORY = ".github/rulesets";
const SETTINGS_PATH = ".github/repository-settings.json";

function causeOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readJsonFile({
  root,
  path,
}: {
  root: string;
  path: string;
}): Promise<unknown> {
  try {
    return JSON.parse(await readFile(join(root, path), "utf8"));
  } catch (error) {
    throw new Error(`${path}: ${causeOf(error)}`, { cause: error });
  }
}

function parseRulesetFile({
  path,
  body,
}: {
  path: string;
  body: unknown;
}): VersionedRuleset {
  const parsed = parseVersionedRuleset({ json: body });
  if (parsed.kind === "invalid") throw new Error(`${path}: ${parsed.reason}`);
  return { path, body, ruleset: parsed.value };
}

function parseSettingsFile({ body }: { body: unknown }): VersionedSettings {
  const parsed = parseRepositorySettings({ json: body });
  if (parsed.kind === "invalid")
    throw new Error(`${SETTINGS_PATH}: ${parsed.reason}`);
  return { path: SETTINGS_PATH, body, settings: parsed.value };
}

/** Reads and parses the versioned rulesets and repository settings under `root`; throws `<path>: <cause>` on a missing, non-JSON or invalid file. */
export async function readVersionedRules({
  root,
}: {
  root: string;
}): Promise<VersionedRules> {
  const files = (await readdir(join(root, RULESETS_DIRECTORY)))
    .filter((file) => file.endsWith(".json"))
    .sort();
  const rulesets: VersionedRuleset[] = [];
  for (const file of files) {
    const path = `${RULESETS_DIRECTORY}/${file}`;
    const body = await readJsonFile({ root, path });
    rulesets.push(parseRulesetFile({ path, body }));
  }
  const body = await readJsonFile({ root, path: SETTINGS_PATH });
  return { rulesets, settings: parseSettingsFile({ body }) };
}

type TreeBlob = { readonly path: string; readonly sha: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRulesetPath(path: string): boolean {
  return (
    path.startsWith(`${RULESETS_DIRECTORY}/`) &&
    path.endsWith(".json") &&
    !path.slice(RULESETS_DIRECTORY.length + 1).includes("/")
  );
}

function versionedBlobsOf({
  answer,
  ref,
}: {
  answer: unknown;
  ref: string;
}): readonly TreeBlob[] {
  if (!isRecord(answer) || !Array.isArray(answer["tree"]))
    throw new Error(`the tree of ${ref} came back without a tree list`);
  if (answer["truncated"] === true)
    throw new Error(`the tree of ${ref} came back truncated`);
  const entries: readonly unknown[] = answer["tree"];
  const blobs: TreeBlob[] = [];
  for (const entry of entries) {
    if (!isRecord(entry) || entry["type"] !== "blob") continue;
    const { path, sha } = entry;
    if (typeof path !== "string" || typeof sha !== "string") continue;
    if (path === SETTINGS_PATH || isRulesetPath(path))
      blobs.push({ path, sha });
  }
  return blobs;
}

async function readBlobJson({
  target,
  blob,
}: {
  target: GithubTarget;
  blob: TreeBlob;
}): Promise<unknown> {
  const answer = await githubJson({
    target,
    path: `/git/blobs/${encodeURIComponent(blob.sha)}`,
  });
  if (
    !isRecord(answer) ||
    answer["encoding"] !== "base64" ||
    typeof answer["content"] !== "string"
  )
    throw new Error(`${blob.path}: the blob answer is not base64 content`);
  try {
    return JSON.parse(
      Buffer.from(answer["content"].replaceAll("\n", ""), "base64").toString(
        "utf8",
      ),
    );
  } catch (error) {
    throw new Error(`${blob.path}: ${causeOf(error)}`, { cause: error });
  }
}

/** Reads the versioned rulesets and repository settings of `ref` through GitHub's Git Data API; throws on a truncated or partial tree or a malformed file. */
export async function fetchVersionedRules({
  target,
  ref,
}: {
  target: GithubTarget;
  ref: string;
}): Promise<BaseRules> {
  const answer = await githubJson({
    target,
    path: `/git/trees/${encodeURIComponent(ref)}`,
    query: { recursive: "1" },
  });
  const blobs = versionedBlobsOf({ answer, ref });
  const settingsBlob = blobs.find(({ path }) => path === SETTINGS_PATH);
  const rulesetBlobs = blobs
    .filter(({ path }) => path !== SETTINGS_PATH)
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (settingsBlob === undefined && rulesetBlobs.length === 0)
    return { kind: "unversioned", ref };
  if (settingsBlob === undefined)
    throw new Error(`${ref} holds ruleset files without ${SETTINGS_PATH}`);
  if (rulesetBlobs.length === 0)
    throw new Error(`${ref} holds ${SETTINGS_PATH} without any ruleset file`);
  const rulesets: VersionedRuleset[] = [];
  for (const blob of rulesetBlobs)
    rulesets.push(
      parseRulesetFile({
        path: blob.path,
        body: await readBlobJson({ target, blob }),
      }),
    );
  const settings = parseSettingsFile({
    body: await readBlobJson({ target, blob: settingsBlob }),
  });
  return { kind: "versioned", ref, rules: { rulesets, settings } };
}
