import type { IsoDay, ItemId } from "@/lib/economy/types";
import { leagueWithItems, type HistoryDay } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

const corePair = { primary: "divine" as ItemId, secondary: "chaos" as ItemId };

const daily = (rates: readonly number[]): HistoryDay[] => rates.map((rate, day) => ({ day, rate, volume: 100 }));

/** item-0 gains over days 0..3 and item-1 loses, so both tables hold a row. */
const histories = [daily([1, 1.2, 1.5, 2]), daily([1, 0.9, 0.7, 0.5])];

test("a fresh visit opens on PoE 1 in Divine for Currency, the current and previous leagues up to day 3 without low volume, ranked by the current league in Risers beside Fallers, nothing selected", async ({
  page,
  seedLeague,
}) => {
  // Day 0s past any League a real sync stored in poe1, so these are the Realm's newest current and ended ones.
  const known = (dayZero: string) => ({ kind: "known" as const, corePair, dayZero: dayZero as IsoDay });
  const current = await seedLeague(
    leagueWithItems({ realm: "poe1", standing: "current", listed: 2, synced: 2, start: known("2100-03-01"), histories }),
  );
  const previous = await seedLeague(
    leagueWithItems({ realm: "poe1", standing: "ended", listed: 2, synced: 2, start: known("2099-12-01"), histories }),
  );
  const older = await seedLeague(leagueWithItems({ realm: "poe1", standing: "ended", listed: 0, synced: 0, start: known("2099-09-01") }));
  const ranking = new RankingPage(page);

  await ranking.goto();

  await expect(ranking.segment("Realm", "PoE 1")).toBeChecked();
  await expect(ranking.segment("Base currency", "Divine")).toBeChecked();
  await expect(ranking.typeSelect).toHaveValue("Currency");
  await expect(ranking.upToDay).toHaveValue("3");
  await expect(ranking.lowVolumeSwitch).not.toBeChecked();

  const leagues = await ranking.openLeagues();
  await expect(leagues.getByRole("checkbox", { name: current.name, exact: true })).toBeChecked();
  await expect(leagues.getByRole("checkbox", { name: previous.name, exact: true })).toBeChecked();
  await expect(leagues.getByRole("checkbox", { name: older.name, exact: true })).not.toBeChecked();
  await page.keyboard.press("Escape");

  await expect(ranking.activeRankByTab()).toHaveAccessibleName(current.name);

  await expect(ranking.itemRow("Risers", "item-0")).toBeVisible();
  await expect(ranking.itemRow("Fallers", "item-1")).toBeVisible();
  await expect(ranking.selectedRows).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("complementary")).toHaveCount(0);

  const risers = await ranking.table("Risers").boundingBox();
  const fallers = await ranking.table("Fallers").boundingBox();
  expect(risers, "the Risers table has no box").not.toBeNull();
  expect(fallers, "the Fallers table has no box").not.toBeNull();
  if (risers === null || fallers === null) return;
  expect(risers.x + risers.width, "Risers ends left of where Fallers starts").toBeLessThanOrEqual(fallers.x);
  expect(fallers.y, "Fallers sits beside Risers, on the same top").toBeCloseTo(risers.y, 0);
  expect(fallers.width, "the two tables are equally wide").toBeCloseTo(risers.width, 0);
});
