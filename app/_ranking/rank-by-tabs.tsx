import Link from "next/link";
import type { LeagueName } from "@/lib/economy/types";
import type { LeagueReach } from "@/lib/ranking/contract";
import { rankingHref, type RankingSearch } from "@/lib/ranking/search";

export function RankByTabs(props: { search: RankingSearch; leagues: readonly LeagueReach[]; rankBy: LeagueName }) {
  const { search, leagues, rankBy } = props;
  return (
    <div className="tabs-row">
      <span className="tabs-label" id="rank-by-label">
        Rank by
      </span>
      <div className="tabs" role="tablist" aria-labelledby="rank-by-label">
        {leagues.map(({ league }) => {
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
            </Link>
          );
        })}
      </div>
    </div>
  );
}
