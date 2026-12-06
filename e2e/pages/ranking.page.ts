import { expect, type Locator, type Page } from "@playwright/test";

import { OverviewPanel } from "./overview-panel.page";
import { escapeRegExp } from "./text";

export type RankingTableTitle = "Risers" | "Fallers";

/** The ranking screen at `/`, reached by role only, so the pages `cacheComponents` keeps hidden stay out of reach. */
export class RankingPage {
  readonly controls: Locator;
  readonly typeSelect: Locator;
  readonly upToDay: Locator;
  readonly lowVolumeSwitch: Locator;
  readonly rankByTabs: Locator;
  /** Rows of either table marked selected. */
  readonly selectedRows: Locator;
  /** The button of the new-data notice that re-ranks the tables with the newer data the poll found. */
  readonly showNewDataButton: Locator;
  /** The notice above the tables offering newer data the poll found, the status holding the "Show new data" button. */
  readonly newDataNotice: Locator;
  /** The overview panel comparing the selected item across the selected Leagues. */
  readonly overviewPanel: OverviewPanel;

  constructor(private readonly page: Page) {
    this.overviewPanel = new OverviewPanel(page);
    this.controls = page.getByRole("group", { name: "Ranking controls" });
    this.typeSelect = this.controls.getByRole("combobox", { name: "Type" });
    this.upToDay = this.controls.getByRole("spinbutton", { name: "Up to day" });
    this.lowVolumeSwitch = this.controls.getByRole("switch", {
      name: "Show low volume",
    });
    this.rankByTabs = page.getByRole("tablist", { name: "Rank by" });
    this.selectedRows = page
      .getByRole("table")
      .getByRole("row", { selected: true });
    this.showNewDataButton = page.getByRole("button", {
      name: "Show new data",
      exact: true,
    });
    this.newDataNotice = page
      .getByRole("status")
      .filter({ has: this.showNewDataButton });
  }

  /** Opens the screen with no query string, in its default state; with `selection`, pinned to those Leagues ranked by `rankBy`. */
  async goto(selection?: {
    leagues: readonly string[];
    rankBy: string;
  }): Promise<void> {
    if (selection === undefined) {
      await this.page.goto("/");
    } else {
      const params = new URLSearchParams();
      for (const league of selection.leagues) params.append("league", league);
      params.set("rankBy", selection.rankBy);
      await this.page.goto(`/?${params.toString()}`);
    }
    await this.untilInteractive();
  }

  /** Reloads the screen at its current address, as a user's refresh does. */
  async reload(): Promise<void> {
    await this.page.reload();
    await this.untilInteractive();
  }

  /**
   * Waits for the App Router to mount. `next dev`'s React debug channel holds `hydrateRoot` until the dev server sends the
   * page's debug data over its websocket, which a cold or busy server does seconds after `load`: a click, fill or select
   * landing before then is dropped while the native control still shows the change, and a Back press leaves the screen on
   * the old address. `window.nd` is the debugging handle the App Router sets in an effect in development, so it appears
   * once the router has hydrated and listens for history changes; from then on React hydrates on the first input and
   * replays it.
   */
  private async untilInteractive(): Promise<void> {
    await this.page.waitForFunction(() => "nd" in window);
  }

  /**
   * Waits until a poll of the sync status has answered and the page has applied that answer: the next poll only starts 10
   * seconds after, so its start proves the earlier answer has rendered. Takes up to two poll periods.
   */
  async waitForSyncPollApplied(): Promise<void> {
    const isPoll = (url: string) =>
      new URL(url).pathname === "/api/sync-status";
    await this.page.waitForResponse((response) => isPoll(response.url()), {
      timeout: 15_000,
    });
    await this.page.waitForRequest((request) => isPoll(request.url()), {
      timeout: 15_000,
    });
  }

