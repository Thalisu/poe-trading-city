import type { Page } from "@playwright/test";
import {
  daily,
  known,
  leagueWithItems,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

test("switching the Realm to PoE 2 resets the Leagues to its current and previous ones ranked by the current one, lists its types and ranks its items", async ({
  page,
  seedLeague,
}) => {
  // Day 0s in the future yet older than every League scan-the-ranking seeds, so its fresh-visit default holds while both run in parallel.
  const poe1Current = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2096-06-01"),
      histories: oneRiserOneFaller,
      itemPrefix: "poe1-item",
    }),
  );
  const poe1Previous = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2096-03-01"),
      histories: oneRiserOneFaller,
      itemPrefix: "poe1-item",
    }),
  );
  // Day 0s past any League a real sync stored in poe2, so these are the Realm's newest current and ended ones.
  const poe2Current = await seedLeague(
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2100-03-01"),
      histories: oneRiserOneFaller,
      itemPrefix: "poe2-item",
    }),
  );
  const poe2Previous = await seedLeague(
    leagueWithItems({
      realm: "poe2",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2099-12-01"),
      histories: oneRiserOneFaller,
      itemPrefix: "poe2-item",
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto();

  await ranking.segment("Realm", "PoE 2").click();

  await expect(ranking.activeRankByTab()).toHaveAccessibleName(
    poe2Current.name,
  );

  const leagues = await ranking.openLeagues();
  await expect(
    leagues.getByRole("checkbox", { name: poe2Current.name, exact: true }),
  ).toBeChecked();
  await expect(
    leagues.getByRole("checkbox", { name: poe2Previous.name, exact: true }),
  ).toBeChecked();
  await expect(leagues.getByRole("checkbox", { checked: true })).toHaveCount(2);
  await expect(
    leagues.getByRole("checkbox", { name: poe1Current.name, exact: true }),
  ).toHaveCount(0);
  await expect(
    leagues.getByRole("checkbox", { name: poe1Previous.name, exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  await expect(
    ranking.typeSelect.getByRole("option", { name: "Runes", exact: true }),
  ).toBeAttached();
  await expect(
    ranking.typeSelect.getByRole("option", { name: "Soul Cores", exact: true }),
  ).toBeAttached();
  await expect(
    ranking.typeSelect.getByRole("option", {
      name: "Divination Card",
      exact: true,
    }),
  ).toHaveCount(0);

  // A full list of rows, so no PoE 1 item survives whichever PoE 1 Leagues the fresh visit ranked.
  await expect(ranking.table("Risers").getByRole("rowheader")).toHaveText([
    /poe2-item-0/,
  ]);
  await expect(ranking.table("Fallers").getByRole("rowheader")).toHaveText([
    /poe2-item-1/,
  ]);
});

test("picking Chaos as Base currency recomputes every Change and sparkline in chaos and re-sorts the Risers and the Fallers", async ({
  page,
  seedLeague,
}) => {
  // A Day 0 older than every League the other flows seed, so it never takes over their fresh-visit default.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known("2095-12-01"),
      // Rates in divine. Divine doubles against chaos over the Window, so every item gains twice as much in chaos,
      // except item-1, first traded on day 2, which only catches divine's rise from 160 to 200 chaos.
      histories: [
        daily([1, 1.1, 1.2, 1.5]),
        [
          { day: 2, rate: 1, volume: 100 },
          { day: 3, rate: 1.6, volume: 100 },
        ],
        daily([1, 0.9, 0.8, 0.75]),
        daily([1, 0.8, 0.6, 0.4]),
      ],
      secondaryHistory: daily(
        [100, 125, 160, 200].map((divineInChaos) => 1 / divineInChaos),
      ),
    }),
  );
  const ranking = new RankingPage(page);
  // The seeded items only: the chaos item itself ranks among them too.
  const risers = ranking.rowHeaders("Risers").filter({ hasText: "item-" });
  const fallers = ranking.rowHeaders("Fallers").filter({ hasText: "item-" });

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  await expect(risers).toHaveText([/item-1/, /item-0/]);
  await expect(fallers).toHaveText([/item-3/, /item-2/]);

  await ranking.segment("Base currency", "Chaos").click();

  await expect(risers).toHaveText([/item-0/, /item-1/, /item-2/]);
  await expect(fallers).toHaveText([/item-3/]);
  await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText(
    "+200%",
  );
  await expect(await ranking.cell("Risers", "item-1", "Change")).toHaveText(
    "+100%",
  );
  await expect(await ranking.cell("Risers", "item-2", "Change")).toHaveText(
    "+50%",
  );
  await expect(await ranking.cell("Fallers", "item-3", "Change")).toHaveText(
    "-20%",
  );
  // item-2 falls in divine yet rises in chaos, so its line now ends at its highest rate.
  await expect
    .poll(() => ranking.sparklineEnd("Risers", "item-2"))
    .toBeLessThan(0.5);
});

test("the PoE 1 Type select lists PoE 1's types, and picking Essence ranks every Essence item of the League and no Currency item", async ({
  page,
  seedLeague,
}) => {
  // A Day 0 older than every League the other flows seed, so it never takes over their fresh-visit default.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 6,
      synced: 6,
      start: known("2095-09-01"),
      // item-0 and item-1 are Currency, one rising and one falling; item-2 to item-5 are Essence, two rising and two falling.
      types: [
        "Currency",
        "Currency",
        "Essence",
        "Essence",
        "Essence",
        "Essence",
      ],
      histories: [
        ...oneRiserOneFaller,
        daily([1, 1.4, 1.8, 2]),
        daily([1, 1.1, 1.3, 1.5]),
        daily([1, 0.8, 0.6, 0.4]),
        daily([1, 0.95, 0.9, 0.8]),
      ],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  for (const type of ["Currency", "Fragment", "Essence", "Divination Card"]) {
    await expect(
      ranking.typeSelect.getByRole("option", { name: type, exact: true }),
    ).toBeAttached();
  }
  await expect(
    ranking.typeSelect.getByRole("option", { name: "Runes", exact: true }),
  ).toHaveCount(0);

  await ranking.typeSelect.selectOption({ label: "Essence" });

  // Full lists of rows, so neither table drops an Essence item nor keeps a Currency one.
  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-2/, /item-3/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-4/, /item-5/]);
});

