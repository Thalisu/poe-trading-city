import type { PoeNinjaScenario, Realm } from "@/test/factories/poe-ninja";
import type { FakeClock } from "@/test/mocks/clock";

export type ServedRequest = { url: string; startedAt: number };

export type FakePoeNinja = {
  fetch: (input: URL, init?: RequestInit) => Promise<Response>;
  /** Every request received, in arrival order, with the clock time it started; unknown URLs included. */
  requests: ServedRequest[];
};

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function notFound(): Response {
  return new Response("Not Found", { status: 404 });
}

/**
 * Stands in for poe.ninja's HTTP API, answering from `scenario` by URL.
 * Any URL the scenario does not cover answers 404 so a stray request shows.
 */
export function fakePoeNinjaFetch(args: { scenario: PoeNinjaScenario; clock: FakeClock }): FakePoeNinja {
  const requests: ServedRequest[] = [];

  const fetch = async (input: URL): Promise<Response> => {
    const url = new URL(input.toString());
    requests.push({ url: url.toString(), startedAt: args.clock.now() });

    if (url.origin !== "https://poe.ninja") return notFound();
    const match = /^\/(poe1|poe2)\/api\/(.+)$/.exec(url.pathname);
    if (!match) return notFound();
    const realm = args.scenario[match[1] as Realm];
    if (!realm) return notFound();
    const route = match[2];

    if (route === "data/index-state") return json(realm.indexState);

    const league = url.searchParams.get("league");
    const type = url.searchParams.get("type");
    const economy = league !== null && type !== null ? realm.economies[league]?.[type] : undefined;
    if (!economy) return notFound();

    if (route === "economy/exchange/current/overview") return json(economy.overview);
    if (route === "economy/exchange/current/details") {
      const details = economy.details[url.searchParams.get("id") ?? ""];
      return details ? json(details) : notFound();
    }
    return notFound();
  };

  return { fetch, requests };
}
