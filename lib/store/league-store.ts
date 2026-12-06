import postgres from "postgres";
import type { BaseInPivot } from "@/lib/economy/conversion";
import { REALM_TYPES, type EconomyType } from "@/lib/economy/realms";
import { leagueDay } from "@/lib/economy/types";
import type {
  CorePair,
  DetailsId,
  ImagePath,
  HistoryPoint,
  IsoDay,
  ItemId,
  LeagueStart,
  LeagueName,
  LeagueRef,
  LeagueDay,
  LeagueStanding,
  ListedLeague,
  Rate,
  Realm,
  Volume,
} from "@/lib/economy/types";
import type { Conditional, Etag } from "@/lib/poe-ninja/client";
import type { ItemDetails, Overview } from "@/lib/poe-ninja/schemas";

/** A pass walks every type of a League once; a refresh is a new pass. */
export type LeaguePass =
  | { readonly kind: "unstarted" }
  | { readonly kind: "running"; readonly startedAt: Date }
  | {
      readonly kind: "complete";
      readonly startedAt: Date;
      readonly completedAt: Date;
    };

export type LeagueSyncState = {
  readonly league: LeagueRef;
  readonly standing: LeagueStanding;
  readonly pass: LeaguePass;
  readonly start: LeagueStart;
};

export type LeagueProgress = {
  readonly league: LeagueRef;
  readonly standing: LeagueStanding;
  readonly items: { readonly synced: number; readonly found: number };
  readonly lastUpdated:
    { readonly kind: "never" } | { readonly kind: "at"; readonly at: Date };
};

/** A League's progress and its start, as one read of the League's row. */
export type LeagueReport = LeagueProgress &
  Pick<LeagueSyncState, "start"> & {
    /** League days from Day 0 to the latest day the store holds for the League, any item; 0 when Day 0 is unknown or nothing is held. */
    readonly lastLeagueDay: LeagueDay;
  };

export type TypeCursor =
  | { readonly kind: "unread"; readonly overviewEtag: Etag | null }
  | { readonly kind: "items"; readonly pending: readonly PendingItem[] }
  | { readonly kind: "complete" };

export type PendingItem = {
  readonly itemId: ItemId;
  readonly detailsId: DetailsId;
  readonly etag: Etag | null;
};

/** One item of the type with history in the League, its points against the Pivot currency only. */
export type PivotHistory = {
  readonly itemId: ItemId;
  readonly name: string;
  /** The item's image on poe.ninja's host; null for an item stored before the store kept images, until its next overview. */
  readonly image: ImagePath | null;
  /** Days from Day 0 through Day 0 + throughDay, ascending. */
  readonly points: readonly HistoryPoint[];
};

/**
 * The Base currency as the store holds it in one League; `unsynced` when the Base item's history
 * has not been synced in that League (`items.history_synced_at` null or the item absent).
 */
export type BaseRead = BaseInPivot | { readonly kind: "unsynced" };

export type RankingInputs =
  | { readonly kind: "unstarted" }
  | {
      readonly kind: "read";
      readonly dayZero: IsoDay;
      readonly pivot: ItemId;
      /** The latest day the store holds for the League, any item; Day 0 when it holds none. */
      readonly lastDay: IsoDay;
      readonly base: BaseRead;
      /** The type's items with at least one point; empty when none are synced. */
      readonly items: readonly PivotHistory[];
    };

/**
 * Every `record*` method that takes an answer stores the answer's rows and its etag in one transaction,
 * so a stored etag always stands for rows that are stored; an `unchanged` answer writes nothing.
 */
