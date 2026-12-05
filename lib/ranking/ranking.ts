import type { RankingAnswer, RankingQuery } from "@/lib/ranking/contract";
import type { LeagueStore } from "@/lib/store/league-store";

/** Ranks the type's items of the "Rank by" League by Change over the Window, with a rank chip per other selected League, reading the store only. */
export async function readRanking(args: {
  reader: Pick<LeagueStore, "close">;
  query: RankingQuery;
}): Promise<RankingAnswer> {
  switch (args.query.leagues.kind) {
    case "none":
      return { kind: "nothing-selected" };
    case "some":
      throw new Error("not implemented");
  }
}
