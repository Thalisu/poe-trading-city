import postgres from "postgres";
import type { ListedLeague, Realm } from "@/lib/economy/types";

export type LeagueStore = {
  recordListing(args: { realm: Realm; leagues: readonly ListedLeague[] }): Promise<void>;
  close(): Promise<void>;
};

export function connectStore(args: { databaseUrl: string }): LeagueStore {
  const sql = postgres(args.databaseUrl, { onnotice: () => {} });
  return {
    async recordListing({ realm, leagues }) {
      if (leagues.length === 0) return;
      const rows = leagues.map(({ name, standing }) => ({ realm, name, standing }));
      await sql`
        insert into leagues ${sql(rows, "realm", "name", "standing")}
        on conflict (realm, name) do update set standing = excluded.standing
      `;
    },
    close: () => sql.end(),
  };
}
