import {
  changeLeagueData,
  markItemSynced,
  realmLeagueNames,
  recordRealmListing,
  storeHistory,
  withRealmEmptied,
} from "./backend/leagues";
import {
  corePair,
  daily,
  flipOnDayThree,
  known,
  leagueWithItems,
  oneRiserOneFaller,
  oneRiserOneFallerToDayTwo,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

// The flows here share the local database's Realms; running them in order keeps one flow's seed out of another's answer.
test.describe.configure({ mode: "default" });

test("a first open with no League synced for the Realm says the first sync is on its way in place of the tables", async ({
  page,
}) => {
  const ranking = new RankingPage(page);
  const nothingSynced = page
    .getByText(
      "No leagues synced yet. The first sync starts within 30 minutes.",
      { exact: true },
    )
    .filter({ visible: true });

  // The ranking flows seed poe1 too, so it is emptied only once their seeds are gone, and stays closed to new seeds while the page renders.
  await withRealmEmptied("poe1", async () => {
    // Other worktrees' runs share the local database; a League written into the Realm meanwhile stops the flow here, not on the screen.
    expect(
      await realmLeagueNames("poe1"),
      "the Realm still held Leagues after it was emptied",
    ).toEqual([]);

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
      leagueWithItems({
        realm: "poe1",
        standing: "current",
        listed: 5,
        synced: 2,
        start: known("2100-03-01"),
        histories: oneRiserOneFaller,
      }),
    );
    expect(
      await realmLeagueNames("poe1"),
      "another League sits in the Realm beside the filling one",
    ).toEqual([filling.name]);
    const incomplete = page
      .getByText(`Ranking incomplete: ${filling.name} is still syncing.`, {
        exact: true,
      })
      .filter({ visible: true });

    await ranking.goto();

    await expect(ranking.rankByTabSync(filling.name)).toHaveText(
      "2/5 items synced",
    );
    const picker = await ranking.openLeagues();
    await expect(
      picker.getByRole("checkbox", { name: filling.name, exact: true }),
    ).toHaveAccessibleDescription("2/5 items synced");
    await page.keyboard.press("Escape");

    await expect(incomplete).toBeVisible();
    await expect(ranking.itemRow("Risers", "item-0")).toBeVisible();
    await ranking.expectAboveTables(incomplete);

    await markItemSynced({
      realm: "poe1",
      name: filling.name,
      itemId: "item-2",
      at: new Date(),
    });

    // The page polls the sync status every 10 seconds, so the risen count lands within one poll and a margin.
    await expect(ranking.rankByTabSync(filling.name)).toHaveText(
      "3/5 items synced",
      { timeout: 20_000 },
    );
  });
});

test("a sync cut short leaves the captured items ranked and the tab at its last items-synced count across polls, and a League whose Day 0 is not known waits for its first day of history in place of the tables", async ({
  page,
  seedLeague,
}) => {
  const ranking = new RankingPage(page);
  // Up to two poll periods pass on top of the page loads.
  test.setTimeout(60_000);

  // The ranking flows seed poe1 with newer current Leagues, so it is emptied and held for this flow's League to be the default "Rank by".
  await withRealmEmptied("poe1", async () => {
    const cutShort = await seedLeague(
      leagueWithItems({
        realm: "poe1",
        standing: "current",
        listed: 5,
        synced: 2,
        start: known("2100-03-01"),
        histories: oneRiserOneFaller,
      }),
    );
    expect(
      await realmLeagueNames("poe1"),
      "another League sits in the Realm beside the cut-short one",
    ).toEqual([cutShort.name]);

    await ranking.goto();

    await expect(ranking.itemRow("Risers", "item-0")).toBeVisible();
    await expect(ranking.itemRow("Fallers", "item-1")).toBeVisible();
    await expect(ranking.rankByTabSync(cutShort.name)).toHaveText(
      "2/5 items synced",
    );

    await ranking.waitForSyncPollApplied();

    await expect(ranking.rankByTabSync(cutShort.name)).toHaveText(
      "2/5 items synced",
    );
    await expect(ranking.itemRow("Risers", "item-0")).toBeVisible();
    await expect(ranking.itemRow("Fallers", "item-1")).toBeVisible();

    const waiting = await seedLeague(
      leagueWithItems({
        realm: "poe1",
        standing: "current",
        listed: 3,
        synced: 0,
        start: { kind: "awaiting-day-zero", corePair },
      }),
    );
    const waitingNote = ranking
      .tablesColumn()
      .getByText(`Waiting for ${waiting.name}'s first day of history.`, {
        exact: true,
      });

    await ranking.goto({ leagues: [waiting.name], rankBy: waiting.name });

    await expect(ranking.rankByTab(waiting.name)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(ranking.table("Risers")).toHaveCount(0);
    await expect(ranking.table("Fallers")).toHaveCount(0);
    await expect(waitingNote).toBeVisible();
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
        histories: oneRiserOneFallerToDayTwo,
        dataChangedAt: new Date(Date.now() - 3_600_000),
      }),
    );
    expect(
      await realmLeagueNames("poe1"),
      "another League sits in the Realm beside the live one",
    ).toEqual([live.name]);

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
    await ranking.expectAboveTables(ranking.newDataNotice);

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
        histories: oneRiserOneFallerToDayTwo,
        dataChangedAt: new Date(Date.now() - 3_600_000),
      }),
    );
    expect(
      await realmLeagueNames("poe1"),
      "another League sits in the Realm beside the live one",
    ).toEqual([live.name]);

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

