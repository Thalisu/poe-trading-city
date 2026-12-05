import { readFloor } from "../coverage/floor.ts";
import { readCoverageSummary } from "../coverage/summary.ts";
import type { Gate } from "./types.ts";

export const gate: Gate<"coverage"> = {
  id: "coverage",
  title: "Coverage",
  async check(ctx) {
    await readCoverageSummary(ctx);
    const floor = await readFloor({ env: ctx.env });
    switch (floor.kind) {
      case "no-floor":
        return { kind: "clean", warnings: [floor.reason] };
      case "floor":
        return { kind: "clean", warnings: [] };
      default: {
        const _exhaustive: never = floor;
        return _exhaustive;
      }
    }
  },
};
