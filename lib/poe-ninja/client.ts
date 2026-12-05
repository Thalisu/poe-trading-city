import type { Clock } from "@/lib/clock";
import type { Realm } from "@/lib/economy/types";
import { indexStateSchema, type IndexState } from "@/lib/poe-ninja/schemas";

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
};

export function createPoeNinjaClient(deps: { fetch: Fetch; clock: Clock }): PoeNinjaClient {
  return {
    async indexState({ realm }) {
      const url = new URL(`https://poe.ninja/${realm}/api/data/index-state`);
      const response = await deps.fetch(url);
      if (!response.ok) throw new PoeNinjaError({ kind: "http", url: url.toString(), status: response.status });
      const parsed = indexStateSchema.safeParse(await response.json());
      if (!parsed.success) {
        throw new PoeNinjaError({
          kind: "schema",
          url: url.toString(),
          issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
        });
      }
      return parsed.data;
    },
  };
}