export type LeagueStore = {
  listingEtag(args: { realm: Realm }): Promise<Etag | null>;
  recordListing(args: {
    realm: Realm;
    leagues: readonly ListedLeague[];
    etag: Etag | null;
  }): Promise<void>;
  leagueStates(args: { realm: Realm }): Promise<readonly LeagueSyncState[]>;
  /**
   * Per League of the Realm, the listed items with history captured out of the listed items found,
   * and when its data last changed.
   */
  leagueProgress(args: { realm: Realm }): Promise<readonly LeagueProgress[]>;
  /** Per League of the Realm, ordered by name: its progress and its start, read in one statement. */
  leagueReports(args: { realm: Realm }): Promise<readonly LeagueReport[]>;
  /** For one League, in one statement: Day 0, the Pivot currency, the type's items with their points against the Pivot and the Base currency's own points against the Pivot, from Day 0 through Day 0 + throughDay. */
  rankingInputs(args: {
    league: LeagueRef;
    type: EconomyType;
    throughDay: LeagueDay;
    base: ItemId;
  }): Promise<RankingInputs>;
  recordDayZero(args: {
    league: LeagueRef;
    corePair: CorePair;
    dayZero: IsoDay;
  }): Promise<void>;
  beginPass(args: { league: LeagueRef; at: Date }): Promise<void>;
  typeCursor(args: {
    league: LeagueRef;
    type: EconomyType;
  }): Promise<TypeCursor>;
  recordOverview(args: {
    league: LeagueRef;
    type: EconomyType;
    answer: Conditional<Overview>;
  }): Promise<void>;
  recordItem(args: {
    league: LeagueRef;
    type: EconomyType;
    itemId: ItemId;
    answer: Conditional<ItemDetails>;
    at: Date;
  }): Promise<void>;
  completeType(args: { league: LeagueRef; type: EconomyType }): Promise<void>;
  completePass(args: { league: LeagueRef; at: Date }): Promise<void>;
  close(): Promise<void>;
};

/** The narrowed view a progress reader, such as a route handler, takes. */
export type LeagueProgressReader = Pick<
  LeagueStore,
  "leagueProgress" | "close"
>;

/** The narrowed view the site takes: it reads League reports and ranking inputs and never writes. */
export type LeagueReader = Pick<
  LeagueStore,
  "leagueReports" | "rankingInputs" | "close"
>;

function startOf(
  corePrimary: ItemId | null,
  coreSecondary: ItemId | null,
  dayZero: IsoDay | null,
): LeagueStart {
  if (corePrimary === null || coreSecondary === null) return { kind: "unread" };
  const corePair = { primary: corePrimary, secondary: coreSecondary };
  if (dayZero === null) return { kind: "awaiting-day-zero", corePair };
  return { kind: "known", corePair, dayZero };
}

function passOf(startedAt: Date | null, completedAt: Date | null): LeaguePass {
  if (startedAt === null) return { kind: "unstarted" };
  if (completedAt === null) return { kind: "running", startedAt };
  return { kind: "complete", startedAt, completedAt };
}

async function queryLeagueReports(
  sql: postgres.Sql,
  realm: Realm,
): Promise<readonly LeagueReport[]> {
  const rows = await sql<
    {
      name: LeagueName;
      standing: LeagueStanding;
      synced: number;
      found: number;
      changedAt: Date | null;
      corePrimary: ItemId | null;
      coreSecondary: ItemId | null;
      dayZero: IsoDay | null;
      lastLeagueDay: number;
    }[]
  >`
    select l.name, l.standing, l.data_changed_at as "changedAt",
      l.core_primary as "corePrimary", l.core_secondary as "coreSecondary",
      to_char(l.day_zero, 'YYYY-MM-DD') as "dayZero",
      coalesce((select max(m.day) - l.day_zero from item_history m
        where m.realm = l.realm and m.league = l.name), 0)::int as "lastLeagueDay",
      count(i.item_id) filter (where i.history_synced_at is not null)::int as synced,
      count(i.item_id)::int as found
    from leagues l
    left join items i on i.realm = l.realm and i.league = l.name and i.listed
    where l.realm = ${realm}
    group by l.realm, l.name
    order by l.name
  `;
  return rows.map(
    ({
      name,
      standing,
      synced,
      found,
      changedAt,
      corePrimary,
      coreSecondary,
      dayZero,
      lastLeagueDay,
    }) => ({
      league: { realm, name },
      standing,
      items: { synced, found },
      lastUpdated:
        changedAt === null ? { kind: "never" } : { kind: "at", at: changedAt },
      start: startOf(corePrimary, coreSecondary, dayZero),
      lastLeagueDay: leagueDay(lastLeagueDay),
    }),
  );
}

