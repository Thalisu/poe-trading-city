import Link from "next/link";
import type { LeagueName } from "@/lib/economy/types";
import type { LeagueReach } from "@/lib/ranking/contract";
import { rankingHref, type RankingSearch } from "@/lib/ranking/search";
import { reachLabel } from "./rank-chip";

/** One tab per selected League, in the order the controls list them; a League ranked short of the Window reads "day {last} of {N}". */
export function RankByTabs(props: {
  search: RankingSearch;
  leagues: readonly LeagueName[];
  reaches: readonly LeagueReach[];
  rankBy: LeagueName;
}) {
  const { search, leagues, reaches, rankBy } = props;
  return (
    <div className="tabs-row">
      <span className="tabs-label" id="rank-by-label">
        Rank by
      </span>
      <div className="tabs" role="tablist" aria-labelledby="rank-by-label">
        {leagues.map((league) => {
          const capped = reachLabel(reaches.find((entry) => entry.league === league)?.reach);
          const active = league === rankBy;
          return (
            <Link
              key={league}
              id={active ? "rank-by-active" : undefined}
              role="tab"
              aria-selected={active}
              aria-controls="ranking-tables"
              className="tab"
              href={rankingHref({ ...search, rankBy: league })}
              scroll={false}
            >
              <span>{league}</span>
              {capped === null ? null : <span className="tab-reach">{capped}</span>}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
