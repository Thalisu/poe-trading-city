import { strFromU8, unzipSync } from "fflate";

import type { GateContext } from "../gates/types.ts";

export type GithubTarget = {
  readonly apiUrl: string;
  readonly token: string;
  readonly repository: string;
};

/** Reads the GitHub API target from the environment; throws naming the first empty variable. */
export function readGithubTarget(env: GateContext["env"]): GithubTarget {
  const read = (name: "GITHUB_API_URL" | "GITHUB_TOKEN" | "GITHUB_REPOSITORY"): string => {
    const value = env[name];
    if (value === undefined || value === "") throw new Error(`${name} is empty`);
    return value;
  };
  return {
    apiUrl: read("GITHUB_API_URL"),
    token: read("GITHUB_TOKEN"),
    repository: read("GITHUB_REPOSITORY"),
  };
}

/** GETs `<apiUrl>/repos/<repository><path>` with the query and returns the parsed JSON body. */
export async function githubJson(request: {
  target: GithubTarget;
  path: string;
  query: Readonly<Record<string, string>>;
}): Promise<unknown> {
  const { target, path, query } = request;
  const url = new URL(`${target.apiUrl}/repos/${target.repository}${path}`);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${target.token}`,
      Accept: "application/vnd.github+json",
    },
  });
  return response.json();
}

/** GETs a zip archive with the bearer token and returns the text of its `entry`; throws naming `url` and `entry` when absent. */
export async function githubArchiveEntry(request: {
  target: GithubTarget;
  url: string;
  entry: string;
}): Promise<string> {
  const { target, url, entry } = request;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${target.token}` } });
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  const bytes = files[entry];
  if (bytes === undefined) throw new Error(`${url} has no entry ${entry}`);
  return strFromU8(bytes);
}
