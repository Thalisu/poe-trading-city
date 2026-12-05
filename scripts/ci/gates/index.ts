import { gate as nodeVersion } from "./node-version.ts";
import type { Gate } from "./types.ts";

export const GATE_IDS = ["node-version"] as const;

export type GateId = (typeof GATE_IDS)[number];

export const GATES: { readonly [K in GateId]: Gate<K> } = {
  "node-version": nodeVersion,
};

export function isGateId(value: string): value is GateId {
  return (GATE_IDS as readonly string[]).includes(value);
}
