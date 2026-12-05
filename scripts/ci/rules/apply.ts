import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import type { Io as GateIo } from "../gate.ts";
import {
  githubJson,
  githubJsonPages,
  type GithubTarget,
} from "../lib/github.ts";
import { isRecord } from "../lib/json.ts";
import { sameRuleset, sameSettings } from "./compare.ts";
import { parseVersionedRuleset, type Ruleset } from "./model.ts";
import {
  parseRepositorySettings,
  type RepositorySettings,
} from "./settings.ts";

type Io = Pick<GateIo, "cwd" | "env" | "stdout" | "stderr">;

type ApplyResult = "created" | "updated" | "unchanged";

type Applied =
  | {
      readonly kind: "ruleset";
      readonly name: string;
      readonly result: ApplyResult;
    }
  | { readonly kind: "settings"; readonly result: ApplyResult };

type UnversionedRuleset = { readonly id: number; readonly name: string };

type ApplyOutcome =
  | {
      readonly kind: "applied";
      readonly applied: readonly Applied[];
      readonly unversioned: readonly UnversionedRuleset[];
    }
  | { readonly kind: "stopped"; readonly cause: string };

type VersionedRuleset = { body: unknown; ruleset: Ruleset };
type VersionedSettings = { body: unknown; settings: RepositorySettings };

const DEFAULT_API_URL = "https://api.github.com";

function causeOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readTarget(env: Io["env"]): GithubTarget {
  const repository = env.GITHUB_REPOSITORY;
  if (repository === undefined || repository === "")
    throw new Error("GITHUB_REPOSITORY is empty");
  const token = env.GITHUB_TOKEN;
  if (token === undefined || token === "")
    throw new Error(
      `GITHUB_TOKEN is empty; set it to a token with admin rights on ${repository}`,
    );
  const apiUrl = env.GITHUB_API_URL;
  return {
    apiUrl: apiUrl === undefined || apiUrl === "" ? DEFAULT_API_URL : apiUrl,
    token,
    repository,
  };
}

function readJsonFile(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${path}: ${causeOf(error)}`);
  }
}

function readVersioned(root: string): {
  rulesets: readonly VersionedRuleset[];
  settings: VersionedSettings;
} {
  const directory = join(root, ".github", "rulesets");
  const files = readdirSync(directory)
    .filter((file) => file.endsWith(".json"))
    .sort();
  const rulesets = files.map((file) => {
    const path = join(directory, file);
    const body = readJsonFile(path);
    const parsed = parseVersionedRuleset({ json: body });
    if (parsed.kind === "invalid") throw new Error(`${path}: ${parsed.reason}`);
    return { body, ruleset: parsed.value };
  });
  const settingsPath = join(root, ".github", "repository-settings.json");
  const settingsBody = readJsonFile(settingsPath);
  const settings = parseRepositorySettings({ json: settingsBody });
  if (settings.kind === "invalid")
    throw new Error(`${settingsPath}: ${settings.reason}`);
  return {
    rulesets,
    settings: { body: settingsBody, settings: settings.value },
  };
}

async function applyRules({
  target,
  rulesets,
  settings,
}: {
  target: GithubTarget;
  rulesets: readonly VersionedRuleset[];
  settings: VersionedSettings;
}): Promise<ApplyOutcome> {
  try {
    const repository = await githubJson({ target, path: "" });
    if (
      !isRecord(repository) ||
      !isRecord(repository.permissions) ||
      repository.permissions.admin !== true
    )
      return {
        kind: "stopped",
        cause: `the token has no admin rights on ${target.repository}`,
      };
    const existing = await githubJsonPages({ target, path: "/rulesets" });
    const idsByName = new Map<string, number>();
    const active: UnversionedRuleset[] = [];
    for (const item of existing) {
      if (
        isRecord(item) &&
        typeof item.name === "string" &&
        typeof item.id === "number"
      ) {
        idsByName.set(item.name, item.id);
        if (item.enforcement === "active")
          active.push({ id: item.id, name: item.name });
      }
    }
    const versionedNames = new Set(rulesets.map(({ ruleset }) => ruleset.name));
    const unversioned = active.filter(({ name }) => !versionedNames.has(name));
    const applied: Applied[] = [];
    for (const { body, ruleset } of rulesets) {
      const id = idsByName.get(ruleset.name);
      if (id === undefined) {
        await githubJson({ target, path: "/rulesets", method: "POST", body });
        applied.push({
          kind: "ruleset",
          name: ruleset.name,
          result: "created",
        });
        continue;
      }
      const path = `/rulesets/${id}`;
      const live = await githubJson({ target, path });
      if (sameRuleset({ versioned: ruleset, live })) {
        applied.push({
          kind: "ruleset",
          name: ruleset.name,
          result: "unchanged",
        });
        continue;
      }
      await githubJson({ target, path, method: "PUT", body });
      applied.push({ kind: "ruleset", name: ruleset.name, result: "updated" });
    }
    if (sameSettings({ versioned: settings.settings, live: repository })) {
      applied.push({ kind: "settings", result: "unchanged" });
    } else {
      await githubJson({
        target,
        path: "",
        method: "PATCH",
        body: settings.body,
      });
      applied.push({ kind: "settings", result: "updated" });
    }
    return { kind: "applied", applied, unversioned };
  } catch (error) {
    return { kind: "stopped", cause: causeOf(error) };
  }
}

function describe(outcome: ApplyOutcome): readonly string[] {
  if (outcome.kind === "stopped")
    return [`rulesets:apply stopped: ${outcome.cause}`];
  return [
    ...outcome.applied.map((entry) =>
      entry.kind === "ruleset"
        ? `ruleset ${entry.name}: ${entry.result}`
        : `repository settings: ${entry.result}`,
    ),
    ...outcome.unversioned.map(
      ({ id, name }) =>
        `ruleset ${name} (id ${id}) is active on GitHub with no versioned file: version it under .github/rulesets/ or delete it by hand`,
    ),
  ];
}

function parseCwd(argv: readonly string[], cwd: string): string | null {
  if (argv.length === 0) return cwd;
  const [flag, dir, ...rest] = argv;
  if (flag !== "--cwd" || dir === undefined || rest.length > 0) return null;
  return resolve(cwd, dir);
}

export async function main(
  argv: readonly string[],
  io: Io,
): Promise<0 | 1 | 64> {
  const cwd = parseCwd(argv, io.cwd);
  if (cwd === null) {
    io.stderr("usage: pnpm rulesets:apply [--cwd <dir>]\n");
    return 64;
  }
  let outcome: ApplyOutcome;
  try {
    const target = readTarget(io.env);
    const { rulesets, settings } = readVersioned(cwd);
    outcome = await applyRules({ target, rulesets, settings });
  } catch (error) {
    outcome = { kind: "stopped", cause: causeOf(error) };
  }
  const text = describe(outcome)
    .map((line) => `${line}\n`)
    .join("");
  io.stdout(text);
  return outcome.kind === "stopped" ? 1 : 0;
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = await main(process.argv.slice(2), {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    cwd: process.cwd(),
    env: process.env,
  });
}