test('the Leagues picker groups its Leagues under "Current" and "Ended", and checking or unchecking a League adds or removes its "Rank by" tab and chip column', async ({
  page,
  seedLeague,
}) => {
  // Day 0s older than every League the other flows seed, so none of these takes over their fresh-visit default.
  const current = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2095-06-01"),
      histories: oneRiserOneFaller,
    }),
  );
  const ended = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2095-03-01"),
      histories: oneRiserOneFaller,
    }),
  );
  const hardcoreTwin = await seedLeague({
    ...leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2095-03-01"),
      histories: oneRiserOneFaller,
    }),
    name: `Hardcore ${ended.name}`,
  });
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [current.name, ended.name],
    rankBy: current.name,
  });

  const leagues = await ranking.openLeagues();
  const currentGroup = ranking.leaguesGroup(leagues, "Current");
  const endedGroup = ranking.leaguesGroup(leagues, "Ended");
  await expect(currentGroup).toHaveText(/^Current/);
  await expect(
    currentGroup.getByRole("checkbox", { name: current.name, exact: true }),
  ).toBeChecked();
  await expect(
    currentGroup.getByRole("checkbox", { name: ended.name, exact: true }),
  ).toHaveCount(0);
  await expect(
    currentGroup.getByRole("checkbox", {
      name: hardcoreTwin.name,
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(endedGroup).toHaveText(/^Ended/);
  await expect(
    endedGroup.getByRole("checkbox", { name: ended.name, exact: true }),
  ).toBeChecked();
  await expect(
    endedGroup.getByRole("checkbox", { name: hardcoreTwin.name, exact: true }),
  ).not.toBeChecked();
  await expect(
    endedGroup.getByRole("checkbox", { name: current.name, exact: true }),
  ).toHaveCount(0);

  await leagues
    .getByRole("checkbox", { name: hardcoreTwin.name, exact: true })
    .check();

  await expect(ranking.rankByTab(hardcoreTwin.name)).toBeVisible();
  await expect(ranking.columnHeader("Risers", hardcoreTwin.name)).toBeVisible();
  await expect(
    ranking.columnHeader("Fallers", hardcoreTwin.name),
  ).toBeVisible();
  await expect(ranking.rankByTab(ended.name)).toBeVisible();
  await expect(ranking.columnHeader("Risers", ended.name)).toBeVisible();
  await expect(ranking.columnHeader("Fallers", ended.name)).toBeVisible();

  await leagues
    .getByRole("checkbox", { name: ended.name, exact: true })
    .uncheck();

  // The address holds the selection the tabs and tables render, so once it drops the League they have re-rendered without it.
  await expect(page).toHaveURL(
    (url) => !url.searchParams.getAll("league").includes(ended.name),
  );
  await expect(ranking.activeRankByTab()).toHaveAccessibleName(current.name);
  await expect(ranking.rankByTab(hardcoreTwin.name)).toBeVisible();
  await expect(ranking.columnHeader("Risers", hardcoreTwin.name)).toBeVisible();
  await expect(
    ranking.columnHeader("Fallers", hardcoreTwin.name),
  ).toBeVisible();
  await expect(ranking.rankByTab(ended.name)).toHaveCount(0);
  await expect(ranking.columnHeader("Risers", ended.name)).toHaveCount(0);
  await expect(ranking.columnHeader("Fallers", ended.name)).toHaveCount(0);
});

test('setting "Up to day" to 7 recomputes every Change from Day 0 to League day 7 and re-ranks the Risers and the Fallers by it', async ({
  page,
  seedLeague,
}) => {
  // A Day 0 older than every League the other flows seed, so it never takes over their fresh-visit default.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 3,
      synced: 3,
      start: known("2094-12-01"),
      // Eight League days, so the stepper reaches day 7. item-0 leads the Risers at day 3 yet falls by day 7;
      // item-1 trails it at day 3 and leads at day 7; item-2 falls hardest at day 3 and recovers part of it by day 7.
      histories: [
        daily([1, 1.5, 2, 3, 2.5, 2, 1.5, 0.5]),
        daily([1, 1.1, 1.2, 1.5, 2, 3, 3.5, 4]),
        daily([1, 0.8, 0.6, 0.4, 0.5, 0.6, 0.7, 0.8]),
      ],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/, /item-1/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-2/]);

  await ranking.upToDay.fill("7");

  await expect(ranking.columnHeader("Risers", "Day 0–7")).toBeVisible();
  await expect(ranking.columnHeader("Fallers", "Day 0–7")).toBeVisible();
  // Full lists of rows, so item-0 has left the Risers for the Fallers rather than showing in both.
  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-1/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-0/, /item-2/]);
  await expect(await ranking.cell("Risers", "item-1", "Change")).toHaveText(
    "+300%",
  );
  await expect(await ranking.cell("Fallers", "item-0", "Change")).toHaveText(
    "-50%",
  );
  await expect(await ranking.cell("Fallers", "item-2", "Change")).toHaveText(
    "-20%",
  );
});

