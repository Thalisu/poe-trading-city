import { dayZeros } from "./data/day-zero";
import {
  daily,
  known,
  leagueWithItems,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

test("clicking a row stacks the tables into a narrower column without volume or sparkline, keeps the chips, highlights the row and opens the overview with title, verdict, Index scale, close button, one line per League, coverage lanes and facts", async ({
  page,
  seedLeague,
}) => {
  const [rankByDay, alsoRoseDay, fellDay] = dayZeros(3);
  const rankBy = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(rankByDay),
      histories: oneRiserOneFaller,
    }),
  );
  const alsoRose = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(alsoRoseDay),
      histories: oneRiserOneFaller,
    }),
  );
  // item-0 falls here, so it rises in two of the three selected Leagues.
  const fell = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(fellDay),
      histories: [daily([1, 0.9, 0.8, 0.6]), daily([1, 0.9, 0.7, 0.5])],
    }),
  );
  const leagues = [rankBy.name, alsoRose.name, fell.name];
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues, rankBy: rankBy.name });
  await expect(ranking.columnHeader("Risers", "Volume")).toBeVisible();
  await expect(ranking.columnHeader("Risers", "Day 0–3")).toBeVisible();
  const fullWidth = await ranking.layout.tablesColumnBox();

  await ranking.itemRow("Risers", "item-0").click();

  const panel = ranking.overviewPanel.overview("item-0");
  await expect(
    panel.getByRole("heading", { level: 2, name: "item-0", exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByText("Rose in 2 of 3 leagues", { exact: true }),
  ).toBeVisible();
  await expect(
    ranking.overviewPanel.chartScale("item-0", "Index"),
  ).toBeChecked();
  await expect(
    ranking.overviewPanel.chartScale("item-0", "Rate"),
  ).not.toBeChecked();
  await expect(
    ranking.overviewPanel.overviewCloseButton("item-0"),
  ).toBeVisible();
  await expect(ranking.overviewPanel.overviewChart("item-0")).toBeVisible();
  await expect(ranking.overviewPanel.chartLines("item-0")).toHaveCount(3);
  await expect(ranking.overviewPanel.coverageLanes("item-0")).toHaveCount(3);
  await expect(ranking.overviewPanel.factsLeagues("item-0")).toHaveCount(3);
  for (const league of leagues) {
    await expect(
      ranking.overviewPanel.coverageLane("item-0", league),
    ).toBeVisible();
    await expect(
      ranking.overviewPanel
        .factsLeagues("item-0")
        .getByText(league, { exact: true }),
    ).toBeVisible();
  }

  await expect(ranking.selectedRows).toHaveCount(1);
  await expect(ranking.row("Risers", "item-0")).toHaveAttribute(
    "aria-selected",
    "true",
  );

  for (const title of ["Risers", "Fallers"] as const) {
    await expect(ranking.columnHeader(title, alsoRose.name)).toBeVisible();
    await expect(ranking.columnHeader(title, fell.name)).toBeVisible();
    await expect(ranking.columnHeader(title, "Volume")).toBeHidden();
    await expect(ranking.columnHeader(title, "Day 0–3")).toBeHidden();
  }

  await ranking.layout.expectTablesStacked(panel, fullWidth);
});

