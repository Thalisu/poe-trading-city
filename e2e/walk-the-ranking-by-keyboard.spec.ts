import { dayZeros } from "./data/day-zero";
import { fourItemsInThreeLeagues, known, leagueWithItems } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

test("the down and up keys walk the selection and the overview through the visible rows, from the end of Risers into Fallers, and stop on the first and last row", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  // item-0 rises most and item-1 less; item-2 falls most and item-3 less.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(dayZero),
      histories: fourItemsInThreeLeagues.a,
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
    await ranking.expectOverviewOn(title, item, key);
  }
});
