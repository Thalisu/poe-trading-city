import { known, leagueWithItems, oneRiserOneFaller } from "./data/league";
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

  await expect(ranking.activeRankByTab()).toHaveAccessibleName(poe2Current.name);

  const leagues = await ranking.openLeagues();
  await expect(leagues.getByRole("checkbox", { name: poe2Current.name, exact: true })).toBeChecked();
  await expect(leagues.getByRole("checkbox", { name: poe2Previous.name, exact: true })).toBeChecked();
  await expect(leagues.getByRole("checkbox", { checked: true })).toHaveCount(2);
  await expect(leagues.getByRole("checkbox", { name: poe1Current.name, exact: true })).toHaveCount(0);
  await expect(leagues.getByRole("checkbox", { name: poe1Previous.name, exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await expect(ranking.typeSelect.getByRole("option", { name: "Runes", exact: true })).toBeAttached();
  await expect(ranking.typeSelect.getByRole("option", { name: "Soul Cores", exact: true })).toBeAttached();
  await expect(ranking.typeSelect.getByRole("option", { name: "Divination Card", exact: true })).toHaveCount(0);

  // A full list of rows, so no PoE 1 item survives whichever PoE 1 Leagues the fresh visit ranked.
  await expect(ranking.table("Risers").getByRole("rowheader")).toHaveText([/poe2-item-0/]);
  await expect(ranking.table("Fallers").getByRole("rowheader")).toHaveText([/poe2-item-1/]);
});
