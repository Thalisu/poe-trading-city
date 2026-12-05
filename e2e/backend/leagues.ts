import { localDatabase } from "@/test/helpers/local-database";
import type { LeagueSeed } from "../data/league";

/** Writes the League, its items and their history to the local database the `next dev` under test reads. */
export async function insertLeague(seed: LeagueSeed): Promise<void> {
  const items = seed.items.map(({ itemId, listed, historySynced }) => ({
    realm: seed.realm,
    league: seed.name,
    item_id: itemId,
    details_id: itemId,
    type: "Currency",
    name: itemId,
    listed,
    history_synced_at: historySynced ? new Date() : null,
  }));
  const corePair = seed.start.kind === "unread" ? null : seed.start.corePair;
  const dayZero = seed.start.kind === "known" ? seed.start.dayZero : null;
  const history = seed.items.flatMap(({ itemId, history: days }) =>
    days.map(({ day, rate, volume }) => {
      if (dayZero === null || corePair === null) {
        throw new Error(`League ${seed.name} seeds history for ${itemId} without a known Day 0`);
      }
      return {
        realm: seed.realm,
        league: seed.name,
        item_id: itemId,
        pair: corePair.primary,
        day: new Date(Date.parse(dayZero) + day * 86_400_000).toISOString().slice(0, 10),
        rate,
        volume,
      };
    }),
  );
  await localDatabase().begin(async (tx) => {
    await tx`
      insert into leagues (realm, name, standing, data_changed_at, core_primary, core_secondary, day_zero)
      values (
        ${seed.realm}, ${seed.name}, ${seed.standing}, ${seed.dataChangedAt},
        ${corePair?.primary ?? null}, ${corePair?.secondary ?? null}, ${dayZero}
      )
    `;
    if (items.length > 0) {
      await tx`
        insert into items ${tx(items, "realm", "league", "item_id", "details_id", "type", "name", "listed", "history_synced_at")}
      `;
    }
    if (history.length > 0) {
      await tx`insert into item_history ${tx(history, "realm", "league", "item_id", "pair", "day", "rate", "volume")}`;
    }
  });
}

/** Removes the League and every row that references it. */
export async function deleteLeague({ realm, name }: Pick<LeagueSeed, "realm" | "name">): Promise<void> {
  await localDatabase().begin(async (tx) => {
    await tx`delete from item_history where realm = ${realm} and league = ${name}`;
    await tx`delete from type_cursors where realm = ${realm} and league = ${name}`;
    await tx`delete from items where realm = ${realm} and league = ${name}`;
    await tx`delete from leagues where realm = ${realm} and name = ${name}`;
  });
}

/** Moves the League's last data change to `at`, as a sync pass that stores new rows for it does. */
export async function changeLeagueData({ realm, name, at }: Pick<LeagueSeed, "realm" | "name"> & { at: Date }): Promise<void> {
  await localDatabase()`update leagues set data_changed_at = ${at} where realm = ${realm} and name = ${name}`;
}

/** Every League of the Realm that has a last data change, with that time, ordered by name. */
export async function leagueDataChanges(realm: LeagueSeed["realm"]): Promise<readonly { name: string; changedAt: Date }[]> {
  const rows = await localDatabase()<{ name: string; changedAt: Date }[]>`
    select name, data_changed_at as "changedAt" from leagues
    where realm = ${realm} and data_changed_at is not null
    order by name
  `;
  return rows.map(({ name, changedAt }) => ({ name, changedAt }));
}

/** Removes every League of the Realm and every row that references them, leaving the Realm with nothing synced. */
export async function deleteRealmLeagues(realm: LeagueSeed["realm"]): Promise<void> {
  await localDatabase().begin(async (tx) => {
    await tx`delete from item_history where realm = ${realm}`;
    await tx`delete from type_cursors where realm = ${realm}`;
    await tx`delete from items where realm = ${realm}`;
    await tx`delete from leagues where realm = ${realm}`;
  });
}

/** The name of every League stored for the Realm, ordered by name. */
export async function realmLeagueNames(realm: LeagueSeed["realm"]): Promise<readonly string[]> {
  const rows = await localDatabase()<{ name: string }[]>`select name from leagues where realm = ${realm} order by name`;
  return rows.map(({ name }) => name);
}
