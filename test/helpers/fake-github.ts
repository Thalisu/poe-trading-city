import { createServer } from "node:http";
import { onTestFinished } from "vitest";

export type FakeGitHubRoutes = Record<`GET /${string}`, unknown>;

export type FakeGitHub = {
  /** The variables a gate reads to reach the GitHub REST API: point `GITHUB_API_URL` at this server. */
  env: { GITHUB_API_URL: string; GITHUB_TOKEN: string };
};

/**
 * Starts a local stand-in for the GitHub REST API on an ephemeral port, closed when the current test finishes.
 * Each route, keyed `"GET <pathname>"`, answers 200 with its value as JSON; any other request answers 404, and a request
 * without `Authorization: Bearer <env.GITHUB_TOKEN>` answers 401, as the real API does for a private repository.
 */
export const startFakeGitHub = async (
  routes: FakeGitHubRoutes,
): Promise<FakeGitHub> => {
  const answers = new Map<string, unknown>(Object.entries(routes));
  const token = "fake-github-token";
  const server = createServer((request, response) => {
    if (request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ message: "Requires authentication" }));
      return;
    }
    const { pathname } = new URL(
      request.url ?? "/",
      "http://fake-github.invalid",
    );
    const key = `${request.method} ${pathname}`;
    const found = answers.has(key);
    response.writeHead(found ? 200 : 404, {
      "content-type": "application/json",
    });
    response.end(
      JSON.stringify(found ? answers.get(key) : { message: "Not Found" }),
    );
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
    throw new Error("fake GitHub server has no TCP port");
  const { port } = address;
  return {
    env: { GITHUB_API_URL: `http://127.0.0.1:${port}`, GITHUB_TOKEN: token },
  };
};
