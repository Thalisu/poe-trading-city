import type { Locator, Page } from "@playwright/test";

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

  constructor(private readonly page: Page) {
    this.controls = page.getByRole("group", { name: "Ranking controls" });
    this.typeSelect = this.controls.getByRole("combobox", { name: "Type" });
    this.upToDay = this.controls.getByRole("spinbutton", { name: "Up to day" });
    this.lowVolumeSwitch = this.controls.getByRole("switch", { name: "Show low volume" });
    this.rankByTabs = page.getByRole("tablist", { name: "Rank by" });
    this.selectedRows = page.getByRole("table").getByRole("row", { selected: true });
  }

  /** Opens the screen with no query string, in its default state; with `selection`, pinned to those Leagues ranked by `rankBy`. */
  async goto(selection?: { leagues: readonly string[]; rankBy: string }): Promise<void> {
    if (selection === undefined) {
      await this.page.goto("/");
      return;
    }
    const params = new URLSearchParams();
    for (const league of selection.leagues) params.append("league", league);
    params.set("rankBy", selection.rankBy);
    await this.page.goto(`/?${params.toString()}`);
  }

  /** The radio of `option` in the controls' segmented choice under `legend`, such as Realm or Base currency. */
  segment(legend: string, option: string): Locator {
    return this.controls.getByRole("group", { name: legend, exact: true }).getByRole("radio", { name: option, exact: true });
  }

  /** Opens the Leagues picker and returns it; its checkboxes are hidden until it is open. */
  async openLeagues(): Promise<Locator> {
    await this.controls.getByRole("button", { description: "Leagues", exact: true }).click();
    return this.controls.getByRole("group", { name: "Leagues", exact: true });
  }

  /** Flips "Show low volume" through its label, as a user does: the drawn track covers the switch's own input, so a click on the input never lands. */
  async toggleLowVolume(): Promise<void> {
    await this.lowVolumeSwitch.locator("xpath=ancestor::label[1]").click();
  }

  /** The tab currently ranking the tables. */
  activeRankByTab(): Locator {
    return this.rankByTabs.getByRole("tab", { selected: true });
  }

  /** The "Rank by" tab of `league`; matched on the name it starts with, since a League ranked short of the Window adds its reach to the tab. */
  rankByTab(league: string): Locator {
    return this.rankByTabs.getByRole("tab", { name: league });
  }

  table(title: RankingTableTitle): Locator {
    return this.page.getByRole("region", { name: title, exact: true });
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
   * The cell of `item`'s row under the column headed `column`, such as "Change", "Volume" or another selected League's name.
   * Waits for that column header first, so a missing column fails here rather than reading another one.
   */
  async cell(title: RankingTableTitle, item: string, column: string): Promise<Locator> {
    const headers = this.table(title).getByRole("columnheader");
    await this.table(title).getByRole("columnheader", { name: column, exact: true }).waitFor();
    const index = (await headers.allInnerTexts()).findIndex((text) => text.trim() === column);
    return this.row(title, item).locator(":scope > th, :scope > td").nth(index);
  }
}