test('clicking another League\'s "Rank by" tab ranks the Risers and the Fallers by that League, and the chip columns show every other selected League', async ({
  page,
  seedLeague,
}) => {
  // Day 0s older than every League the other flows seed, so none of these takes over their fresh-visit default.
  // The same four items in each League, ranked in a different order by each: A ranks item-0 over item-1 and item-2 over item-3,
  // B the other way round in both tables, and C with Changes of its own.
  const leagueA = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known("2094-09-01"),
      histories: [
        daily([1, 1.2, 1.5, 2]),
        daily([1, 1.1, 1.3, 1.5]),
        daily([1, 0.9, 0.7, 0.5]),
        daily([1, 0.95, 0.9, 0.8]),
      ],
    }),
  );
  const leagueB = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known("2094-06-01"),
      histories: [
        daily([1, 1.1, 1.2, 1.25]),
        daily([1, 1.5, 2, 3]),
        daily([1, 0.95, 0.92, 0.9]),
        daily([1, 0.8, 0.5, 0.25]),
      ],
    }),
  );
  const leagueC = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known("2094-03-01"),
      histories: [
        daily([1, 2, 3, 4]),
        daily([1, 1.05, 1.08, 1.1]),
        daily([1, 0.8, 0.6, 0.4]),
        daily([1, 0.98, 0.96, 0.95]),
      ],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [leagueA.name, leagueB.name, leagueC.name],
    rankBy: leagueA.name,
  });

  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/, /item-1/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-2/, /item-3/]);

  await ranking.rankByTab(leagueB.name).click();

  await expect(ranking.activeRankByTab()).toHaveAccessibleName(leagueB.name);
  // Full lists of rows, in B's order rather than A's.
  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-1/, /item-0/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-3/, /item-2/]);
  await expect(await ranking.cell("Risers", "item-1", "Change")).toHaveText(
    "+200%",
  );
  await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText(
    "+25%",
  );
  await expect(await ranking.cell("Fallers", "item-3", "Change")).toHaveText(
    "-75%",
  );
  await expect(await ranking.cell("Fallers", "item-2", "Change")).toHaveText(
    "-10%",
  );
  for (const table of ["Risers", "Fallers"] as const) {
    await expect(ranking.columnHeader(table, leagueA.name)).toBeVisible();
    await expect(ranking.columnHeader(table, leagueC.name)).toBeVisible();
    await expect(ranking.columnHeader(table, leagueB.name)).toHaveCount(0);
  }
});

