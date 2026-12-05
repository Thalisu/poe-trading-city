// @vitest-environment node
import { expect, test } from "vitest";

import { linkToolchain, plantTree, runGateCli } from "@/test/helpers/gate-cli";

const duplicatedBlock = `export function summarizeOrders(orders: { id: string; total: number; status: string }[]) {
  let paidCount = 0;
  let pendingCount = 0;
  let cancelledCount = 0;
  let paidTotal = 0;
  let pendingTotal = 0;
  for (const order of orders) {
    if (order.status === "paid") {
      paidCount += 1;
      paidTotal += order.total;
    } else if (order.status === "pending") {
      pendingCount += 1;
      pendingTotal += order.total;
    } else if (order.status === "cancelled") {
      cancelledCount += 1;
    }
  }
  const averagePaid = paidCount === 0 ? 0 : paidTotal / paidCount;
  const averagePending = pendingCount === 0 ? 0 : pendingTotal / pendingCount;
  return { paidCount, pendingCount, cancelledCount, paidTotal, pendingTotal, averagePaid, averagePending };
}
`;

test(
  "fails with one annotation at each copy of a duplicated block, each naming the other copy, and none at the unrelated file",
  async () => {
    const tree = plantTree({
      ".jscpd.json": `${JSON.stringify(
        { path: ["src"], minLines: 10, minTokens: 50, format: ["typescript"] },
        null,
        2,
      )}\n`,
      "src/alpha.ts": `const alphaSeed = 1;\nconsole.log(alphaSeed);\n${duplicatedBlock}`,
      "src/beta.ts": `export const betaConfig = {\n  retries: 3,\n  verbose: false,\n  label: "beta",\n}\n${duplicatedBlock}`,
      "src/unrelated.ts": "export const greet = (name: string): string => `hello, ${name}`;\n",
    });
    linkToolchain({ tree });

    const { lines } = await runGateCli({ id: "duplication", tree });
    const annotations = lines.filter((line) => line.startsWith("::error"));
    const messageOf = (annotation: string) => annotation.split("::").slice(2).join("::");
    const at = (path: string, line: number) =>
      annotations.filter((annotation) => annotation.startsWith(`::error file=${path},line=${line},`));
    const atAlpha = at("src/alpha.ts", 3);
    const atBeta = at("src/beta.ts", 6);

    expect({
      lastLineFailed: lines.at(-1)?.startsWith("Duplication gate FAILED") ?? false,
      annotationCount: annotations.length,
      atAlpha: atAlpha.length,
      atBeta: atBeta.length,
      alphaNamesBeta: atAlpha.every((annotation) => messageOf(annotation).includes("src/beta.ts")),
      betaNamesAlpha: atBeta.every((annotation) => messageOf(annotation).includes("src/alpha.ts")),
      atUnrelated: annotations.filter((annotation) =>
        annotation.startsWith("::error file=src/unrelated.ts,"),
      ).length,
    }).toEqual({
      lastLineFailed: true,
      annotationCount: 2,
      atAlpha: 1,
      atBeta: 1,
      alphaNamesBeta: true,
      betaNamesAlpha: true,
      atUnrelated: 0,
    });
  },
  60_000,
);
