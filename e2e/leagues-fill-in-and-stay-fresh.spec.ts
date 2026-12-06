import { realmLeagueNames, withRealmEmptied } from "./backend/leagues";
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
