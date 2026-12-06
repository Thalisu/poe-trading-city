import { storeHistory } from "./backend/leagues";
import { flipOnDayThree, liveLeagueToDayTwo } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

// The flows here share the local database's Realms; running them in order keeps one flow's seed out of another's answer.
test.describe.configure({ mode: "default" });

test("newer data stored while the ranking is open brings a notice above the tables offering to show it, and the tables keep the rows and Changes they were drawn with", async ({
  page,
  withSoleLeagues,
}) => {
  const ranking = new RankingPage(page);
  const liveSeed = liveLeagueToDayTwo("poe1");

  await withSoleLeagues([liveSeed], "live", async ([live]) => {
    await ranking.goto();

    await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/]);
    await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-1/]);
    await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText(
      "+50%",
    );
    await expect(await ranking.cell("Fallers", "item-1", "Change")).toHaveText(
      "-30%",
    );
    await expect(ranking.newDataNotice).toHaveCount(0);

    await storeHistory({
      seed: live,
      histories: flipOnDayThree,
      at: new Date(),
    });

    // The page polls the sync status every 10 seconds, so the notice lands within one poll and a margin.
    await expect(ranking.showNewDataButton).toBeVisible({ timeout: 20_000 });
    await expect(ranking.newDataNotice).toContainText(
      "Newer data has synced since this ranking loaded.",
    );
    await ranking.layout.expectAboveTables(ranking.newDataNotice);

    await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/]);
    await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-1/]);
    await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText(
      "+50%",
    );
    await expect(await ranking.cell("Fallers", "item-1", "Change")).toHaveText(
      "-30%",
    );
  });
});

test('pressing "Show new data" re-ranks the tables with the newer data, keeps the opened item\'s row selected and its overview open where it moved, and removes the notice', async ({
  page,
  withSoleLeagues,
}) => {
  const ranking = new RankingPage(page);
  const liveSeed = liveLeagueToDayTwo("poe1");

  await withSoleLeagues([liveSeed], "live", async ([live]) => {
    await ranking.goto();
    await ranking.itemRow("Risers", "item-0").click();
    await ranking.expectOverviewOn("Risers", "item-0", "the click");

    await storeHistory({
      seed: live,
      histories: flipOnDayThree,
      at: new Date(),
    });

    // The page polls the sync status every 10 seconds, so the notice lands within one poll and a margin.
    await ranking.showNewDataButton.click({ timeout: 20_000 });

    await expect(ranking.rowHeaders("Risers")).toHaveText([/item-1/]);
    await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-0/]);
    await expect(await ranking.cell("Risers", "item-1", "Change")).toHaveText(
      "+100%",
    );
    await expect(await ranking.cell("Fallers", "item-0", "Change")).toHaveText(
      "-50%",
    );
    await ranking.expectOverviewOn(
      "Fallers",
      "item-0",
      'pressing "Show new data"',
    );
    await expect(ranking.newDataNotice).toHaveCount(0);
  });
});
