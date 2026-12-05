import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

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
    const parsed = parseVersionedRuleset({ json: body });
    if (parsed.kind === "invalid") throw new Error(`${path}: ${parsed.reason}`);
    rulesets.push({ path, body, ruleset: parsed.value });
  }
  const body = await readJsonFile({ root, path: SETTINGS_PATH });
  const parsed = parseRepositorySettings({ json: body });
  if (parsed.kind === "invalid")
    throw new Error(`${SETTINGS_PATH}: ${parsed.reason}`);
  return {
    rulesets,
    settings: { path: SETTINGS_PATH, body, settings: parsed.value },
  };
}
