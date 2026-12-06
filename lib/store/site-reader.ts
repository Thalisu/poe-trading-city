import { z } from "zod";
import type { LeagueReader } from "@/lib/store/contract";
import { connectReader } from "@/lib/store/league-reader";

let reader: LeagueReader | undefined;

/** The site's one League reader per server instance, opened on first use and never closed per request. */
export function siteReader(): LeagueReader {
  reader ??= connectReader({
    databaseUrl: z.string().min(1).parse(process.env.DATABASE_URL),
  });
  return reader;
}