test("pressing Rate turns the overview's lines from the Index into each League's real rate in the Base currency, Divine by default", async ({
  page,
  seedLeague,
}) => {
  const [cheapDay, dearDay] = dayZeros(2);
  // item-0 doubles in both Leagues, so the Index lines them up at 200, while its rate in Divine is a hundred times higher in `dear`.
  const cheap = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(cheapDay),
      histories: [daily([10, 12, 15, 20]), daily([1, 0.9, 0.7, 0.5])],
    }),
  );
  const dear = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(dearDay),
      histories: [daily([1000, 1200, 1500, 2000]), daily([1, 0.9, 0.7, 0.5])],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [cheap.name, dear.name], rankBy: cheap.name });
  await ranking.itemRow("Risers", "item-0").click();
  await expect(
    ranking.overviewPanel.coverageLaneValue("item-0", cheap.name),
  ).toHaveText("200");
  await expect(
    ranking.overviewPanel.coverageLaneValue("item-0", dear.name),
  ).toHaveText("200");

  await ranking.overviewPanel.chartScale("item-0", "Rate").click();

  await expect(
    ranking.overviewPanel.chartScale("item-0", "Rate"),
  ).toBeChecked();
  await expect(
    ranking.overviewPanel
      .overviewChart("item-0")
      .getByText("Rate in Divine", { exact: true }),
  ).toBeVisible();
  await expect(
    ranking.overviewPanel.coverageLaneValue("item-0", cheap.name),
  ).toHaveText("20");
  await expect(
    ranking.overviewPanel.coverageLaneValue("item-0", cheap.name),
  ).toHaveAttribute("title", "20 Divine on day 3");
  await expect(
    ranking.overviewPanel.coverageLaneValue("item-0", dear.name),
  ).toHaveText("2,000");
  await expect(
    ranking.overviewPanel.coverageLaneValue("item-0", dear.name),
  ).toHaveAttribute("title", "2,000 Divine on day 3");
});

test('with one League selected, the verdict reads "Only {league} selected" instead of a count across leagues, and the chart draws one line', async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const only = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(dayZero),
      histories: oneRiserOneFaller,
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [only.name], rankBy: only.name });
  await ranking.itemRow("Risers", "item-0").click();

  const panel = ranking.overviewPanel.overview("item-0");
  await expect(
    panel.getByText(`Only ${only.name} selected`, { exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByText(/\b(Rose|Fell) in \d+ of \d+ leagues\b/),
  ).toHaveCount(0);
  await expect(ranking.overviewPanel.chartLines("item-0")).toHaveCount(1);
});

test('a faller\'s verdict reads "Fell in {k} of {n} leagues", and the facts table holds one row per selected League with its Day 0, first data day, first rate, rate on day N, Change, rank and volume', async ({
  page,
  seedLeague,
}) => {
  const [rankByDay, alsoFellDay, roseDay] = dayZeros(3);
  // item-1 falls in `rankBy` and `alsoFell` and rises in `rose`, each time from a different rate, at a different volume and to a different rank.
  const rankBy = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(rankByDay),
      histories: [daily([1, 1.2, 1.5, 2]), daily([4, 3.5, 3, 2], 1500)],
    }),
  );
  // item-2 falls harder here, so item-1 ranks second among the fallers.
  const alsoFell = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 3,
      synced: 3,
      start: known(alsoFellDay),
      histories: [
        daily([1, 1.2, 1.5, 2]),
        daily([10, 9, 8, 7.5], 250),
        daily([1, 0.8, 0.5, 0.25]),
      ],
    }),
  );
  // item-0 rises harder here, so item-1 ranks second among the risers.
  const rose = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(roseDay),
      histories: [daily([1, 1.5, 1.8, 2]), daily([0.5, 0.6, 0.7, 0.8])],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [rankBy.name, alsoFell.name, rose.name],
    rankBy: rankBy.name,
  });
  await ranking.itemRow("Fallers", "item-1").click();

  await expect(
    ranking.overviewPanel
      .overview("item-1")
      .getByText("Fell in 2 of 3 leagues", { exact: true }),
  ).toBeVisible();
  await expect(ranking.overviewPanel.factsColumns("item-1")).toHaveText([
    "League",
    "Day 0",
    "First data day",
    "First rate",
    "Rate on day 3",
    "Change",
    "Rank",
    "Volume",
  ]);
  await expect(ranking.overviewPanel.factsLeagues("item-1")).toHaveCount(3);
  await expect(
    ranking.overviewPanel.factsRow("item-1", rankBy.name).getByRole("cell"),
  ).toHaveText(["Mar 1, 2100", "day 0", "4", "2", "-50%", "▼1", "1.5K"]);
  await expect(
    ranking.overviewPanel.factsRow("item-1", alsoFell.name).getByRole("cell"),
  ).toHaveText(["Dec 1, 2099", "day 0", "10", "7.5", "-25%", "▼2", "250"]);
  await expect(
    ranking.overviewPanel.factsRow("item-1", rose.name).getByRole("cell"),
  ).toHaveText(["Sep 1, 2099", "day 0", "0.5", "0.8", "+60%", "▲2", "100"]);
});
