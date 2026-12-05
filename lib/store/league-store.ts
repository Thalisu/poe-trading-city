import postgres from "postgres";
import type { CorePair, IsoDay, LeagueRef, ListedLeague, Realm } from "@/lib/economy/types";

export type LeagueStore = {
  recordListing(args: { realm: Realm; leagues: readonly ListedLeague[] }): Promise<void>;
  recordDayZero(args: { league: LeagueRef; corePair: CorePair; dayZero: IsoDay }): Promise<void>;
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
    async recordDayZero({ league, corePair, dayZero }) {
      await sql`
        update leagues
        set core_primary = ${corePair.primary}, core_secondary = ${corePair.secondary}, day_zero = ${dayZero}
        where realm = ${league.realm} and name = ${league.name}
      `;
    },
    close: () => sql.end(),
  };
}
