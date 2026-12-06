import {
  daily,
  known,
  leagueWithItems,
  oneRiserOneFaller,
  oneRiserOneFallerToDayTwo,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage, type RankingTableTitle } from "./pages/ranking.page";

test("clicking a row stacks the tables into a narrower column without volume or sparkline, keeps the chips, highlights the row and opens the overview with title, verdict, Index scale, close button, one line per League, coverage lanes and facts", async ({
  page,
  seedLeague,
}) => {
  // Day 0s in the future yet older than every other flow's, so the default selection of the ranking flows holds while all run in parallel.
  const rankBy = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2092-09-01"),
      histories: oneRiserOneFaller,
    }),
  );
  const alsoRose = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2092-06-01"),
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

  const column = await ranking.tablesColumn().boundingBox();
  const risers = await ranking.table("Risers").boundingBox();
  const fallers = await ranking.table("Fallers").boundingBox();
  const overview = await panel.boundingBox();
  expect(column, "the tables column has no box").not.toBeNull();
  expect(risers, "the Risers table has no box").not.toBeNull();
  expect(fallers, "the Fallers table has no box").not.toBeNull();
  expect(overview, "the overview has no box").not.toBeNull();
  if (
    column === null ||
    risers === null ||
    fallers === null ||
    overview === null
  )
    return;
  expect(fallers.y, "Fallers sits below Risers").toBeGreaterThanOrEqual(
    risers.y + risers.height,
  );
  expect(fallers.x, "Fallers starts where Risers starts").toBeCloseTo(
    risers.x,
    0,
  );
  expect(
    overview.x,
    "the overview sits right of the tables column",
  ).toBeGreaterThanOrEqual(column.x + column.width);
  expect(
    column.width / (overview.x + overview.width - column.x),
    "the tables column takes about 45% of the workspace",
  ).toBeCloseTo(0.45, 1);
});

test("the down and up keys walk the selection and the overview through the visible rows, from the end of Risers into Fallers, and stop on the first and last row", async ({
  page,
  seedLeague,
}) => {
  // Day 0 older than every other flow's, so it never takes over their default selection while all run in parallel.
  // item-0 rises most and item-1 less; item-2 falls most and item-3 less.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known("2091-09-01"),
      histories: [
        daily([1, 1.2, 1.5, 2]),
        daily([1, 1.1, 1.3, 1.5]),
        daily([1, 0.9, 0.7, 0.5]),
        daily([1, 0.95, 0.9, 0.8]),
      ],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [league.name], rankBy: league.name });
  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/, /item-1/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-2/, /item-3/]);

  await ranking.itemRow("Risers", "item-0").click();
  await expect(
    ranking.overviewPanel
      .overview("item-0")
      .getByRole("heading", { level: 2, name: "item-0", exact: true }),
  ).toBeVisible();
  await expect(ranking.row("Risers", "item-0")).toBeFocused();

  // A key that stays is followed by one that moves, so a wrap or a lost focus shows up in the move.
  const walk = [
    { key: "ArrowUp", title: "Risers", item: "item-0" },
    { key: "ArrowDown", title: "Risers", item: "item-1" },
    { key: "ArrowDown", title: "Fallers", item: "item-2" },
    { key: "ArrowDown", title: "Fallers", item: "item-3" },
    { key: "ArrowDown", title: "Fallers", item: "item-3" },
    { key: "ArrowUp", title: "Fallers", item: "item-2" },
    { key: "ArrowUp", title: "Risers", item: "item-1" },
  ] as const;
  for (const { key, title, item } of walk) {
    await page.keyboard.press(key);
    await expect(
      ranking.row(title, item),
      `${key} lands on ${item}`,
    ).toBeFocused();
    await expect(
      ranking.row(title, item),
      `${key} selects ${item}`,
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      ranking.selectedRows,
      `${key} leaves one row selected`,
    ).toHaveCount(1);
    await expect(
      ranking.overviewPanel
        .overview(item)
        .getByRole("heading", { level: 2, name: item, exact: true }),
      `the overview follows ${key} to ${item}`,
    ).toBeVisible();
    await expect(
      page.getByRole("complementary"),
      `one overview after ${key}`,
    ).toHaveCount(1);
  }
});

