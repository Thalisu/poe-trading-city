import type { RankingAnswer, RankingQuery } from "@/lib/ranking/contract";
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
      const inputs = await reader.rankingInputs({
        league: { realm: query.realm, name: leagues.rankBy },
        type: query.type,
        throughDay: query.upTo,
      });
      if (inputs.kind === "unstarted" || inputs.items.length === 0) {
        return { kind: "none-synced", league: leagues.rankBy, type: query.type };
      }
      throw new Error("not implemented");
    }
  }
}
