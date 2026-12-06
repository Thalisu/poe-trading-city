import postgres from "postgres";
import type { LeagueReader } from "@/lib/store/contract";
import { queryLeagueReports } from "@/lib/store/league-reports";
import { queryRankingInputs } from "@/lib/store/ranking-inputs";

/**
 * Opens a read-only view of the store for the site. `prepare: false` because the site connects
 * through Supabase's transaction-mode pooler, which does not support prepared statements.
 */
export function connectReader(args: { databaseUrl: string }): LeagueReader {
  const sql = postgres(args.databaseUrl, {
    prepare: false,
    onnotice: () => {},
  });
  return {
    leagueReports: ({ realm }) => queryLeagueReports(sql, realm),
    rankingInputs: (args) => queryRankingInputs(sql, args),
    close: () => sql.end(),
  };
}
