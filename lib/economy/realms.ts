import type { Realm } from "@/lib/economy/types";

export const REALM_TYPES = { poe1: ["Currency"], poe2: ["Currency"] } as const satisfies Record<
  Realm,
  readonly ["Currency", ...string[]]
>;

export type EconomyType = (typeof REALM_TYPES)[Realm][number];
