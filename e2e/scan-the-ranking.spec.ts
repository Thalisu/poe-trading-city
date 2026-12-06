import {
  daily,
  known,
  leagueWithItems,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

test("a fresh visit opens on PoE 1 in Divine for Currency, the current and previous leagues up to day 3 without low volume, ranked by the current league in Risers beside Fallers, nothing selected", async ({
  page,
  seedLeague,
}) => {
  // Day 0s past any League a real sync stored in poe1, so these are the Realm's newest current and ended ones.
  const current = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2100-03-01"),
      histories: oneRiserOneFaller,
    }),
  );
  const previous = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2099-12-01"),
      histories: oneRiserOneFaller,
    }),
  );
  const older = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 0,
      synced: 0,
      start: known("2099-09-01"),
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto();

  await expect(ranking.segment("Realm", "PoE 1")).toBeChecked();
  await expect(ranking.segment("Base currency", "Divine")).toBeChecked();
  await expect(ranking.typeSelect).toHaveValue("Currency");
  await expect(ranking.upToDay).toHaveValue("3");
  await expect(ranking.lowVolumeSwitch).not.toBeChecked();

  const leagues = await ranking.openLeagues();
  await expect(
    leagues.getByRole("checkbox", { name: current.name, exact: true }),
  ).toBeChecked();
  await expect(
    leagues.getByRole("checkbox", { name: previous.name, exact: true }),
  ).toBeChecked();
  await expect(
    leagues.getByRole("checkbox", { name: older.name, exact: true }),
  ).not.toBeChecked();
  await page.keyboard.press("Escape");

  await expect(ranking.activeRankByTab()).toHaveAccessibleName(current.name);

  await expect(ranking.itemRow("Risers", "item-0")).toBeVisible();
  await expect(ranking.itemRow("Fallers", "item-1")).toBeVisible();
  await expect(ranking.selectedRows).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("complementary")).toHaveCount(0);

  await ranking.expectTablesSideBySide();
});

test("each row shows the item's icon, name, Change, volume, a sparkline over the Window and one rank chip per other selected League", async ({
  page,
  seedLeague,
}) => {
  // Day 0s in the future yet older than the first scenario's, so its default selection holds while both run in parallel.
  const rankBy = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 3,
      synced: 3,
      start: known("2099-06-01"),
      histories: [
        daily([1, 1.5, 2, 2.84], 1500),
        daily([1, 1.2, 1.3, 1.5]),
        daily([1, 0.9, 0.8, 0.63]),
      ],
    }),
  );
  // item-0 rises least of three here, so it ranks third among the risers; item-2 second.
  const risersElsewhere = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 3,
      synced: 3,
      start: known("2099-03-01"),
      histories: [
        daily([1, 1.05, 1.1, 1.2]),
        daily([1, 1.3, 1.6, 1.8]),
        daily([1, 1.2, 1.4, 1.5]),
      ],
    }),
  );
  // item-0 is captured with no trade here; item-2 falls less than item-1, so it ranks second among the fallers.
  const fallersElsewhere = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 3,
      synced: 3,
      start: known("2098-12-01"),
      histories: [[], daily([1, 0.8, 0.7, 0.6]), daily([1, 0.9, 0.85, 0.8])],
    }),
  );
  const ranking = new RankingPage(page);
  // Served here so the flow never depends on poe.ninja's host being reachable: a 1x1 PNG.
  await page.route("https://poe.ninja/gen/image/**", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
        "base64",
      ),
    }),
  );

  await ranking.goto({
    leagues: [rankBy.name, risersElsewhere.name, fallersElsewhere.name],
    rankBy: rankBy.name,
  });

  const riser = ranking.row("Risers", "item-0");
  const riserArtwork = ranking.itemArtwork(riser, "item-0");
  await expect(riserArtwork).toHaveJSProperty(
    "src",
    "https://poe.ninja/gen/image/item-0.png",
  );
  await expect(riserArtwork).toHaveJSProperty("naturalWidth", 1);
  await expect(riser.getByText("item-0", { exact: true })).toBeVisible();
  await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText(
    "+184%",
  );
  await expect(await ranking.cell("Risers", "item-0", "Volume")).toHaveText(
    "1.5K",
  );
  await expect(
    riser.getByRole("img", { name: "item-0 rate, day 0 to 3", exact: true }),
  ).toBeVisible();
  await expect(
    await ranking.cell("Risers", "item-0", risersElsewhere.name),
  ).toHaveText("▲3");
  await expect(
    await ranking.cell("Risers", "item-0", fallersElsewhere.name),
  ).toHaveText("–");

  const faller = ranking.row("Fallers", "item-2");
  const fallerArtwork = ranking.itemArtwork(faller, "item-2");
  await expect(fallerArtwork).toHaveJSProperty(
    "src",
    "https://poe.ninja/gen/image/item-2.png",
  );
  await expect(fallerArtwork).toHaveJSProperty("naturalWidth", 1);
  await expect(faller.getByText("item-2", { exact: true })).toBeVisible();
  await expect(await ranking.cell("Fallers", "item-2", "Change")).toHaveText(
    "-37%",
  );
  await expect(await ranking.cell("Fallers", "item-2", "Volume")).toHaveText(
    "100",
  );
  await expect(
    faller.getByRole("img", { name: "item-2 rate, day 0 to 3", exact: true }),
  ).toBeVisible();
  await expect(
    await ranking.cell("Fallers", "item-2", risersElsewhere.name),
  ).toHaveText("▲2");
  await expect(
    await ranking.cell("Fallers", "item-2", fallersElsewhere.name),
  ).toHaveText("▼2");

  await ranking.itemRow("Risers", "item-0").click();

  const overviewArtwork = ranking.itemArtwork(
    ranking.overviewPanel.overview("item-0"),
    "item-0",
  );
  await expect(overviewArtwork).toHaveJSProperty(
    "src",
    "https://poe.ninja/gen/image/item-0.png",
  );
  await expect(overviewArtwork).toHaveJSProperty("naturalWidth", 1);
});

