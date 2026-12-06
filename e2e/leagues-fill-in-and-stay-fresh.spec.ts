import { markItemSynced, realmLeagueNames, storeHistory, withRealmEmptied } from "./backend/leagues";
import { daily, known, leagueWithItems, oneRiserOneFaller } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

// The flows here share the local database's Realms; running them in order keeps one flow's seed out of another's answer.
test.describe.configure({ mode: "default" });

test("a first open with no League synced for the Realm says the first sync is on its way in place of the tables", async ({ page }) => {
  const ranking = new RankingPage(page);
  const nothingSynced = page
    .getByText("No leagues synced yet. The first sync starts within 30 minutes.", { exact: true })
    .filter({ visible: true });

  // The ranking flows seed poe1 too, so it is emptied only once their seeds are gone, and stays closed to new seeds while the page renders.
  await withRealmEmptied("poe1", async () => {
    // Other worktrees' runs share the local database; a League written into the Realm meanwhile stops the flow here, not on the screen.
    expect(await realmLeagueNames("poe1"), "the Realm still held Leagues after it was emptied").toEqual([]);

    await ranking.goto();

    await expect(ranking.controls).toBeVisible();
    await expect(ranking.table("Risers")).toHaveCount(0);
    await expect(ranking.table("Fallers")).toHaveCount(0);
    await expect(nothingSynced).toBeVisible();
  });
});

test("a League still filling shows its items synced on its tab and in the Leagues picker, rising live as a sync run stores more, and ranks what it has under a note that it is still syncing", async ({
  page,
  seedLeague,
}) => {
  const ranking = new RankingPage(page);

  // The ranking flows seed poe1 with newer current Leagues, so it is emptied and held for this flow's League to be the default "Rank by".
  await withRealmEmptied("poe1", async () => {
    const filling = await seedLeague(
      leagueWithItems({ realm: "poe1", standing: "current", listed: 5, synced: 2, start: known("2100-03-01"), histories: oneRiserOneFaller }),
    );
    expect(await realmLeagueNames("poe1"), "another League sits in the Realm beside the filling one").toEqual([filling.name]);
    const incomplete = page.getByText(`Ranking incomplete: ${filling.name} is still syncing.`, { exact: true }).filter({ visible: true });

    await ranking.goto();

    await expect(ranking.rankByTabSync(filling.name)).toHaveText("2/5 items synced");
    const picker = await ranking.openLeagues();
    await expect(picker.getByRole("checkbox", { name: filling.name, exact: true })).toHaveAccessibleDescription("2/5 items synced");
    await page.keyboard.press("Escape");

    await expect(incomplete).toBeVisible();
    await expect(ranking.itemRow("Risers", "item-0")).toBeVisible();
    await ranking.expectAboveTables(incomplete);

    await markItemSynced({ realm: "poe1", name: filling.name, itemId: "item-2", at: new Date() });

    // The page polls the sync status every 10 seconds, so the risen count lands within one poll and a margin.
    await expect(ranking.rankByTabSync(filling.name)).toHaveText("3/5 items synced", { timeout: 20_000 });
  });
});

test("newer data stored while the ranking is open brings a notice above the tables offering to show it, and the tables keep the rows and Changes they were drawn with", async ({
  page,
  seedLeague,
}) => {
  const ranking = new RankingPage(page);

  // The ranking flows seed poe1 with newer current Leagues, so it is emptied and held for this flow's League to be the default "Rank by".
  await withRealmEmptied("poe1", async () => {
    // History through day 2 only, so the Window ends on day 2 until the day-3 points stored below, which flip both items.
    const live = await seedLeague(
      leagueWithItems({
        realm: "poe1",
        standing: "current",
        listed: 2,
        synced: 2,
        start: known("2100-03-01"),
        histories: [daily([1, 1.2, 1.5]), daily([1, 0.9, 0.7])],
        dataChangedAt: new Date(Date.now() - 3_600_000),
      }),
    );
    expect(await realmLeagueNames("poe1"), "another League sits in the Realm beside the live one").toEqual([live.name]);

    await ranking.goto();

    await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/]);
    await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-1/]);
    await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText("+50%");
    await expect(await ranking.cell("Fallers", "item-1", "Change")).toHaveText("-30%");
    await expect(ranking.newDataNotice).toHaveCount(0);

    await storeHistory({
      seed: live,
      histories: { "item-0": [{ day: 3, rate: 0.5, volume: 100 }], "item-1": [{ day: 3, rate: 2, volume: 100 }] },
      at: new Date(),
    });

    // The page polls the sync status every 10 seconds, so the notice lands within one poll and a margin.
    await expect(ranking.showNewDataButton).toBeVisible({ timeout: 20_000 });
    await expect(ranking.newDataNotice).toContainText("Newer data has synced since this ranking loaded.");
    await ranking.expectAboveTables(ranking.newDataNotice);

    await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/]);
    await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-1/]);
    await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText("+50%");
    await expect(await ranking.cell("Fallers", "item-1", "Change")).toHaveText("-30%");
  });
});