test("pressing Rate turns the overview's lines from the Index into each League's real rate in the Base currency, Divine by default", async ({
  page,
  seedLeague,
}) => {
  // Day 0s older than every other flow's, so they never take over their default selection while all run in parallel.
  // item-0 doubles in both Leagues, so the Index lines them up at 200, while its rate in Divine is a hundred times higher in `dear`.
  const cheap = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2091-06-01"),
      histories: [daily([10, 12, 15, 20]), daily([1, 0.9, 0.7, 0.5])],
    }),
  );
  const dear = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2091-03-01"),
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

test('the overview stays on the item through an "Up to day" and a "Rank by" change while it is a row, and a Type switch that drops it closes the overview and gives the tables their full width back', async ({
  page,
  seedLeague,
}) => {
  // Day 0s older than every other flow's, so they never take over their default selection while all run in parallel.
  // item-0 rises and item-1 falls in Currency in both Leagues; item-2 and item-3 do the same in Essence, so an Essence ranking holds rows without item-0.
  const essenceToo = {
    realm: "poe1",
    listed: 4,
    synced: 4,
    types: ["Currency", "Currency", "Essence", "Essence"],
    histories: [...oneRiserOneFaller, ...oneRiserOneFaller],
  } as const;
  const rankBy = await seedLeague(
    leagueWithItems({
      ...essenceToo,
      standing: "current",
      start: known("2090-09-01"),
    }),
  );
  const other = await seedLeague(
    leagueWithItems({
      ...essenceToo,
      standing: "ended",
      start: known("2090-06-01"),
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [rankBy.name, other.name],
    rankBy: rankBy.name,
  });
  await ranking.itemRow("Risers", "item-0").click();
  await ranking.expectOverviewOn("Risers", "item-0", "the click");

  await ranking.upToDay.fill("2");
  await expect(page).toHaveURL(/[?&]upTo=2(&|$)/);
  await ranking.expectOverviewOn("Risers", "item-0", '"Up to day" 2');

  await ranking.rankByTab(other.name).click();
  await expect(ranking.activeRankByTab()).toHaveAccessibleName(other.name);
  await ranking.expectOverviewOn("Risers", "item-0", `"Rank by" ${other.name}`);

  await ranking.typeSelect.selectOption({ label: "Essence" });

  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-2/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-3/]);
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(ranking.selectedRows).toHaveCount(0);
  for (const title of ["Risers", "Fallers"] as const) {
    await expect(ranking.columnHeader(title, "Volume")).toBeVisible();
    await expect(ranking.columnHeader(title, "Day 0–2")).toBeVisible();
  }

  await ranking.expectTablesSideBySide();
});

test('Esc or "×" closes the overview, gives the tables their full width back with volume and sparkline, and leaves focus on the last selected row', async ({
  page,
  seedLeague,
}) => {
  // Day 0 older than every other flow's, so it never takes over their default selection while all run in parallel.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2090-03-01"),
      histories: oneRiserOneFaller,
    }),
  );
  const ranking = new RankingPage(page);
  const closedOn = async (
    title: RankingTableTitle,
    item: string,
    after: string,
  ) => {
    for (const table of ["Risers", "Fallers"] as const) {
      await expect(
        ranking.columnHeader(table, "Volume"),
        `${table} shows Volume again after ${after}`,
      ).toBeVisible();
      await expect(
        ranking.columnHeader(table, "Day 0–3"),
        `${table} shows the sparkline again after ${after}`,
      ).toBeVisible();
    }
    await expect(
      page.getByRole("complementary"),
      `no overview after ${after}`,
    ).toHaveCount(0);
    await expect(
      ranking.selectedRows,
      `no row selected after ${after}`,
    ).toHaveCount(0);
    await expect(
      ranking.row(title, item),
      `${item} keeps focus after ${after}`,
    ).toBeFocused();
    await ranking.expectTablesSideBySide();
  };

  await ranking.goto({ leagues: [league.name], rankBy: league.name });
  await ranking.itemRow("Risers", "item-0").click();
  await expect(ranking.overviewPanel.overview("item-0")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(ranking.overviewPanel.overview("item-1")).toBeVisible();

  await page.keyboard.press("Escape");

  await closedOn("Fallers", "item-1", "Esc");

  await ranking.itemRow("Risers", "item-0").click();
  await ranking.overviewPanel.overviewCloseButton("item-0").click();

  await closedOn("Risers", "item-0", 'the "×"');
});