test("a – chip for an item not traded in another selected League carries the hint Not traded in that League, one under its volume floor does not", async ({
  page,
  seedLeague,
}) => {
  // Day 0s in the future yet older than the other scenarios', so the first one's default selection holds while all run in parallel.
  const rankBy = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2098-09-01"),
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
      start: known("2098-06-01"),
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

test("Show low volume adds the items under the volume floor at their rank, each marked low volume, and turning it off removes them again", async ({
  page,
  seedLeague,
}) => {
  // Day 0 in the future yet older than the other scenarios', so the first one's default selection holds while all run in parallel.
  // item-1 rises between item-0 and item-2 but trades under the volume floor of 10 a day.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 3,
      synced: 3,
      start: known("2098-03-01"),
      histories: [
        daily([1, 1.3, 1.6, 2]),
        daily([1, 1.2, 1.4, 1.5], 5),
        daily([1, 1.1, 1.15, 1.2]),
      ],
    }),
  );
  const ranking = new RankingPage(page);
  const riserNames = ranking.table("Risers").getByRole("rowheader");

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  await expect(riserNames).toHaveText([/item-0/, /item-2/]);

  await ranking.toggleLowVolume();

  await expect(riserNames).toHaveText([/item-0/, /item-1/, /item-2/]);
  await expect(await ranking.cell("Risers", "item-1", "#")).toHaveText("2");
  await expect(
    ranking.row("Risers", "item-1").getByText("low volume", { exact: true }),
  ).toBeVisible();

  await ranking.toggleLowVolume();

  await expect(riserNames).toHaveText([/item-0/, /item-2/]);
});

test("a late item's row reads from day {its first day} and its sparkline starts there, while an item trading from day 0 carries no such tag", async ({
  page,
  seedLeague,
}) => {
  // Day 0 in the future yet older than the other scenarios', so the first one's default selection holds while all run in parallel.
  // item-1 has no history for days 0 and 1: it starts trading on League day 2.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2097-12-01"),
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
  // Day 0s in the future yet older than the other scenarios', so the first one's default selection holds while all run in parallel.
  const young = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2097-09-01"),
      histories: [daily([1, 1.2]), daily([1, 0.9])],
    }),
  );
  const full = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known("2097-06-01"),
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

test("unchecking every selected League replaces the Risers and Fallers tables with Select a league to see its ranking.", async ({
  page,
  seedLeague,
}) => {
  // Day 0 in the future yet older than the other scenarios', so the first one's default selection holds while all run in parallel.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2097-03-01"),
      histories: oneRiserOneFaller,
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  const leagues = await ranking.openLeagues();
  await leagues
    .getByRole("checkbox", { name: league.name, exact: true })
    .click();

  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.getAll("league").join("|") === "" &&
      url.searchParams.has("league"),
  );
  await expect(
    page
      .getByText("Select a league to see its ranking.", { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(ranking.table("Risers")).toHaveCount(0);
  await expect(ranking.table("Fallers")).toHaveCount(0);
});

test("a type with no items synced for the Rank by League replaces the Risers and Fallers tables with No {type} items synced for {league} yet.", async ({
  page,
  seedLeague,
}) => {
  // Day 0 in the future yet older than the other scenarios', so the first one's default selection holds while all run in parallel.
  // Every seeded item is a Currency item, so the League holds no Divination Card synced.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2096-12-01"),
      histories: oneRiserOneFaller,
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  await ranking.typeSelect.selectOption({ label: "Divination Card" });

  await expect(
    page
      .getByText(`No Divination Card items synced for ${league.name} yet.`, {
        exact: true,
      })
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(ranking.table("Risers")).toHaveCount(0);
  await expect(ranking.table("Fallers")).toHaveCount(0);
});

test("switching the Base currency to Exalted while the Rank by League holds no Exalted Orb history replaces the Risers and Fallers tables with Exalted Orb history not synced for {league} yet.", async ({
  page,
  seedLeague,
}) => {
  // Day 0 in the future yet older than the other scenarios', so the first one's default selection holds while all run in parallel.
  // Only item-0 and item-1 are stored, so no Exalted Orb history is synced in this League.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known("2096-09-01"),
      histories: oneRiserOneFaller,
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  await ranking.segment("Base currency", "Exalted").click();

  await expect(
    page
      .getByText(`Exalted Orb history not synced for ${league.name} yet.`, {
        exact: true,
      })
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page
      .getByText("Select a league to see its ranking.", { exact: true })
      .filter({ visible: true }),
  ).toHaveCount(0);
  await expect(ranking.table("Risers")).toHaveCount(0);
  await expect(ranking.table("Fallers")).toHaveCount(0);
});
