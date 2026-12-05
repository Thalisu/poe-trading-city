import { daily, known, leagueWithItems, oneRiserOneFaller } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

test("clicking a row stacks the tables into a narrower column without volume or sparkline, keeps the chips, highlights the row and opens the overview with title, verdict, Index scale, close button, one line per League, coverage lanes and facts", async ({
  page,
  seedLeague,
}) => {
  // Day 0s in the future yet older than every other flow's, so the default selection of the ranking flows holds while all run in parallel.
  const rankBy = await seedLeague(
    leagueWithItems({ realm: "poe1", standing: "current", listed: 2, synced: 2, start: known("2092-09-01"), histories: oneRiserOneFaller }),
  );
  const alsoRose = await seedLeague(
    leagueWithItems({ realm: "poe1", standing: "ended", listed: 2, synced: 2, start: known("2092-06-01"), histories: oneRiserOneFaller }),
  );
  // item-0 falls here, so it rises in two of the three selected Leagues.
  const fell = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2092-03-01"),
      histories: [daily([1, 0.9, 0.8, 0.6]), daily([1, 0.9, 0.7, 0.5])],
    }),
  );
  const leagues = [rankBy.name, alsoRose.name, fell.name];
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues, rankBy: rankBy.name });
  await expect(ranking.columnHeader("Risers", "Volume")).toBeVisible();
  await expect(ranking.columnHeader("Risers", "Day 0–3")).toBeVisible();

  await ranking.itemRow("Risers", "item-0").click();

  const panel = ranking.overview("item-0");
  await expect(panel.getByRole("heading", { level: 2, name: "item-0", exact: true })).toBeVisible();
  await expect(panel.getByText("Rose in 2 of 3 leagues", { exact: true })).toBeVisible();
  await expect(ranking.chartScale("item-0", "Index")).toBeChecked();
  await expect(ranking.chartScale("item-0", "Rate")).not.toBeChecked();
  await expect(ranking.overviewCloseButton("item-0")).toBeVisible();
  await expect(ranking.overviewChart("item-0")).toBeVisible();
  await expect(ranking.chartLines("item-0")).toHaveCount(3);
  await expect(ranking.coverageLanes("item-0")).toHaveCount(3);
  await expect(ranking.factsLeagues("item-0")).toHaveCount(3);
  for (const league of leagues) {
    await expect(ranking.coverageLane("item-0", league)).toBeVisible();
    await expect(ranking.factsLeagues("item-0").getByText(league, { exact: true })).toBeVisible();
  }

  await expect(ranking.selectedRows).toHaveCount(1);
  await expect(ranking.row("Risers", "item-0")).toHaveAttribute("aria-selected", "true");

  for (const title of ["Risers", "Fallers"] as const) {
    await expect(ranking.columnHeader(title, alsoRose.name)).toBeVisible();
    await expect(ranking.columnHeader(title, fell.name)).toBeVisible();
    await expect(ranking.columnHeader(title, "Volume")).toBeHidden();
    await expect(ranking.columnHeader(title, "Day 0–3")).toBeHidden();
  }

  const column = await ranking.tablesColumn().boundingBox();
  const risers = await ranking.table("Risers").boundingBox();
  const fallers = await ranking.table("Fallers").boundingBox();
  const overview = await panel.boundingBox();
  expect(column, "the tables column has no box").not.toBeNull();
  expect(risers, "the Risers table has no box").not.toBeNull();
  expect(fallers, "the Fallers table has no box").not.toBeNull();
  expect(overview, "the overview has no box").not.toBeNull();
  if (column === null || risers === null || fallers === null || overview === null) return;
  expect(fallers.y, "Fallers sits below Risers").toBeGreaterThanOrEqual(risers.y + risers.height);
  expect(fallers.x, "Fallers starts where Risers starts").toBeCloseTo(risers.x, 0);
  expect(overview.x, "the overview sits right of the tables column").toBeGreaterThanOrEqual(column.x + column.width);
  expect(column.width / (overview.x + overview.width - column.x), "the tables column takes about 45% of the workspace").toBeCloseTo(0.45, 1);
});