test('unchecking the "Rank by" League moves "Rank by" to the first League still selected, and unchecking the rest shows Select a league to see its ranking. with a way back to the Leagues picker', async ({
  page,
  seedLeague,
}) => {
  // Day 0s older than every League the other flows seed, so none of these takes over their fresh-visit default.
  // B's Day 0 is later than C's, so B lists before C among the ended Leagues. The same four items in each League:
  // A and C rank item-0 over item-1 and item-2 over item-3, B the other way round in both tables, so only B's ranking reads B's order.
  const leagueA = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known("2093-12-01"),
      histories: [
        daily([1, 1.2, 1.5, 2]),
        daily([1, 1.1, 1.3, 1.5]),
        daily([1, 0.9, 0.7, 0.5]),
        daily([1, 0.95, 0.9, 0.8]),
      ],
    }),
  );
  const leagueB = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 4,
      synced: 4,
      start: known("2093-09-01"),
      histories: [
        daily([1, 1.1, 1.2, 1.25]),
        daily([1, 1.5, 2, 3]),
        daily([1, 0.95, 0.92, 0.9]),
        daily([1, 0.8, 0.5, 0.25]),
      ],
    }),
  );
  const leagueC = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 4,
      synced: 4,
      start: known("2093-06-01"),
      histories: [
        daily([1, 2, 3, 4]),
        daily([1, 1.05, 1.08, 1.1]),
        daily([1, 0.8, 0.6, 0.4]),
        daily([1, 0.98, 0.96, 0.95]),
      ],
    }),
  );
  const ranking = new RankingPage(page);
  const emptyRanking = page
    .getByText("Select a league to see its ranking.", { exact: true })
    .filter({ visible: true });

  await ranking.goto({
    leagues: [leagueA.name, leagueB.name, leagueC.name],
    rankBy: leagueA.name,
  });

  const leagues = await ranking.openLeagues();
  await leagues
    .getByRole("checkbox", { name: leagueA.name, exact: true })
    .uncheck();

  // The address holds the selection the tabs and tables render, so once it drops the League they have re-rendered without it.
  await expect(page).toHaveURL(
    (url) => !url.searchParams.getAll("league").includes(leagueA.name),
  );
  await expect(ranking.activeRankByTab()).toHaveAccessibleName(leagueB.name);
  await expect(ranking.rankByTab(leagueA.name)).toHaveCount(0);
  // Full lists of rows, in B's order rather than the order A and C share.
  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-1/, /item-0/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-3/, /item-2/]);
  await expect(await ranking.cell("Risers", "item-1", "Change")).toHaveText(
    "+200%",
  );
  await expect(await ranking.cell("Fallers", "item-3", "Change")).toHaveText(
    "-75%",
  );
  for (const table of ["Risers", "Fallers"] as const) {
    await expect(ranking.columnHeader(table, leagueC.name)).toBeVisible();
    await expect(ranking.columnHeader(table, leagueA.name)).toHaveCount(0);
    await expect(ranking.columnHeader(table, leagueB.name)).toHaveCount(0);
  }

  await leagues
    .getByRole("checkbox", { name: leagueB.name, exact: true })
    .uncheck();
  await leagues
    .getByRole("checkbox", { name: leagueC.name, exact: true })
    .uncheck();

  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.getAll("league").join("|") === "" &&
      url.searchParams.has("league"),
  );
  await expect(emptyRanking).toBeVisible();
  await expect(ranking.rankByTabs).toHaveCount(0);
  await expect(ranking.table("Risers")).toHaveCount(0);
  await expect(ranking.table("Fallers")).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(leagues).toBeHidden();

  await page
    .getByRole("button", { name: "Choose leagues", exact: true })
    .click();

  await expect(
    leagues.getByRole("checkbox", { name: leagueA.name, exact: true }),
  ).toBeVisible();
  await expect(leagues.getByRole("checkbox", { checked: true })).toHaveCount(0);
});

