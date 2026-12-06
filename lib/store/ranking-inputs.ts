import type postgres from "postgres";
import type { EconomyType } from "@/lib/economy/realms";
import type {
  HistoryPoint,
  IsoDay,
  ItemId,
  LeagueDay,
  LeagueRef,
} from "@/lib/economy/types";
import type {
  BaseRead,
  PivotHistory,
  RankingInputs,
} from "@/lib/store/contract";

/**
 * One row for the whole League: every item's points come aggregated per item in SQL, because one row per (item, day)
 * made the client decode the League facts and the Base points tens of thousands of times over.
 */
export async function queryRankingInputs(
  sql: postgres.Sql,
  {
    league,
    type,
    throughDay,
    base,
  }: {
    league: LeagueRef;
    type: EconomyType;
    throughDay: LeagueDay;
    base: ItemId;
  },
): Promise<RankingInputs> {
  const [row] = await sql<
    {
      pivot: ItemId | null;
      dayZero: IsoDay | null;
      lastDay: IsoDay | null;
      basePoints: HistoryPoint[];
      baseSynced: boolean;
      items: PivotHistory[];
    }[]
  >`
    with l as (
      select realm, name, core_primary, day_zero from leagues
      where realm = ${league.realm} and name = ${league.name}
    )
    select l.core_primary as pivot, to_char(l.day_zero, 'YYYY-MM-DD') as "dayZero",
      to_char(coalesce(
        (select max(m.day) from item_history m where m.realm = l.realm and m.league = l.name),
        l.day_zero
      ), 'YYYY-MM-DD') as "lastDay",
      (select coalesce(json_agg(json_build_object('day', to_char(b.day, 'YYYY-MM-DD'), 'rate', b.rate, 'volume', b.volume) order by b.day), '[]'::json)
        from item_history b
        where b.realm = l.realm and b.league = l.name and b.item_id = ${base} and b.pair = l.core_primary
          and b.day between l.day_zero and l.day_zero + ${throughDay}::int) as "basePoints",
      exists (select 1 from items bi
        where bi.realm = l.realm and bi.league = l.name and bi.item_id = ${base}
          and bi.history_synced_at is not null) as "baseSynced",
      (select coalesce(json_agg(json_build_object('itemId', p.item_id, 'name', p.name, 'image', p.image, 'points', p.points) order by p.item_id), '[]'::json)
        from (
          select i.item_id, i.name, i.image,
            json_agg(json_build_object('day', to_char(h.day, 'YYYY-MM-DD'), 'rate', h.rate, 'volume', h.volume) order by h.day) as points
          from items i
          join item_history h on h.realm = i.realm and h.league = i.league and h.item_id = i.item_id
            and h.pair = l.core_primary and h.day between l.day_zero and l.day_zero + ${throughDay}::int
          where i.realm = l.realm and i.league = l.name and i.type = ${type}
          group by i.item_id, i.name, i.image
        ) p) as items
    from l
  `;
  if (
    row === undefined ||
    row.pivot === null ||
    row.dayZero === null ||
    row.lastDay === null
  )
    return { kind: "unstarted" };
  const baseInPivot: BaseRead =
    base === row.pivot
      ? { kind: "is-pivot" }
      : row.baseSynced
        ? { kind: "rates", points: row.basePoints }
        : { kind: "unsynced" };
  return {
    kind: "read",
    dayZero: row.dayZero,
    pivot: row.pivot,
    lastDay: row.lastDay,
    base: baseInPivot,
    items: row.items,
  };
}
