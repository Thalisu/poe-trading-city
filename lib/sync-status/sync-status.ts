import { createHash } from "node:crypto";
import type { Clock } from "@/lib/clock";
import type { LeagueReport, LeagueStore } from "@/lib/store/league-store";
import { syncStatusQuerySchema, type DataVersion, type Leagues } from "./contract";

export type SyncStatus = { readonly version: DataVersion; readonly leagues: Leagues };

function versionOf(reports: readonly LeagueReport[]): DataVersion {
  const pairs = reports.flatMap(({ league, lastUpdated }) =>
    lastUpdated.kind === "at" ? [[league.name, lastUpdated.at.getTime()]] : [],
  );
  return createHash("sha256").update(JSON.stringify(pairs)).digest("base64url") as DataVersion;
}

/**
 * Reads the Realm's Leagues once and mints the data version from that same snapshot. The version
 * changes exactly when the set of (League name, last update) pairs changes.
 */
export async function readSyncStatus(args: {
  reader: Pick<LeagueStore, "leagueReports">;
  clock: Pick<Clock, "now">;
  realm: SyncStatusRealm;
}): Promise<SyncStatus> {
  const reports = await args.reader.leagueReports({ realm: args.realm });
  const [first, ...rest] = reports.map(({ league, standing }) => ({ league: league.name, standing }));
  return {
    version: versionOf(reports),
    leagues: first === undefined ? { kind: "none" } : { kind: "some", leagues: [first, ...rest] },
  };
}

type SyncStatusRealm = Parameters<LeagueStore["leagueReports"]>[0]["realm"];

/** Answers a sync status poll: 400 for a malformed query, else 200 with the status, never cached. */
export async function respondSyncStatus(args: {
  request: Request;
  reader: Pick<LeagueStore, "leagueReports">;
  clock: Pick<Clock, "now">;
}): Promise<Response> {
  const { searchParams } = new URL(args.request.url);
  const query = syncStatusQuerySchema.safeParse({
    realm: searchParams.get("realm"),
    shown: searchParams.get("shown"),
  });
  if (!query.success) return Response.json({ error: "invalid query" }, { status: 400 });
  const { leagues } = await readSyncStatus({ reader: args.reader, clock: args.clock, realm: query.data.realm });
  return Response.json({ leagues }, { headers: { "cache-control": "no-store" } });
}
