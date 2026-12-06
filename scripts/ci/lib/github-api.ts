import type { GateContext } from "../gates/types.ts";

/** GETs a GitHub REST API path with the job's token and returns the parsed JSON body; throws an Error with the cause on any failure. */
export async function getGitHubJson(options: {
  env: GateContext["env"];
  path: `/${string}`;
}): Promise<unknown> {
  const { env, path } = options;
  const apiUrl = env.GITHUB_API_URL;
  if (apiUrl === undefined || apiUrl === "")
    throw new Error("GITHUB_API_URL is not set");
  const token = env.GITHUB_TOKEN;
  if (token === undefined || token === "")
    throw new Error("GITHUB_TOKEN is not set");

  const url = `${apiUrl.replace(/\/+$/, "")}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      },
    });
  } catch (thrown) {
    const cause = thrown instanceof Error ? thrown.message : String(thrown);
    throw new Error(`GitHub API unreachable for GET ${path}: ${cause}`);
  }
  if (!response.ok)
    throw new Error(`GitHub API answered ${response.status} for GET ${path}`);
  try {
    return await response.json();
  } catch {
    throw new Error(
      `GitHub API answered a body that is not JSON for GET ${path}`,
    );
  }
}
