import postgres from "postgres";
import type { EconomyType } from "@/lib/economy/realms";
import type {
  CorePair,
  IsoDay,
  ItemId,
  LeagueRef,
  ListedLeague,
  OverviewItem,
  PairHistory,
  Realm,
} from "@/lib/economy/types";

export type LeagueStore = {
  recordListing(args: { realm: Realm; leagues: readonly ListedLeague[] }): Promise<void>;
  recordDayZero(args: { league: LeagueRef; corePair: CorePair; dayZero: IsoDay }): Promise<void>;
  upsertItems(args: { league: LeagueRef; type: EconomyType; items: readonly OverviewItem[] }): Promise<void>;
  upsertItemHistory(args: { league: LeagueRef; itemId: ItemId; pairs: readonly PairHistory[] }): Promise<void>;
  close(): Promise<void>;
};

export function connectStore(args: { databaseUrl: string }): LeagueStore {
  const sql = postgres(args.databaseUrl, { onnotice: () => {} });
  return {
    async recordListing({ realm, leagues }) {
      const rows = leagues.map(({ name, standing }) => ({ realm, name, standing }));
      const names = leagues.map(({ name }) => name);
      await sql.begin(async (tx) => {
        if (rows.length > 0) {
          await tx`
            insert into leagues ${tx(rows, "realm", "name", "standing")}
            on conflict (realm, name) do update set standing = excluded.standing
          `;
        }
        await tx`
          update leagues set standing = 'ended'
          where realm = ${realm} and name <> all(${names}::text[])
        `;
      });
    },
    async recordDayZero({ league, corePair, dayZero }) {
      await sql`
        update leagues
        set core_primary = ${corePair.primary}, core_secondary = ${corePair.secondary}, day_zero = ${dayZero}
        where realm = ${league.realm} and name = ${league.name}
      `;
    },
    async upsertItems({ league, type, items }) {
      if (items.length === 0) return;
      const rows = items.map(({ itemId, detailsId, name }) => ({
        realm: league.realm,
        league: league.name,
        item_id: itemId,
        details_id: detailsId,
        type,
        name,
      }));
      await sql`
        insert into items ${sql(rows, "realm", "league", "item_id", "details_id", "type", "name")}
        on conflict (realm, league, item_id) do update
        set details_id = excluded.details_id, type = excluded.type, name = excluded.name
      `;
    },
    async upsertItemHistory({ league, itemId, pairs }) {
      const points = pairs.flatMap(({ pair, points }) => points.map((point) => ({ pair, ...point })));
      if (points.length === 0) return;
      await sql`
        insert into item_history (realm, league, item_id, pair, day, rate, volume)
        select ${league.realm}, ${league.name}, ${itemId}, pair, day, rate, volume
        from unnest(
          ${points.map((point) => point.pair)}::text[],
          ${points.map((point) => point.day)}::date[],
          ${points.map((point) => point.rate)}::float8[],
          ${points.map((point) => point.volume)}::float8[]
        ) as t(pair, day, rate, volume)
        on conflict (realm, league, item_id, pair, day) do update
        set rate = excluded.rate, volume = excluded.volume
      `;
    },
    close: () => sql.end(),
  };
}
