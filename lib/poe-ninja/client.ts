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
  | { kind: "schema"; url: string; issues: readonly string[] }
  | { readonly kind: "exhausted"; readonly url: string; readonly status: number; readonly attempts: number };

function failureMessage(failure: PoeNinjaFailure): string {
  switch (failure.kind) {
    case "http":
      return `poe.ninja answered ${failure.status} for ${failure.url}`;
    case "schema":
      return `poe.ninja body for ${failure.url} failed validation: ${failure.issues.join("; ")}`;
    case "exhausted":
      return `poe.ninja still answered ${failure.status} for ${failure.url} after ${failure.attempts} attempts`;
    default: {
      const _exhaustive: never = failure;
      return _exhaustive;
    }
  }
}

export class PoeNinjaError extends Error {
  readonly failure: PoeNinjaFailure;

  constructor(failure: PoeNinjaFailure) {
    super(failureMessage(failure));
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

export const BACKOFF = { initialDelayMs: 2_000, maxDelayMs: 300_000, maxAttempts: 6 } as const;

function isRetryable(status: number): boolean {
  return status === 429 || status >= 500;
}

function retryAfterMs(header: string | null, attemptStartedAt: number): number | undefined {
  const value = header?.trim();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - attemptStartedAt);
}

/**
 * Every request of one client goes through a single serial queue: a request starts once the previous
 * one has answered and at least `REQUEST_INTERVAL_MS` after the previous one started. A 429 or 5xx
 * answer is retried on the same turn of the queue after waits that start at `BACKOFF.initialDelayMs`
 * and double each time, or at the wait a `Retry-After` header names (delta-seconds or HTTP-date) when the
 * answer carries a valid one; the wait replaces the pacing gap. It throws an `exhausted` `PoeNinjaError`
 * after `BACKOFF.maxAttempts` attempts or once a wait would exceed `BACKOFF.maxDelayMs`.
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
    let gapMs = REQUEST_INTERVAL_MS;
    let response: Response;
    for (let attempt = 1; ; attempt++) {
      if (lastStartedAt !== undefined) {
        const remaining = lastStartedAt + gapMs - deps.clock.now();
        if (remaining > 0) await deps.clock.sleep(remaining);
      }
      lastStartedAt = deps.clock.now();
      response = await deps.fetch(url);
      if (response.ok) break;
      if (!isRetryable(response.status)) {
        throw new PoeNinjaError({ kind: "http", url: url.toString(), status: response.status });
      }
      gapMs =
        retryAfterMs(response.headers.get("Retry-After"), lastStartedAt) ??
        BACKOFF.initialDelayMs * 2 ** (attempt - 1);
      if (attempt >= BACKOFF.maxAttempts || gapMs > BACKOFF.maxDelayMs) {
        throw new PoeNinjaError({ kind: "exhausted", url: url.toString(), status: response.status, attempts: attempt });
      }
    }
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
