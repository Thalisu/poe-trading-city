import { readRanking } from "@/lib/ranking/ranking";
import { checkedLeagues } from "@/lib/ranking/search";
import { readSelection, type AddressParams } from "@/lib/ranking/selection";
import { siteReader } from "@/lib/store/site-reader";
import { ControlsBar } from "./controls-bar";
import { baseUnsyncedNote, LEAGUE_PICKER_ID, typeLabel } from "./format";
import { RankByTabs } from "./rank-by-tabs";
import { RankingTable } from "./ranking-table";

export async function RankingScreen(props: { searchParams: Promise<AddressParams> }) {
  const reader = siteReader();
  const selection = await readSelection({ reader, params: await props.searchParams });
  const { query } = selection;
  const selected = checkedLeagues(selection);
  const answer = await readRanking({ reader, query });

  return (
    <>
      <ControlsBar selection={selection} />
      {query.leagues.kind === "some" ? (
        <RankByTabs
          selection={selection}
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
          <p className="empty-note">Check one or more in Leagues; the first one checked is ranked, the rest get a chip column.</p>
          <button type="button" className="empty-action" popoverTarget={LEAGUE_PICKER_ID}>
            Choose leagues
          </button>
        </div>
      )}
    </>
  );
}
