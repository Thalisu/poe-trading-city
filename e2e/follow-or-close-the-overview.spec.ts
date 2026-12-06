import { dayZeros } from "./data/day-zero";
import { known, leagueWithItems, oneRiserOneFaller } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

test('the overview stays on the item through an "Up to day" and a "Rank by" change while it is a row, and a Type switch that drops it closes the overview and gives the tables their full width back', async ({
  page,
  seedLeague,
}) => {
  const [rankByDay, otherDay] = dayZeros(2);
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
      start: known(rankByDay),
    }),
  );
  const other = await seedLeague(
    leagueWithItems({
      ...essenceToo,
      standing: "ended",
      start: known(otherDay),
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

  await ranking.layout.expectTablesSideBySide();
});

test('Esc or "×" closes the overview, gives the tables their full width back with volume and sparkline, and leaves focus on the last selected row', async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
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

  await ranking.goto({ leagues: [league.name], rankBy: league.name });
  await ranking.itemRow("Risers", "item-0").click();
  await expect(ranking.overviewPanel.overview("item-0")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(ranking.overviewPanel.overview("item-1")).toBeVisible();

  await page.keyboard.press("Escape");

  await ranking.expectOverviewClosedOn("Fallers", "item-1", "Esc", "Day 0–3");

  await ranking.itemRow("Risers", "item-0").click();
  await ranking.overviewPanel.overviewCloseButton("item-0").click();

  await ranking.expectOverviewClosedOn(
    "Risers",
    "item-0",
    'the "×"',
    "Day 0–3",
  );
});