  /** The radio of `option` in the controls' segmented choice under `legend`, such as Realm or Base currency. */
  segment(legend: string, option: string): Locator {
    return this.controls
      .getByRole("group", { name: legend, exact: true })
      .getByRole("radio", { name: option, exact: true });
  }

  /** Opens the Leagues picker and returns it; its checkboxes are hidden until it is open. */
  async openLeagues(): Promise<Locator> {
    await this.controls
      .getByRole("button", { description: "Leagues", exact: true })
      .click();
    return this.controls.getByRole("group", { name: "Leagues", exact: true });
  }

  /** The block of the open Leagues `picker` under the `heading` "Current" or "Ended"; the heading is plain text, so the block is the picker's child holding it. */
  leaguesGroup(picker: Locator, heading: "Current" | "Ended"): Locator {
    return picker
      .locator(":scope > *")
      .filter({ has: this.page.getByText(heading, { exact: true }) });
  }

  /** Flips "Show low volume" through its label, as a user does: the drawn track covers the switch's own input, so a click on the input never lands. */
  async toggleLowVolume(): Promise<void> {
    await this.lowVolumeSwitch.locator("xpath=ancestor::label[1]").click();
  }

  /** The tab currently ranking the tables. */
  activeRankByTab(): Locator {
    return this.rankByTabs.getByRole("tab", { selected: true });
  }

  /**
   * The "Rank by" tab of `league`; matched on the name it starts with, since a League ranked short of the Window adds its reach
   * to the tab, and anchored there, so a "Hardcore {league}" twin's tab never matches.
   */
  rankByTab(league: string): Locator {
    return this.rankByTabs.getByRole("tab", {
      name: new RegExp(`^${escapeRegExp(league)}`),
    });
  }

  /**
   * The sync label on the "Rank by" tab of `league`, "{done}/{total} items synced" while it fills or "Updated {n} min ago"
   * once synced; it describes the tab, hidden from its name, so it is reached by its class.
   */
  rankByTabSync(league: string): Locator {
    return this.rankByTab(league).locator(".tab-sync");
  }

  /** The column holding the Risers and Fallers tables, the tab panel of the active "Rank by" tab. */
  tablesColumn(): Locator {
    return this.page.getByRole("tabpanel");
  }

  /**
   * Asserts the one overview open is on `item`, and `item`'s row in the table titled `title` is the one row selected;
   * `after` names the step that led here, for the failure message.
   */
  async expectOverviewOn(
    title: RankingTableTitle,
    item: string,
    after: string,
  ): Promise<void> {
    await expect(
      this.overviewPanel.overview(item).getByRole("heading", {
        level: 2,
        name: item,
        exact: true,
      }),
      `the overview stays on ${item} after ${after}`,
    ).toBeVisible();
    await expect(
      this.page.getByRole("complementary"),
      `one overview after ${after}`,
    ).toHaveCount(1);
    await expect(
      this.row(title, item),
      `${item} stays selected after ${after}`,
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      this.selectedRows,
      `one row selected after ${after}`,
    ).toHaveCount(1);
  }

  table(title: RankingTableTitle): Locator {
    return this.page.getByRole("region", { name: title, exact: true });
  }

  /**
   * Asserts the Risers and Fallers tables sit side by side, on the same top and equally wide, as they do with no overview open.
   * Reads the boxes once, so it needs a settle point first.
   */
  async expectTablesSideBySide(): Promise<void> {
    const risers = await this.table("Risers").boundingBox();
    const fallers = await this.table("Fallers").boundingBox();
    expect(risers, "the Risers table has no box").not.toBeNull();
    expect(fallers, "the Fallers table has no box").not.toBeNull();
    if (risers === null || fallers === null) return;
    expect(
      risers.x + risers.width,
      "Risers ends left of where Fallers starts",
    ).toBeLessThanOrEqual(fallers.x);
    expect(
      fallers.y,
      "Fallers sits beside Risers, on the same top",
    ).toBeCloseTo(risers.y, 0);
    expect(fallers.width, "the two tables are equally wide").toBeCloseTo(
      risers.width,
      0,
    );
  }

