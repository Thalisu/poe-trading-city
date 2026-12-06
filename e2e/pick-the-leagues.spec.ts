import { dayZeros } from "./data/day-zero";
import {
  fourItemsInThreeLeagues,
  known,
  leagueWithItems,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

test('the Leagues picker groups its Leagues under "Current" and "Ended", and checking or unchecking a League adds or removes its "Rank by" tab and chip column', async ({
  page,
  seedLeague,
}) => {
  const [currentDay, endedDay] = dayZeros(2);
  const current = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(currentDay),
      histories: oneRiserOneFaller,
    }),
  );
  const ended = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(endedDay),
      histories: oneRiserOneFaller,
    }),
  );
  const hardcoreTwin = await seedLeague({
    ...leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(endedDay),
      histories: oneRiserOneFaller,
    }),
    name: `Hardcore ${ended.name}`,
  });
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [current.name, ended.name],
    rankBy: current.name,
  });

  const leagues = await ranking.openLeagues();
  const currentGroup = ranking.leaguesGroup(leagues, "Current");
  const endedGroup = ranking.leaguesGroup(leagues, "Ended");
  await expect(currentGroup).toHaveText(/^Current/);
  await expect(
    currentGroup.getByRole("checkbox", { name: current.name, exact: true }),
  ).toBeChecked();
  await expect(
    currentGroup.getByRole("checkbox", { name: ended.name, exact: true }),
  ).toHaveCount(0);
  await expect(
    currentGroup.getByRole("checkbox", {
      name: hardcoreTwin.name,
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(endedGroup).toHaveText(/^Ended/);
  await expect(
    endedGroup.getByRole("checkbox", { name: ended.name, exact: true }),
  ).toBeChecked();
  await expect(
    endedGroup.getByRole("checkbox", { name: hardcoreTwin.name, exact: true }),
  ).not.toBeChecked();
  await expect(
    endedGroup.getByRole("checkbox", { name: current.name, exact: true }),
  ).toHaveCount(0);

  await leagues
    .getByRole("checkbox", { name: hardcoreTwin.name, exact: true })
    .check();

  await expect(ranking.rankByTab(hardcoreTwin.name)).toBeVisible();
  await expect(ranking.columnHeader("Risers", hardcoreTwin.name)).toBeVisible();
  await expect(
    ranking.columnHeader("Fallers", hardcoreTwin.name),
  ).toBeVisible();
  await expect(ranking.rankByTab(ended.name)).toBeVisible();
  await expect(ranking.columnHeader("Risers", ended.name)).toBeVisible();
  await expect(ranking.columnHeader("Fallers", ended.name)).toBeVisible();

  await leagues
    .getByRole("checkbox", { name: ended.name, exact: true })
    .uncheck();

  // The address holds the selection the tabs and tables render, so once it drops the League they have re-rendered without it.
  await expect(page).toHaveURL(
    (url) => !url.searchParams.getAll("league").includes(ended.name),
  );
  await expect(ranking.activeRankByTab()).toHaveAccessibleName(current.name);
  await expect(ranking.rankByTab(hardcoreTwin.name)).toBeVisible();
  await expect(ranking.columnHeader("Risers", hardcoreTwin.name)).toBeVisible();
  await expect(
    ranking.columnHeader("Fallers", hardcoreTwin.name),
  ).toBeVisible();
  await expect(ranking.rankByTab(ended.name)).toHaveCount(0);
  await expect(ranking.columnHeader("Risers", ended.name)).toHaveCount(0);
  await expect(ranking.columnHeader("Fallers", ended.name)).toHaveCount(0);
});

test('unchecking the "Rank by" League moves "Rank by" to the first League still selected, and unchecking the rest shows Select a league to see its ranking. with a way back to the Leagues picker', async ({
  page,
  seedLeague,
}) => {
  const [leagueADay, leagueBDay, leagueCDay] = dayZeros(3);
  // B's Day 0 is later than C's, so B lists before C among the ended Leagues.
  const leagueA = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(leagueADay),
      histories: fourItemsInThreeLeagues.a,
    }),
  );
  const leagueB = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 4,
      synced: 4,
      start: known(leagueBDay),
      histories: fourItemsInThreeLeagues.b,
    }),
  );
  const leagueC = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 4,
      synced: 4,
      start: known(leagueCDay),
      histories: fourItemsInThreeLeagues.c,
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [leagueA.name, leagueB.name, leagueC.name],
    rankBy: leagueA.name,
  });

  const leagues = await ranking.openLeagues();
  await leagues
    .getByRole("checkbox", { name: leagueA.name, exact: true })
    .uncheck();

  // The address holds the selection the tabs and tables render, so once it drops the League they have re-rendered without it.
  await expect(page).toHaveURL(
    (url) => !url.searchParams.getAll("league").includes(leagueA.name),
  );
  await expect(ranking.activeRankByTab()).toHaveAccessibleName(leagueB.name);
  await expect(ranking.rankByTab(leagueA.name)).toHaveCount(0);
  // Full lists of rows, in B's order rather than the order A and C share.
  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-1/, /item-0/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-3/, /item-2/]);
  await expect(await ranking.cell("Risers", "item-1", "Change")).toHaveText(
    "+200%",
  );
  await expect(await ranking.cell("Fallers", "item-3", "Change")).toHaveText(
    "-75%",
  );
  for (const table of ["Risers", "Fallers"] as const) {
    await expect(ranking.columnHeader(table, leagueC.name)).toBeVisible();
    await expect(ranking.columnHeader(table, leagueA.name)).toHaveCount(0);
    await expect(ranking.columnHeader(table, leagueB.name)).toHaveCount(0);
  }

  await leagues
    .getByRole("checkbox", { name: leagueB.name, exact: true })
    .uncheck();
  await leagues
    .getByRole("checkbox", { name: leagueC.name, exact: true })
    .uncheck();

  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.getAll("league").join("|") === "" &&
      url.searchParams.has("league"),
  );
  await expect(ranking.noLeagueSelected).toBeVisible();
  await expect(ranking.rankByTabs).toHaveCount(0);
  await expect(ranking.table("Risers")).toHaveCount(0);
  await expect(ranking.table("Fallers")).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(leagues).toBeHidden();

  await page
    .getByRole("button", { name: "Choose leagues", exact: true })
    .click();

  await expect(
    leagues.getByRole("checkbox", { name: leagueA.name, exact: true }),
  ).toBeVisible();
  await expect(leagues.getByRole("checkbox", { checked: true })).toHaveCount(0);
});
