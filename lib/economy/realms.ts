import type { Realm } from "@/lib/economy/types";

export const REALM_TYPES = {
  poe1: [
    "Currency",
    "Fragment",
    "Oil",
    "Fossil",
    "Resonator",
    "Essence",
    "DivinationCard",
    "DeliriumOrb",
    "Omen",
    "Tattoo",
    "Artifact",
    "AllflameEmber",
  ],
  poe2: [
    "Currency",
    "Fragments",
    "Runes",
    "Essences",
    "SoulCores",
    "Idols",
    "Ritual",
    "Expedition",
    "Delirium",
    "Breach",
    "Abyss",
    "UncutGems",
    "LineageSupportGems",
  ],
} as const satisfies Record<Realm, readonly ["Currency", ...string[]]>;

export type EconomyType = (typeof REALM_TYPES)[Realm][number];