test('a late item\'s lane reads "no data" before its first point, a short League\'s line and lane end at its last day marked "day 2 of 3", and a League where the item is not traded has no line and a lane reading "Not traded"', async ({
  page,
  seedLeague,
}) => {
  // Day 0s older than every other flow's, so they never take over their default selection while all run in parallel.
  // item-0 rises from Day 0 through day 3 in `rankBy`; item-1 sets each other League's days, so its reach never hangs on item-0.
  const rankBy = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2090-02-15"),
      histories: oneRiserOneFaller,
    }),
  );
  const late = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2090-02-01"),
      histories: [
        [
          { day: 2, rate: 1, volume: 100 },
          { day: 3, rate: 1.4, volume: 100 },
        ],
        daily([1, 0.9, 0.7, 0.5]),
      ],
    }),
  );
  const short = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2090-01-15"),
      histories: oneRiserOneFallerToDayTwo,
    }),
  );
  const notTraded = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2090-01-01"),
      histories: [[], daily([1, 0.9, 0.7, 0.5])],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [rankBy.name, late.name, short.name, notTraded.name],
    rankBy: rankBy.name,
  });
  await ranking.itemRow("Risers", "item-0").click();

  await expect(ranking.overviewPanel.coverageLanes("item-0")).toHaveCount(4);
  await expect(
    ranking.overviewPanel.coverageLane("item-0", late.name),
  ).toContainText("no data");
  await expect(
    ranking.overviewPanel.coverageLane("item-0", short.name),
  ).toContainText("day 2 of 3");
  await expect(
    ranking.overviewPanel.coverageLane("item-0", notTraded.name),
  ).toContainText("Not traded");
  await expect(
    ranking.overviewPanel.coverageLane("item-0", rankBy.name),
  ).not.toContainText(/no data|day \d+ of \d+|Not traded/);
  await expect(ranking.overviewPanel.chartLines("item-0")).toHaveCount(3);
  await expect(
    await ranking.overviewPanel.chartLine("item-0", notTraded.name),
    "no line where item-0 is not traded",
  ).toHaveCount(0);

  const full = await ranking.overviewPanel.chartLineSpan("item-0", rankBy.name);
  expect(full.from, `the line of ${rankBy.name} starts on Day 0`).toBeCloseTo(
    0,
    1,
  );
  expect(full.to, `the line of ${rankBy.name} runs to day 3`).toBeCloseTo(1, 1);
  expect(
    (await ranking.overviewPanel.chartLineSpan("item-0", late.name)).from,
    "the late line starts at its first point, day 2",
  ).toBeCloseTo(2 / 3, 1);
  expect(
    (await ranking.overviewPanel.coverageLaneSpan("item-0", late.name)).from,
    "the late lane is drawn from day 2, after its no data",
  ).toBeCloseTo(2 / 3, 1);
  expect(
    (await ranking.overviewPanel.coverageLaneSpan("item-0", short.name)).to,
    "the short lane ends at its last day, day 2",
  ).toBeCloseTo(2 / 3, 1);
  expect(
    (await ranking.overviewPanel.chartLineSpan("item-0", short.name)).to,
    "the short line ends at its last day, day 2",
  ).toBeCloseTo(2 / 3, 1);
});

test('with one League selected, the verdict reads "Only {league} selected" instead of a count across leagues, and the chart draws one line', async ({
  page,
  seedLeague,
}) => {
  // Day 0 older than every other flow's, so it never takes over their default selection while all run in parallel.
  const only = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2091-12-01"),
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
  // Day 0s older than every other flow's, so they never take over their default selection while all run in parallel.
  // item-1 falls in `rankBy` and `alsoFell` and rises in `rose`, each time from a different rate, at a different volume and to a different rank.
  const rankBy = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2089-09-01"),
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
      start: known("2089-06-01"),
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
      start: known("2089-03-01"),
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
  ).toHaveText(["Sep 1, 2089", "day 0", "4", "2", "-50%", "▼1", "1.5K"]);
  await expect(
    ranking.overviewPanel.factsRow("item-1", alsoFell.name).getByRole("cell"),
  ).toHaveText(["Jun 1, 2089", "day 0", "10", "7.5", "-25%", "▼2", "250"]);
  await expect(
    ranking.overviewPanel.factsRow("item-1", rose.name).getByRole("cell"),
  ).toHaveText(["Mar 1, 2089", "day 0", "0.5", "0.8", "+60%", "▲2", "100"]);
});