test("a fully synced current League's tab drops the items-synced label and reads how old its data is, in minutes, then hours past 60 minutes, then days past 24 hours, while an ended League's tab reads no age", async ({
  page,
  seedLeague,
}) => {
  const ranking = new RankingPage(page);
  const minute = 60_000;
  const live = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2100-03-01"),
      histories: oneRiserOneFaller,
      dataChangedAt: new Date(Date.now() - 5 * minute),
    }),
  );
  const ended = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2099-03-01"),
      histories: oneRiserOneFaller,
      dataChangedAt: new Date(Date.now() - 5 * minute),
    }),
  );

  await ranking.goto({ leagues: [live.name, ended.name], rankBy: live.name });

  await expect(ranking.rankByTabSync(live.name)).toHaveText(
    "Updated 5 min ago",
  );
  await expect(ranking.rankByTab(live.name)).not.toContainText("items synced");
  await expect(ranking.rankByTab(ended.name)).toBeVisible();
  await expect(ranking.rankByTabSync(ended.name)).toHaveCount(0);

  await changeLeagueData({
    realm: "poe1",
    name: live.name,
    at: new Date(Date.now() - 3 * 60 * minute),
  });

  // The page polls the sync status every 10 seconds, so the new age lands within one poll and a margin.
  await expect(ranking.rankByTabSync(live.name)).toHaveText("Updated 3 h ago", {
    timeout: 20_000,
  });

  await changeLeagueData({
    realm: "poe1",
    name: live.name,
    at: new Date(Date.now() - 2 * 24 * 60 * minute),
  });

  await expect(ranking.rankByTabSync(live.name)).toHaveText("Updated 2 d ago", {
    timeout: 20_000,
  });
});

test('a PoE 2 League poe.ninja no longer lists stays in the Leagues picker under "Ended", and ranking by it still shows the risers and fallers captured before it was dropped', async ({
  page,
  seedLeague,
}) => {
  const ranking = new RankingPage(page);
  const anHour = 60 * 60 * 1000;

  // Recording a listing marks every unnamed League of the Realm ended, so poe2 is emptied and held while this flow records one.
  await withRealmEmptied("poe2", async () => {
    const dropped = await seedLeague(
      leagueWithItems({
        realm: "poe2",
        standing: "current",
        listed: 2,
        synced: 2,
        start: known("2099-09-01"),
        histories: oneRiserOneFaller,
        dataChangedAt: new Date(Date.now() - anHour),
      }),
    );
    // The same items moving the other way, so the tables tell which League ranks them.
    const stillListed = await seedLeague(
      leagueWithItems({
        realm: "poe2",
        standing: "current",
        listed: 2,
        synced: 2,
        start: known("2100-03-01"),
        histories: [daily([1, 0.9, 0.8, 0.75]), daily([1, 1.1, 1.2, 1.3])],
        dataChangedAt: new Date(Date.now() - anHour),
      }),
    );
    expect(
      await realmLeagueNames("poe2"),
      "another League sits in the Realm beside this flow's two",
    ).toEqual([dropped.name, stillListed.name].sort());

    await recordRealmListing({ realm: "poe2", current: [stillListed.name] });

    await ranking.goto();
    await ranking.segment("Realm", "PoE 2").click();
    await expect(ranking.rankByTab(stillListed.name)).toHaveAttribute(
      "aria-selected",
      "true",
    );

    const picker = await ranking.openLeagues();
    const ended = ranking.leaguesGroup(picker, "Ended");
    const current = ranking.leaguesGroup(picker, "Current");
    await expect(
      ended.getByRole("checkbox", { name: dropped.name, exact: true }),
    ).toBeVisible();
    await expect(
      current.getByRole("checkbox", { name: stillListed.name, exact: true }),
    ).toBeVisible();
    await expect(
      current.getByRole("checkbox", { name: dropped.name, exact: true }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");

    await ranking.rankByTab(dropped.name).click();

    await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/]);
    await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-1/]);
    await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText(
      "+100%",
    );
    await expect(await ranking.cell("Fallers", "item-1", "Change")).toHaveText(
      "-50%",
    );
  });
});
