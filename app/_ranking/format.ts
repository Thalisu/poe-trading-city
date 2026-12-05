import type { BaseCurrency } from "@/lib/economy/conversion";
import type { EconomyType } from "@/lib/economy/realms";
import type { Realm } from "@/lib/economy/types";

export const REALM_LABELS: { readonly [R in Realm]: string } = { poe1: "PoE 1", poe2: "PoE 2" };

export const BASE_LABELS: { readonly [B in BaseCurrency]: string } = { divine: "Divine", chaos: "Chaos", exalted: "Exalted" };

/** A type as poe.ninja names it, spaced into words: "DivinationCard" reads "Divination Card". */
export function typeLabel(type: EconomyType): string {
  return type.replace(/([a-z])([A-Z])/g, "$1 $2");
}

const percent = new Intl.NumberFormat("en-US", { style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 0 });
const smallPercent = new Intl.NumberFormat("en-US", { style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 1 });

/** A Change as a signed percentage: "+184%", "-37%", "+4.2%" under ten percent, "0%" for none. */
export function formatChange(change: number): string {
  return (Math.abs(change) < 0.1 ? smallPercent : percent).format(change);
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export function formatVolume(volume: number): string {
  return compact.format(volume);
}
