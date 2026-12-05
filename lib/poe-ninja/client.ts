import type { Clock } from "@/lib/clock";
import { z } from "zod";
import type { EconomyType } from "@/lib/economy/realms";
import type { DetailsId, LeagueName, Realm } from "@/lib/economy/types";
import {
  detailsSchema,
  indexStateSchema,
  overviewSchema,
  type IndexState,
  type ItemDetails,
  type Overview,
} from "@/lib/poe-ninja/schemas";

export type Fetch = (input: URL, init?: RequestInit) => Promise<Response>;

export type PoeNinjaFailure =
  | { kind: "http"; url: string; status: number }
  | { kind: "schema"; url: string; issues: readonly string[] };

export class PoeNinjaError extends Error {
  readonly failure: PoeNinjaFailure;

  constructor(failure: PoeNinjaFailure) {
    super(
      failure.kind === "http"
        ? `poe.ninja answered ${failure.status} for ${failure.url}`
        : `poe.ninja body for ${failure.url} failed validation: ${failure.issues.join("; ")}`,
    );
    this.name = "PoeNinjaError";
    this.failure = failure;
  }
}

export type PoeNinjaClient = {
  indexState(args: { realm: Realm }): Promise<IndexState>;
  overview(args: { realm: Realm; league: LeagueName; type: EconomyType }): Promise<Overview>;
  details(args: { realm: Realm; league: LeagueName; type: EconomyType; detailsId: DetailsId }): Promise<ItemDetails>;
};

export const REQUEST_INTERVAL_MS = 1000;

/**
 * Every request of one client goes through a single serial queue: a request starts once the previous
 * one has answered and at least `REQUEST_INTERVAL_MS` after the previous one started.
 */
export function createPoeNinjaClient(deps: { fetch: Fetch; clock: Clock }): PoeNinjaClient {
  let queueTail: Promise<unknown> = Promise.resolve();
  let lastStartedAt: number | undefined;

  function read<Output>(url: URL, schema: z.ZodType<Output>): Promise<Output> {
    const result = queueTail.then(() => paced(url, schema));
    queueTail = result.catch(() => undefined);
    return result;
  }

  async function paced<Output>(url: URL, schema: z.ZodType<Output>): Promise<Output> {
    if (lastStartedAt !== undefined) {
      const remaining = lastStartedAt + REQUEST_INTERVAL_MS - deps.clock.now();
      if (remaining > 0) await deps.clock.sleep(remaining);
    }
    lastStartedAt = deps.clock.now();
    const response = await deps.fetch(url);
    if (!response.ok) throw new PoeNinjaError({ kind: "http", url: url.toString(), status: response.status });
    const parsed = schema.safeParse(await response.json());
    if (!parsed.success) {
      throw new PoeNinjaError({
        kind: "schema",
        url: url.toString(),
        issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
      });
    }
    return parsed.data;
  }

  return {
    indexState: ({ realm }) => read(new URL(`https://poe.ninja/${realm}/api/data/index-state`), indexStateSchema),
    overview({ realm, league, type }) {
      const url = new URL(`https://poe.ninja/${realm}/api/economy/exchange/current/overview`);
      url.searchParams.set("league", league);
      url.searchParams.set("type", type);
      return read(url, overviewSchema);
    },
    details({ realm, league, type, detailsId }) {
      const url = new URL(`https://poe.ninja/${realm}/api/economy/exchange/current/details`);
      url.searchParams.set("league", league);
      url.searchParams.set("type", type);
      url.searchParams.set("id", detailsId);
      return read(url, detailsSchema);
    },
  };
}
