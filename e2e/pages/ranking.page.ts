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

  /** Opens the screen with no query string, in its default state. */
  async goto(): Promise<void> {
    await this.page.goto("/");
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

  /** The tab currently ranking the tables. */
  activeRankByTab(): Locator {
    return this.rankByTabs.getByRole("tab", { selected: true });
  }

  table(title: RankingTableTitle): Locator {
    return this.page.getByRole("region", { name: title, exact: true });
  }

  /** The row header of the item named `item` in the table titled `title`. */
  itemRow(title: RankingTableTitle, item: string): Locator {
    return this.table(title).getByRole("rowheader", { name: item });
  }
}
