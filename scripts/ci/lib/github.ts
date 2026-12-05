import { strFromU8, unzipSync } from "fflate";

import type { GateContext } from "../gates/types.ts";

export type GithubTarget = {
  readonly apiUrl: string;
  readonly token: string;
  readonly repository: string;
};

/** Reads the GitHub API target from the environment; throws naming the first empty variable. */
export function readGithubTarget(env: GateContext["env"]): GithubTarget {
  const read = (
    name: "GITHUB_API_URL" | "GITHUB_TOKEN" | "GITHUB_REPOSITORY",
  ): string => {
    const value = env[name];
    if (value === undefined || value === "")
      throw new Error(`${name} is empty`);
    return value;
  };
  return {
    apiUrl: read("GITHUB_API_URL"),
    token: read("GITHUB_TOKEN"),
    repository: read("GITHUB_REPOSITORY"),
  };
}

type GithubAnswer = { readonly json: unknown; readonly link: string | null };

async function sendGithub(request: {
  target: GithubTarget;
  url: URL;
  path: string;
  method: "GET" | "POST" | "PATCH" | "PUT";
  body?: unknown;
}): Promise<GithubAnswer> {
  const { target, url, path, method, body } = request;
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${target.token}`,
      Accept: "application/vnd.github+json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(
      `GitHub API ${method} ${path} answered ${response.status}${githubMessage(text)}`,
    );
  }
  try {
    return { json: JSON.parse(text), link: response.headers.get("link") };
  } catch {
    throw new Error(
      `GitHub API ${method} ${path} answered a body that is not JSON`,
    );
  }
}

function repositoryUrl(
  target: GithubTarget,
  path: string,
  query: Readonly<Record<string, string>>,
): URL {
  const url = new URL(`${target.apiUrl}/repos/${target.repository}${path}`);
  for (const [name, value] of Object.entries(query))
    url.searchParams.set(name, value);
  return url;
}

/**
 * Sends `method` (GET by default) to `<apiUrl>/repos/<repository><path>` with the optional query
 * and JSON body, and returns the parsed JSON body of the answer.
 * Throws naming the request when the status is not 2xx or the body is not JSON.
 */
export async function githubJson(request: {
  target: GithubTarget;
  path: string;
  query?: Readonly<Record<string, string>>;
  method?: "GET" | "POST" | "PATCH" | "PUT";
  body?: unknown;
}): Promise<unknown> {
  const { target, path, query = {}, method = "GET", body } = request;
  const { json } = await sendGithub({
    target,
    url: repositoryUrl(target, path, query),
    path,
    method,
    body,
  });
  return json;
}

function nextPageUrl(link: string | null): URL | null {
  if (link === null) return null;
  for (const part of link.split(",")) {
    const match = /^\s*<([^>]*)>\s*;(.*)$/.exec(part);
    if (
      match?.[1] !== undefined &&
      /;?\s*rel="?next"?\s*(;|$)/.test(`;${match[2] ?? ""}`)
    )
      return new URL(match[1]);
  }
  return null;
}

/**
 * GETs `<apiUrl>/repos/<repository><path>` and follows the `Link` header's `rel="next"` URL until
 * there is none, returning the items of every page in order.
 * Throws naming the request when a status is not 2xx, a body is not JSON or a body is not a list.
 */
export async function githubJsonPages(request: {
  target: GithubTarget;
  path: string;
  query?: Readonly<Record<string, string>>;
}): Promise<readonly unknown[]> {
  const { target, path, query = {} } = request;
  const items: unknown[] = [];
  let url: URL | null = repositoryUrl(target, path, query);
  while (url !== null) {
    const { json, link }: GithubAnswer = await sendGithub({
      target,
      url,
      path,
      method: "GET",
    });
    if (!Array.isArray(json))
      throw new Error(
        `GitHub API GET ${path} answered a body that is not a list`,
      );
    const page: readonly unknown[] = json;
    items.push(...page);
    url = nextPageUrl(link);
  }
  return items;
}

function githubMessage(text: string): string {
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body === "object" && body !== null && "message" in body) {
      const { message } = body;
      if (typeof message === "string" && message !== "") return `: ${message}`;
    }
  } catch {
    return "";
  }
  return "";
}

/**
 * GETs a zip archive with the bearer token and returns the text of its `entry`.
 * Throws naming `url` when the status is not 2xx or the bytes are not a readable zip,
 * and naming `url` and `entry` when the entry is absent.
 */
export async function githubArchiveEntry(request: {
  target: GithubTarget;
  url: string;
  entry: string;
}): Promise<string> {
  const { target, url, entry } = request;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${target.token}` },
  });
  if (!response.ok)
    throw new Error(`GitHub API GET ${url} answered ${response.status}`);
  let files: ReturnType<typeof unzipSync>;
  try {
    files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    throw new Error(
      `GitHub API GET ${url} answered bytes that are not a readable zip: ${cause}`,
    );
  }
  const bytes = files[entry];
  if (bytes === undefined) throw new Error(`${url} has no entry ${entry}`);
  return strFromU8(bytes);
}
