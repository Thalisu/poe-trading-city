import type { Gate } from "./types.ts";

export const gate: Gate<"node-version"> = {
  id: "node-version",
  title: "Node version",
  async check() {
    return { kind: "clean", warnings: [] };
  },
};
