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

export function createPoeNinjaClient(deps: { fetch: Fetch; clock: Clock }): PoeNinjaClient {
  async function read<Output>(url: URL, schema: z.ZodType<Output>): Promise<Output> {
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
