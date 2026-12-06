import type { BaseCurrency } from "@/lib/economy/conversion";
import type { EconomyType } from "@/lib/economy/realms";
import type { LeagueName, Realm } from "@/lib/economy/types";
import type { LeagueItems } from "@/lib/sync-status/contract";

/** The Leagues picker's popover, which the empty ranking opens as well as the controls bar. */
export const LEAGUE_PICKER_ID = "league-picker";

export const REALM_LABELS: { readonly [R in Realm]: string } = {
  poe1: "PoE 1",
  poe2: "PoE 2",
};

export const BASE_LABELS: { readonly [B in BaseCurrency]: string } = {
  divine: "Divine",
  chaos: "Chaos",
  exalted: "Exalted",
};

/** "Exalted Orb history not synced for {league} yet.": why a League cannot be read in that Base currency. */
export function baseUnsyncedNote(
  base: BaseCurrency,
  league: LeagueName,
): string {
  return `${BASE_LABELS[base]} Orb history not synced for ${league} yet.`;
}

/** A type as poe.ninja names it, spaced into words: "DivinationCard" reads "Divination Card". */
export function typeLabel(type: EconomyType): string {
  return type.replace(/([a-z])([A-Z])/g, "$1 $2");
}

const percent = new Intl.NumberFormat("en-US", {
  style: "percent",
  signDisplay: "exceptZero",
  maximumFractionDigits: 0,
});
const smallPercent = new Intl.NumberFormat("en-US", {
  style: "percent",
  signDisplay: "exceptZero",
  maximumFractionDigits: 1,
});

/** A Change as a signed percentage: "+184%", "-37%", "+4.2%" under ten percent, "0%" for none. */
export function formatChange(change: number): string {
  return (Math.abs(change) < 0.1 ? smallPercent : percent).format(change);
}

const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatVolume(volume: number): string {
  return compact.format(volume);
}

const rate = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 4 });

/** A rate in the Base currency, to four significant digits: "0.4213", "1,284". */
export function formatRate(value: number): string {
  return rate.format(value);
}

/** "{done}/{total} items synced" for a League still filling; nothing once every item is synced or before any is found. */
export function progressLabel(items: LeagueItems): string | null {
  return items.kind === "filling" ? `${items.done}/${items.total} items synced` : null;
}