  /** Asserts `element` ends above where the Risers and Fallers tables start. Reads the boxes once, so it needs a settle point first. */
  async expectAboveTables(element: Locator): Promise<void> {
    const [above, risers, fallers] = await Promise.all([
      element.boundingBox(),
      this.table("Risers").boundingBox(),
      this.table("Fallers").boundingBox(),
    ]);
    expect(above, "the element above the tables has no box").not.toBeNull();
    expect(risers, "the Risers table has no box").not.toBeNull();
    expect(fallers, "the Fallers table has no box").not.toBeNull();
    if (above === null || risers === null || fallers === null) return;
    expect(
      above.y + above.height,
      "the element ends above the Risers table",
    ).toBeLessThanOrEqual(risers.y);
    expect(
      above.y + above.height,
      "the element ends above the Fallers table",
    ).toBeLessThanOrEqual(fallers.y);
  }

  /** The column header named `column` in the table titled `title`, such as "Change" or a chip column's League. */
  columnHeader(title: RankingTableTitle, column: string): Locator {
    return this.table(title).getByRole("columnheader", {
      name: column,
      exact: true,
    });
  }

  /** The row headers of the table titled `title`, in rank order. */
  rowHeaders(title: RankingTableTitle): Locator {
    return this.table(title).getByRole("rowheader");
  }

  /** The row header of the item named `item` in the table titled `title`. */
  itemRow(title: RankingTableTitle, item: string): Locator {
    return this.table(title).getByRole("rowheader", { name: item });
  }

  /** The whole row of the item named `item` in the table titled `title`. */
  row(title: RankingTableTitle, item: string): Locator {
    return this.table(title)
      .getByRole("row")
      .filter({ has: this.page.getByRole("rowheader", { name: item }) });
  }

  /**
   * The artwork icon of `item` inside `scope`, such as its row or its overview: an `<img>` named "{item} icon". The monogram
   * tile an item without artwork wears carries the same name as a `role="img"` span, so the tag tells the two apart.
   */
  itemArtwork(scope: Locator, item: string): Locator {
    return scope
      .locator("img")
      .and(this.page.getByRole("img", { name: `${item} icon`, exact: true }));
  }

  /** The sparkline of `item`'s row in the table titled `title`; matched on the name it starts with, since a late item names its first day. */
  sparkline(title: RankingTableTitle, item: string): Locator {
    return this.row(title, item).getByRole("img", {
      name: `${item} rate, day`,
    });
  }

  /**
   * How far down its sparkline `item`'s line ends, as a share of the sparkline's height: near 0 when the last day is its
   * highest rate in the Window, near 1 when it is the lowest. Reads once, so it needs a settle point or `expect.poll`.
   */
  async sparklineEnd(title: RankingTableTitle, item: string): Promise<number> {
    const sparkline = this.sparkline(title, item);
    const box = await sparkline.boundingBox();
    const end = await sparkline.locator(".sparkline-end").boundingBox();
    if (box === null || end === null)
      throw new Error(`The sparkline of ${item} in ${title} has no box`);
    return (end.y + end.height / 2 - box.y) / box.height;
  }

  /**
   * The cell of `item`'s row under the column headed `column`, such as "Change", "Volume" or another selected League's name.
   * Waits for that column header first, so a missing column fails here rather than reading another one.
   */
  async cell(
    title: RankingTableTitle,
    item: string,
    column: string,
  ): Promise<Locator> {
    const headers = this.table(title).getByRole("columnheader");
    await this.columnHeader(title, column).waitFor();
    const index = (await headers.allInnerTexts()).findIndex(
      (text) => text.trim() === column,
    );
    return this.row(title, item).locator(":scope > th, :scope > td").nth(index);
  }
}
