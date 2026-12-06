import { dayZeros } from "./data/day-zero";
import {
  daily,
  known,
  leagueWithItems,
  oneRiserOneFaller,
  oneRiserOneFallerToDayTwo,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

test("a – chip for an item not traded in another selected League carries the hint Not traded in that League, one under its volume floor does not", async ({
  page,
  seedLeague,
}) => {
  const [rankByDay, otherDay] = dayZeros(2);
  const rankBy = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(rankByDay),
      histories: [daily([1, 1.2, 1.5, 2]), daily([1, 1.1, 1.2, 1.3])],
    }),
  );
  // item-0 is listed with no trade here; item-1 trades under the volume floor of 10 a day.
  const other = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(otherDay),
      histories: [[], daily([1, 1.1, 1.2, 1.3], 5)],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [rankBy.name, other.name],
    rankBy: rankBy.name,
  });

  const underFloor = await ranking.cell("Risers", "item-1", other.name);
  await expect(underFloor).toHaveText("–");
  await expect(underFloor.getByTitle("Not traded in")).toHaveCount(0);

  const notTraded = await ranking.cell("Risers", "item-0", other.name);
  await expect(
    notTraded.getByTitle(`Not traded in ${other.name}`, { exact: true }),
  ).toHaveText("–");
});

test("a late item's row reads from day {its first day} and its sparkline starts there, while an item trading from day 0 carries no such tag", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  // item-1 has no history for days 0 and 1: it starts trading on League day 2.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(dayZero),
      histories: [daily([1, 1.2, 1.4, 1.6]), daily([1, 1, 1, 1.5]).slice(2)],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  const late = ranking.row("Risers", "item-1");
  await expect(late.getByText("from day 2", { exact: true })).toBeVisible();
  const lateSparkline = late.getByRole("img", {
    name: "item-1 rate, day 2 to 3",
    exact: true,
  });
  await expect(lateSparkline).toBeVisible();

  // The Window runs day 0 to 3 across the sparkline's width, so a line that starts at day 2 begins past its middle.
  const window = await lateSparkline.boundingBox();
  const drawn = await lateSparkline.locator("path").boundingBox();
  expect(window, "the late item's sparkline has no box").not.toBeNull();
  expect(drawn, "the late item's sparkline draws no line").not.toBeNull();
  if (window === null || drawn === null) return;
  expect(
    drawn.x - window.x,
    "the late item's line starts at day 2, not at day 0",
  ).toBeGreaterThan(window.width / 2);

  const onTime = ranking.row("Risers", "item-0");
  await expect(
    onTime.getByRole("img", { name: "item-0 rate, day 0 to 3", exact: true }),
  ).toBeVisible();
  await expect(onTime.getByText(/from day/)).toHaveCount(0);
});

test("a League with fewer League days than Up to day reads day {last} of {N} on its Rank by tab and on the rank chips pointing to it, a League reaching day N carries no such text", async ({
  page,
  seedLeague,
}) => {
  const [youngDay, fullDay] = dayZeros(2);
  const young = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(youngDay),
      histories: [daily([1, 1.2]), daily([1, 0.9])],
    }),
  );
  const full = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(fullDay),
      histories: oneRiserOneFaller,
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [young.name, full.name], rankBy: full.name });

  await expect(
    ranking.rankByTab(young.name).getByText("day 1 of 3", { exact: true }),
  ).toBeVisible();
  await expect(ranking.rankByTab(full.name)).toHaveText(full.name);

  // item-0 is the only riser in the young League over its days 0 and 1, so it ranks first there.
  const chip = await ranking.cell("Risers", "item-0", young.name);
  await expect(chip.getByText("day 1 of 3", { exact: true })).toBeVisible();
  await expect(chip).toHaveText(/^▲1\s*day 1 of 3$/);
});

test('a late item\'s lane reads "no data" before its first point, a short League\'s line and lane end at its last day marked "day 2 of 3", and a League where the item is not traded has no line and a lane reading "Not traded"', async ({
  page,
  seedLeague,
}) => {
  const [rankByDay, lateDay, shortDay, notTradedDay] = dayZeros(4);
  // item-0 rises from Day 0 through day 3 in `rankBy`; item-1 sets each other League's days, so its reach never hangs on item-0.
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
  const late = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(lateDay),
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
      start: known(shortDay),
      histories: oneRiserOneFallerToDayTwo,
    }),
  );
  const notTraded = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(notTradedDay),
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