async function queryRankingInputs(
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

export function connectStore(args: { databaseUrl: string }): LeagueStore {
  // Supavisor transaction mode (6543) shares server connections, so named prepared statements are not found.
  const sql = postgres(args.databaseUrl, {
    onnotice: () => {},
    prepare: false,
  });
  return {
    async listingEtag({ realm }) {
      const [row] = await sql<{ etag: Etag | null }[]>`
        select index_etag as etag from realm_listings where realm = ${realm}
      `;
      return row?.etag ?? null;
    },
    async recordListing({ realm, leagues, etag }) {
      const rows = leagues.map(({ name, standing }) => ({
        realm,
        name,
        standing,
      }));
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
        await tx`
          insert into realm_listings (realm, index_etag) values (${realm}, ${etag})
          on conflict (realm) do update set index_etag = excluded.index_etag
        `;
      });
    },
    async leagueStates({ realm }) {
      const rows = await sql<
        {
          name: LeagueName;
          standing: LeagueStanding;
          startedAt: Date | null;
          completedAt: Date | null;
          corePrimary: ItemId | null;
          coreSecondary: ItemId | null;
          dayZero: IsoDay | null;
        }[]
      >`
        select name, standing, pass_started_at as "startedAt", pass_completed_at as "completedAt",
          core_primary as "corePrimary", core_secondary as "coreSecondary", to_char(day_zero, 'YYYY-MM-DD') as "dayZero"
        from leagues where realm = ${realm} order by name
      `;
      return rows.map(
        ({
          name,
          standing,
          startedAt,
          completedAt,
          corePrimary,
          coreSecondary,
          dayZero,
        }) => ({
          league: { realm, name },
          standing,
          pass: passOf(startedAt, completedAt),
          start: startOf(corePrimary, coreSecondary, dayZero),
        }),
      );
    },
    async leagueProgress({ realm }) {
      const rows = await sql<
        {
          name: LeagueName;
          standing: LeagueStanding;
          synced: number;
          found: number;
          changedAt: Date | null;
        }[]
      >`
        select l.name, l.standing, l.data_changed_at as "changedAt",
          count(i.item_id) filter (where i.history_synced_at is not null)::int as synced,
          count(i.item_id)::int as found
        from leagues l
        left join items i on i.realm = l.realm and i.league = l.name and i.listed
        where l.realm = ${realm}
        group by l.realm, l.name
        order by l.name
      `;
      return rows.map(({ name, standing, synced, found, changedAt }) => ({
        league: { realm, name },
        standing,
        items: { synced, found },
        lastUpdated:
          changedAt === null
            ? { kind: "never" }
            : { kind: "at", at: changedAt },
      }));
    },
    leagueReports: ({ realm }) => queryLeagueReports(sql, realm),
    rankingInputs: (args) => queryRankingInputs(sql, args),
    async recordDayZero({ league, corePair, dayZero }) {
      await sql`
        update leagues
        set core_primary = ${corePair.primary}, core_secondary = ${corePair.secondary}, day_zero = ${dayZero}
        where realm = ${league.realm} and name = ${league.name}
      `;
    },
    // A new pass never starts before the League's latest stored fetch, so a clock that went backwards
    // cannot make the previous pass's fetches count as this pass's.
    async beginPass({ league, at }) {
      await sql.begin(async (tx) => {
        await tx`
          update leagues
          set pass_started_at = greatest(
                ${at}::timestamptz,
                (select max(history_synced_at) + interval '1 millisecond' from items
                 where items.realm = leagues.realm and items.league = leagues.name)
              ),
              pass_completed_at = null
          where realm = ${league.realm} and name = ${league.name}
        `;
        await tx`
          update type_cursors set state = 'unread', after_item_id = null
          where realm = ${league.realm} and league = ${league.name}
        `;
      });
    },
    async typeCursor({ league, type }) {
      const [row] = await sql<
        {
          state: "unread" | "items" | "complete";
          etag: Etag | null;
          after: ItemId | null;
        }[]
      >`
        select state, overview_etag as etag, after_item_id as after from type_cursors
        where realm = ${league.realm} and league = ${league.name} and type = ${type}
      `;
      if (row === undefined) return { kind: "unread", overviewEtag: null };
      if (row.state === "unread")
        return { kind: "unread", overviewEtag: row.etag };
      if (row.state === "complete") return { kind: "complete" };
      const pending = await sql<
        { itemId: ItemId; detailsId: DetailsId; etag: Etag | null }[]
      >`
        select i.item_id as "itemId", i.details_id as "detailsId", i.details_etag as etag
        from items i
        join leagues l on l.realm = i.realm and l.name = i.league
        where i.realm = ${league.realm} and i.league = ${league.name} and i.type = ${type} and i.listed
          and (${row.after}::text is null or i.item_id > ${row.after})
          and (i.history_synced_at is null or l.pass_started_at is null or i.history_synced_at < l.pass_started_at)
        order by i.item_id
      `;
      return { kind: "items", pending };
    },
    async recordOverview({ league, type, answer }) {
      if (answer.kind === "unchanged") {
        await sql`
          insert into type_cursors (realm, league, type, state, after_item_id)
          values (${league.realm}, ${league.name}, ${type}, 'items', null)
          on conflict (realm, league, type) do update set state = 'items', after_item_id = null
        `;
        return;
      }
      const items = answer.value.items;
      const rows = items.map(({ itemId, detailsId, name, image }) => ({
        realm: league.realm,
        league: league.name,
        item_id: itemId,
        details_id: detailsId,
        type,
        name,
        image,
        listed: true,
      }));
      await sql.begin(async (tx) => {
        if (rows.length > 0) {
          await tx`
            insert into items ${tx(rows, "realm", "league", "item_id", "details_id", "type", "name", "image", "listed")}
            on conflict (realm, league, item_id) do update
            set details_id = excluded.details_id, name = excluded.name, image = excluded.image, listed = true
          `;
        }
        await tx`
          update items set listed = false
          where realm = ${league.realm} and league = ${league.name} and type = ${type}
            and item_id <> all(${items.map(({ itemId }) => itemId)}::text[])
        `;
        if (type === REALM_TYPES[league.realm][0]) {
          const { primary, secondary } = answer.value.corePair;
          await tx`
            update leagues
            set day_zero = case when core_primary = ${primary} and core_secondary = ${secondary} then day_zero end,
                core_primary = ${primary}, core_secondary = ${secondary}
            where realm = ${league.realm} and name = ${league.name}
          `;
        }
        await tx`
          insert into type_cursors (realm, league, type, overview_etag, state, after_item_id)
          values (${league.realm}, ${league.name}, ${type}, ${answer.etag}, 'items', null)
          on conflict (realm, league, type) do update
          set overview_etag = excluded.overview_etag, state = 'items', after_item_id = null
        `;
      });
    },
    async recordItem({ league, type, itemId, answer, at }) {
      await sql.begin(async (tx) => {
        if (answer.kind === "fresh") {
          const points = answer.value.pairs.flatMap(({ pair, points }) =>
            points.map((point) => ({ pair, ...point })),
          );
          if (points.length > 0) {
            const changed = await tx`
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
              where (item_history.rate, item_history.volume) is distinct from (excluded.rate, excluded.volume)
              returning 1
            `;
            if (changed.length > 0) {
              await tx`
                update leagues set data_changed_at = ${at}
                where realm = ${league.realm} and name = ${league.name}
              `;
            }
          }
          await tx`
            update items set details_etag = ${answer.etag}, history_synced_at = ${at}
            where realm = ${league.realm} and league = ${league.name} and item_id = ${itemId}
          `;
        } else {
          await tx`
            update items set history_synced_at = ${at}
            where realm = ${league.realm} and league = ${league.name} and item_id = ${itemId}
          `;
        }
        await tx`
          update type_cursors set after_item_id = ${itemId}
          where realm = ${league.realm} and league = ${league.name} and type = ${type}
        `;
      });
    },
    async completeType({ league, type }) {
      await sql`
        update type_cursors set state = 'complete', after_item_id = null
        where realm = ${league.realm} and league = ${league.name} and type = ${type}
      `;
    },
    async completePass({ league, at }) {
      await sql`
        update leagues set pass_completed_at = ${at}
        where realm = ${league.realm} and name = ${league.name}
      `;
    },
    close: () => sql.end(),
  };
}
