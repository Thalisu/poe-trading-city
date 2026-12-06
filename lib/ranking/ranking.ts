import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import type { ItemId, LeagueName } from "@/lib/economy/types";
import type {
  RankChip,
  RankedRow,
  RankingAnswer,
  RankingQuery,
} from "@/lib/ranking/contract";
import {
  type LeagueTables,
  rankLeague,
  reachOfInputs,
} from "@/lib/ranking/league-tables";
import type { LeagueStore } from "@/lib/store/league-store";

/** Ranks the type's items of the "Rank by" League by Change over the Window, with a rank chip per other selected League, reading the store only. */
export async function readRanking(args: {
  reader: Pick<LeagueStore, "rankingInputs">;
  query: RankingQuery;
}): Promise<RankingAnswer> {
  const { query, reader } = args;
  const { leagues } = query;
  switch (leagues.kind) {
    case "none":
      return { kind: "nothing-selected" };
    case "some": {
      const readLeague = (league: LeagueName) =>
        reader.rankingInputs({
          league: { realm: query.realm, name: league },
          type: query.type,
          throughDay: query.upTo,
          base: BASE_CURRENCY_ITEMS[query.base],
        });
      const [inputs, ...otherInputs] = await Promise.all(
        [leagues.rankBy, ...leagues.others].map(readLeague),
      );
      if (inputs === undefined || inputs.kind === "unstarted") {
        return {
          kind: "none-synced",
          league: leagues.rankBy,
          type: query.type,
        };
      }
      if (inputs.base.kind === "unsynced") {
        return {
          kind: "base-unsynced",
          league: leagues.rankBy,
          base: query.base,
        };
      }
      const tables = rankLeague(inputs, query);
      if (tables === null) {
        return {
          kind: "none-synced",
          league: leagues.rankBy,
          type: query.type,
        };
      }
      const otherTables = otherInputs.map((other): OtherTables => {
        if (other.kind === "unstarted") return { kind: "no-tables" };
        if (other.base.kind === "unsynced") return { kind: "base-unsynced" };
        const tables = rankLeague(other, query);
        return tables === null
          ? { kind: "no-tables" }
          : { kind: "tables", tables };
      });
      const withChips = (rows: readonly RankedRow[]): RankedRow[] =>
        rows.map((row) => ({
          ...row,
          chips: leagues.others.map((league, index) =>
            chipFor(
              league,
              otherTables[index] ?? { kind: "no-tables" },
              row.item.itemId,
            ),
          ),
        }));
      return {
        kind: "ranked",
        leagues: [
          { league: leagues.rankBy, reach: reachOfInputs(inputs, query.upTo) },
          ...leagues.others.map((league, index) => ({
            league,
            reach:
              otherTables[index]?.kind === "base-unsynced"
                ? ({ kind: "base-unsynced" } as const)
                : reachOfInputs(
                    otherInputs[index] ?? { kind: "unstarted" },
                    query.upTo,
                  ),
          })),
        ],
        risers: withChips(tables.risers),
        fallers: withChips(tables.fallers),
      };
    }
  }
}

type OtherTables =
  | { readonly kind: "no-tables" }
  | { readonly kind: "base-unsynced" }
  | { readonly kind: "tables"; readonly tables: LeagueTables };

function chipFor(
  league: LeagueName,
  other: OtherTables,
  itemId: ItemId,
): RankChip {
  if (other.kind === "base-unsynced") return { kind: "base-unsynced", league };
  if (other.kind === "tables") {
    const { tables } = other;
    for (const table of ["risers", "fallers"] as const) {
      const found = tables[table].find((row) => row.item.itemId === itemId);
      if (found !== undefined)
        return {
          kind: "ranked",
          league,
          rank: found.rank,
          table,
          mark: found.mark,
        };
    }
    if (tables.underFloor.has(itemId)) return { kind: "under-floor", league };
  }
  return { kind: "not-traded", league };
}