test('reloading, going back once or opening the saved address in a new browser shows the same Base currency, "Up to day", Show low volume, "Rank by" tab, Leagues and ranking', async ({
  browser,
  page,
  seedLeague,
}) => {
  // Day 0s older than every League the other flows seed, so neither takes over their fresh-visit default.
  // Eight League days, so "Up to day" reaches 7. Divine doubles against chaos on day 7 only, so every Change up to day 7
  // reads doubled in chaos. A ranks item-0 over item-1, B the other way round; item-3 trades under the volume floor in both.
  const divineDoublesOnDay7 = daily(
    [100, 100, 100, 100, 100, 100, 100, 200].map(
      (divineInChaos) => 1 / divineInChaos,
    ),
  );
  const flatTo = (last: number, volume?: number) =>
    daily([1, 1, 1, 1, 1, 1, 1, last], volume);
  const leagueA = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known("2093-03-01"),
      histories: [flatTo(1.5), flatTo(1.25), flatTo(0.25), flatTo(1.1, 5)],
      secondaryHistory: divineDoublesOnDay7,
    }),
  );
  const leagueB = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known("2092-12-01"),
      histories: [flatTo(1.25), flatTo(1.5), flatTo(0.25), flatTo(1.1, 5)],
      secondaryHistory: divineDoublesOnDay7,
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [leagueA.name, leagueB.name],
    rankBy: leagueA.name,
  });

  // Each change writes the address the next one builds on, so each waits for its own to land first.
  await ranking.segment("Base currency", "Chaos").click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("base") === "chaos",
  );
  await ranking.upToDay.fill("7");
  await expect(page).toHaveURL((url) => url.searchParams.get("upTo") === "7");
  await ranking.toggleLowVolume();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("lowVolume") === "shown",
  );
  await ranking.rankByTab(leagueB.name).click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("rankBy") === leagueB.name,
  );
  const savedAddress = page.url();

  // Every selection made above, with the tables ranked by `rankBy` in chaos from Day 0 to League day 7, low volume shown.
  const expectSelection = async (onPage: Page, rankBy: "A" | "B") => {
    const on = new RankingPage(onPage);
    const [first, second] =
      rankBy === "A" ? ["item-0", "item-1"] : ["item-1", "item-0"];
    await expect(on.segment("Base currency", "Chaos")).toBeChecked();
    await expect(on.upToDay).toHaveValue("7");
    await expect(on.lowVolumeSwitch).toBeChecked();
    await expect(on.activeRankByTab()).toHaveAccessibleName(
      rankBy === "A" ? leagueA.name : leagueB.name,
    );
    const leagues = await on.openLeagues();
    await expect(
      leagues.getByRole("checkbox", { name: leagueA.name, exact: true }),
    ).toBeChecked();
    await expect(
      leagues.getByRole("checkbox", { name: leagueB.name, exact: true }),
    ).toBeChecked();
    await expect(leagues.getByRole("checkbox", { checked: true })).toHaveCount(
      2,
    );
    await onPage.keyboard.press("Escape");
    // The seeded items only: the chaos item itself ranks among them too. Full lists of rows, so the low-volume item is in.
    await expect(
      on.rowHeaders("Risers").filter({ hasText: "item-" }),
    ).toHaveText([new RegExp(first), new RegExp(second), /item-3/]);
    await expect(
      on.rowHeaders("Fallers").filter({ hasText: "item-" }),
    ).toHaveText([/item-2/]);
    await expect(on.columnHeader("Risers", "Day 0–7")).toBeVisible();
    await expect(await on.cell("Risers", first, "Change")).toHaveText("+200%");
    await expect(await on.cell("Risers", second, "Change")).toHaveText("+150%");
    await expect(await on.cell("Risers", "item-3", "Change")).toHaveText(
      "+120%",
    );
    await expect(
      on.row("Risers", "item-3").getByText("low volume", { exact: true }),
    ).toBeVisible();
    await expect(await on.cell("Fallers", "item-2", "Change")).toHaveText(
      "-50%",
    );
  };

  await ranking.reload();
  await expectSelection(page, "B");

  await page.goBack();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("rankBy") === leagueA.name,
  );
  await expectSelection(page, "A");

  const bookmark = await browser.newContext();
  try {
    const bookmarkPage = await bookmark.newPage();
    await bookmarkPage.goto(savedAddress);
    await expectSelection(bookmarkPage, "B");
  } finally {
    await bookmark.close();
  }
});
