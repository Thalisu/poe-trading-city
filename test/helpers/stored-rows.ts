/**
 * Reads back rows the sync wrote that no store read exposes (pairs other than the Pivot, row counts, the items table);
 * anything a store read can answer is asserted through the store instead.
 */
import type { Realm } from "@/test/factories/poe-ninja";
import { localDatabase } from "@/test/helpers/local-database";

export type StoredHistoryRow = {
  itemId: string;
  pair: string;
  day: string;
  rate: number;
  volume: number;
};

/** Every stored history row of one League, every item, pair and day, in no particular order. */
export async function storedHistory(league: {
  realm: Realm;
  name: string;
}): Promise<StoredHistoryRow[]> {
  const rows = await localDatabase()<StoredHistoryRow[]>`
    select item_id as "itemId", pair, day::text as day, rate, volume
    from item_history
    where realm = ${league.realm} and league = ${league.name}
  `;
  return [...rows];
}

/** How many history rows are stored across every Realm and League. */
export async function storedHistoryRowCount(): Promise<number> {
  const [{ rows }] = await localDatabase()<
    { rows: number }[]
  >`select count(*)::int as rows from item_history`;
  return rows;
}

/** The item id of every row of a Realm's `items` table, in no particular order. */
export async function storedItemIds(realm: Realm): Promise<string[]> {
  const rows = await localDatabase()<
    { itemId: string }[]
  >`select item_id as "itemId" from items where realm = ${realm}`;
  return rows.map(({ itemId }) => itemId);
}
