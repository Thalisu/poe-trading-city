import type postgres from "postgres";
import type { EconomyType } from "@/lib/economy/realms";
import type {
  HistoryPoint,
  ImagePath,
  IsoDay,
  ItemId,
  LeagueDay,
  LeagueRef,
  Rate,
  Volume,
} from "@/lib/economy/types";
import type { BaseRead, RankingInputs } from "@/lib/store/contract";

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
  const rows = await sql<
    {
      pivot: ItemId | null;
      dayZero: IsoDay | null;
      lastDay: IsoDay | null;
      itemId: ItemId | null;
      name: string | null;
      image: ImagePath | null;
      day: IsoDay | null;
      rate: Rate | null;
      volume: Volume | null;
      basePoints: { day: IsoDay; rate: Rate; volume: Volume }[];
      baseSynced: boolean;
    }[]
  >`
    with l as (
      select realm, name, core_primary, day_zero from leagues
      where realm = ${league.realm} and name = ${league.name}
    ),
    facts as materialized (
      select l.realm, l.name,
        (select max(m.day) from item_history m
          where m.realm = l.realm and m.league = l.name) as last_day,
        (select coalesce(json_agg(json_build_object('day', to_char(b.day, 'YYYY-MM-DD'), 'rate', b.rate, 'volume', b.volume) order by b.day), '[]'::json)
          from item_history b
          where b.realm = l.realm and b.league = l.name and b.item_id = ${base} and b.pair = l.core_primary
            and b.day between l.day_zero and l.day_zero + ${throughDay}::int) as base_points,
        exists (select 1 from items bi
          where bi.realm = l.realm and bi.league = l.name and bi.item_id = ${base}
            and bi.history_synced_at is not null) as base_synced
      from l
    )
    select l.core_primary as pivot, to_char(l.day_zero, 'YYYY-MM-DD') as "dayZero",
      to_char(coalesce(f.last_day, l.day_zero), 'YYYY-MM-DD') as "lastDay",
      i.item_id as "itemId", i.name, i.image, to_char(h.day, 'YYYY-MM-DD') as day, h.rate, h.volume,
      f.base_points as "basePoints", f.base_synced as "baseSynced"
    from l
    join facts f on f.realm = l.realm and f.name = l.name
    left join items i on i.realm = l.realm and i.league = l.name and i.type = ${type}
    left join item_history h on h.realm = i.realm and h.league = i.league and h.item_id = i.item_id
      and h.pair = l.core_primary and h.day between l.day_zero and l.day_zero + ${throughDay}::int
    order by i.item_id, h.day
  `;
  const first = rows[0];
  if (
    first === undefined ||
    first.pivot === null ||
    first.dayZero === null ||
    first.lastDay === null
  )
    return { kind: "unstarted" };
  const items = new Map<
    ItemId,
    {
      itemId: ItemId;
      name: string;
      image: ImagePath | null;
      points: HistoryPoint[];
    }
  >();
  for (const { itemId, name, image, day, rate, volume } of rows) {
    if (
      itemId === null ||
      name === null ||
      day === null ||
      rate === null ||
      volume === null
    )
      continue;
    const item = items.get(itemId) ?? { itemId, name, image, points: [] };
    item.points.push({ day, rate, volume });
    items.set(itemId, item);
  }
  const baseInPivot: BaseRead =
    base === first.pivot
      ? { kind: "is-pivot" }
      : first.baseSynced
        ? { kind: "rates", points: first.basePoints }
        : { kind: "unsynced" };
  return {
    kind: "read",
    dayZero: first.dayZero,
    pivot: first.pivot,
    lastDay: first.lastDay,
    base: baseInPivot,
    items: [...items.values()],
  };
}
