import { readRanking } from "@/lib/ranking/ranking";
import { listedLeagues, parseRankingSearch, rankingQuery, selectedLeagues, type SearchParams } from "@/lib/ranking/search";
import { siteReader } from "@/lib/store/site-reader";
import { ControlsBar } from "./controls-bar";
import { baseUnsyncedNote, typeLabel } from "./format";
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
      {query.leagues.kind === "some" ? (
        <RankByTabs
          search={search}
          leagues={selected}
          reaches={answer.kind === "ranked" ? answer.leagues : []}
          rankBy={query.leagues.rankBy}
        />
      ) : null}
      {answer.kind === "ranked" && query.leagues.kind === "some" ? (
        <div className="tables" id="ranking-tables" role="tabpanel" aria-labelledby="rank-by-active">
          <RankingTable table="risers" rows={answer.risers} upTo={query.upTo} others={query.leagues.others} reaches={answer.leagues} base={query.base} />
          <RankingTable table="fallers" rows={answer.fallers} upTo={query.upTo} others={query.leagues.others} reaches={answer.leagues} base={query.base} />
        </div>
      ) : answer.kind === "none-synced" ? (
        <div className="empty" id="ranking-tables" role="tabpanel" aria-labelledby="rank-by-active">
          <p className="empty-title">
            No {typeLabel(answer.type)} items synced for {answer.league} yet.
          </p>
          <p className="empty-note">The sync stores each league type by type, Currency first. Pick another type or league meanwhile.</p>
        </div>
      ) : answer.kind === "base-unsynced" ? (
        <div className="empty" id="ranking-tables" role="tabpanel" aria-labelledby="rank-by-active">
          <p className="empty-title">{baseUnsyncedNote(answer.base, answer.league)}</p>
        </div>
      ) : (
        <div className="empty">
          <p className="empty-title">Select a league to see its ranking.</p>
          <p className="empty-note">Open Leagues in the controls above and check one or more.</p>
        </div>
      )}
    </>
  );
}
