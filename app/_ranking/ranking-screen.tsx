import { readRanking } from "@/lib/ranking/ranking";
import { listedLeagues, parseRankingSearch, rankingQuery, selectedLeagues, type SearchParams } from "@/lib/ranking/search";
import { siteReader } from "@/lib/store/site-reader";
import { ControlsBar } from "./controls-bar";
import { RankByTabs } from "./rank-by-tabs";
import { RankingTable } from "./ranking-table";

export async function RankingScreen(props: { searchParams: Promise<SearchParams> }) {
  const search = parseRankingSearch(await props.searchParams);
  const reader = siteReader();
  const reports = await reader.leagueReports({ realm: search.realm });
  const selected = selectedLeagues(search, reports);
  const query = rankingQuery(search, selected);
  const answer = await readRanking({ reader, query });
  const leagues = listedLeagues(reports).map(({ league, standing }) => ({ name: league.name, standing }));

  return (
    <>
      <ControlsBar search={search} leagues={leagues} selected={selected} />
      {answer.kind === "ranked" && query.leagues.kind === "some" ? (
        <>
          <RankByTabs search={search} leagues={answer.leagues} rankBy={query.leagues.rankBy} />
          <div className="tables" id="ranking-tables" role="tabpanel" aria-labelledby="rank-by-active">
            <RankingTable table="risers" rows={answer.risers} upTo={query.upTo} others={query.leagues.others} reaches={answer.leagues} />
            <RankingTable table="fallers" rows={answer.fallers} upTo={query.upTo} others={query.leagues.others} reaches={answer.leagues} />
          </div>
        </>
      ) : null}
    </>
  );
}
