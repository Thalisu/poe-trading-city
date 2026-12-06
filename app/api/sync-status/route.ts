import { connection, type NextRequest } from "next/server";
import { systemClock } from "@/lib/clock";
import { siteReader } from "@/lib/store/site-reader";
import { respondSyncStatus } from "@/lib/sync-status/sync-status";

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  return respondSyncStatus({
    request,
    reader: siteReader(),
    clock: systemClock,
  });
}
