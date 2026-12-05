import { createServer } from "node:http";
import { onTestFinished } from "vitest";

/** JSON bodies keyed `"GET <pathname>"`, each answered 200. */
export type FakeGitHubRoutes = Record<`GET /${string}`, unknown> & {
  routes?: never;
};

/** A canned answer: a JSON body, or raw bytes (an artifact zip) served as `application/octet-stream` by default. */
export type FakeGitHubResponse =
  | { status?: number; json: unknown }
  | { status?: number; bytes: Uint8Array; contentType?: string };

export type FakeGitHubOptions = {
  repository?: string;
  workflowFile?: string;
  branch?: string;
  routes:
    | Record<string, FakeGitHubResponse>
    | ((url: string) => Record<string, FakeGitHubResponse>);
};

/** A request the server received, its body parsed as JSON when it is JSON and kept as text otherwise. */
export type FakeGitHubRequest = {
  method: string;
  pathname: string;
  body: unknown;
};

export type FakeGitHub = {
  url: string;
  /** Every request received so far, in arrival order, including those answered 401 or 404. */
  requests: readonly FakeGitHubRequest[];
  /** The `GITHUB_*` variables a gate reads, pointing at this server; hand them to `runGateCli({ env })`. */
  env: {
    GITHUB_API_URL: string;
    GITHUB_TOKEN: string;
    GITHUB_REPOSITORY: string;
    GITHUB_WORKFLOW_REF: string;
  };
};

const parseBody = (text: string): unknown => {
  if (text === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const isOptions = (
  input: FakeGitHubRoutes | FakeGitHubOptions,
): input is FakeGitHubOptions => input.routes !== undefined;

const asResponses = (
  routes: FakeGitHubRoutes,
): Record<string, FakeGitHubResponse> =>
  Object.fromEntries(
    Object.entries(routes).map(([key, json]) => [key, { json }]),
  );

/**
 * Starts a fake GitHub REST API on 127.0.0.1 and closes it when the current test finishes. Routes are keyed
 * `"<METHOD> <pathname>"` (the query string is ignored; the shorthand form takes `GET` routes only); any other request answers 404, and a request without
 * `Authorization: Bearer <env.GITHUB_TOKEN>` answers 401, as the real API does for a private repository.
 * Pass the routes alone as JSON bodies answered 200, or `{ routes }` with a status or raw bytes per answer. The
 * workflow the gate runs in is `.github/workflows/<workflowFile>` of `repository`, on `refs/heads/<branch>`. Pass
 * `routes` as a function of the server's URL when an answer must link back to the server (an artifact's
 * `archive_download_url`). Every request received is kept in `requests`, so a test can read what a gate sent.
 */
export async function startFakeGitHub(
  input: FakeGitHubRoutes | FakeGitHubOptions,
): Promise<FakeGitHub> {
  const {
    repository = "acme/trading-city",
    workflowFile = "ci.yml",
    branch = "feature",
    routes: routesOrBuilder,
  }: FakeGitHubOptions = isOptions(input)
    ? input
    : { routes: asResponses(input) };
  const token = "fake-github-token";
  let routes: Record<string, FakeGitHubResponse> = {};
  const requests: FakeGitHubRequest[] = [];
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    let text = "";
    for await (const chunk of request) text += chunk;
    requests.push({
      method: request.method ?? "GET",
      pathname,
      body: parseBody(text),
    });
    if (request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ message: "Requires authentication" }));
      return;
    }
    const route = routes[`${request.method} ${pathname}`];
    if (route === undefined) {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ message: "Not Found" }));
      return;
    }
    if ("json" in route) {
      response.writeHead(route.status ?? 200, {
        "content-type": "application/json",
      });
      response.end(JSON.stringify(route.json));
      return;
    }
    response.writeHead(route.status ?? 200, {
      "content-type": route.contentType ?? "application/octet-stream",
    });
    response.end(route.bytes);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  const address = server.address();
  if (address === null || typeof address === "string")
    throw new Error("fake GitHub is not on a TCP port");
  const url = `http://127.0.0.1:${address.port}`;
  routes =
    typeof routesOrBuilder === "function"
      ? routesOrBuilder(url)
      : routesOrBuilder;
  return {
    url,
    requests,
    env: {
      GITHUB_API_URL: url,
      GITHUB_TOKEN: token,
      GITHUB_REPOSITORY: repository,
      GITHUB_WORKFLOW_REF: `${repository}/.github/workflows/${workflowFile}@refs/heads/${branch}`,
    },
  };
}
