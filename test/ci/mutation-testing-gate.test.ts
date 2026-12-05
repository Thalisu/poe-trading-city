// @vitest-environment node
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

import type { ChangedFile } from "@/scripts/ci/lib/pull-request";
import type { Mutant, MutantStatus } from "@/scripts/ci/lib/stryker";
import { report } from "@/scripts/ci/report";
import { exitCodeOf } from "@/scripts/ci/runner";
import { startFakeGitHub } from "@/test/helpers/fake-github";
import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import { plantEventPayload } from "@/test/helpers/github-event";
import { atRepositoryRoot } from "@/test/helpers/repository-root";

test("targets every present .ts source file a Release changes, gate code included, and leaves out tests, .d.ts, .tsx, configuration and removed files", async () => {
  // Imported per test so later subprocess cases in this file still run while the module cannot load.
  const { selectMutationTargets } = await import("@/scripts/ci/gates/mutation-testing");
  const changed: ChangedFile[] = [
    { kind: "present", path: "worker/sync.ts" },
    { kind: "present", path: "lib/domain/pricing.test.ts" },
    { kind: "present", path: "scripts/ci/gates/node-version.ts" },
    { kind: "present", path: "e2e/login.spec.ts" },
    { kind: "present", path: "lib/domain/orders.spec.ts" },
    { kind: "present", path: "test/helpers/gate-cli.ts" },
    { kind: "present", path: "types/env.d.ts" },
    { kind: "present", path: "next.config.ts" },
    { kind: "present", path: "playwright.config.ts" },
    { kind: "present", path: ".github/scripts/label.ts" },
    { kind: "present", path: ".claude/hooks/guard.ts" },
    { kind: "present", path: ".agents/tools/scan.ts" },
    { kind: "present", path: "app/page.tsx" },
    { kind: "present", path: "README.md" },
    { kind: "removed", path: "lib/domain/legacy.ts" },
    { kind: "present", path: "lib/domain/pricing.ts" },
  ];

  expect(selectMutationTargets(changed)).toEqual({
    kind: "some",
    files: ["worker/sync.ts", "scripts/ci/gates/node-version.ts", "lib/domain/pricing.ts"],
  });
});

const mutantWith = (status: MutantStatus, line: number): Mutant => ({
  file: "src/price.ts",
  line,
  mutator: "ConditionalExpression",
  replacement: "true",
  status,
});

test("passes a Release whose mutation score is exactly 80, counting a timeout as caught and leaving compile errors and ignored mutants out, with the score line above the verdict", async () => {
  const { gate, judgeMutationReport } = await import("@/scripts/ci/gates/mutation-testing");
  const outcome = judgeMutationReport({
    mutants: [
      mutantWith("Killed", 1),
      mutantWith("Killed", 2),
      mutantWith("Killed", 3),
      mutantWith("Timeout", 4),
      mutantWith("Survived", 5),
      mutantWith("CompileError", 6),
      mutantWith("Ignored", 7),
    ],
  });

  expect({ code: exitCodeOf(outcome), lastTwoLines: report(gate, outcome).split("\n").slice(-2) }).toEqual({
    code: 0,
    lastTwoLines: ["Mutation score 80.00 meets the floor of 80", "Mutation testing gate PASSED"],
  });
});

test(
  "pnpm gate mutation-testing passes a Release that changes no file the gate mutates, saying so above the verdict",
  async () => {
    const github = await startFakeGitHub({
      "GET /repos/o/trading-city/pulls/7": { changed_files: 4 },
      "GET /repos/o/trading-city/pulls/7/files": [
        { filename: "README.md", status: "modified" },
        { filename: ".github/workflows/ci.yml", status: "modified" },
        { filename: "next.config.ts", status: "modified" },
        { filename: "test/ci/x.test.ts", status: "added" },
      ],
    });
    const eventPath = plantEventPayload({
      repository: { full_name: "o/trading-city" },
      pull_request: { number: 7 },
    });
    // No Stryker toolchain in the tree: a gate that tried to start Stryker would end on COULD NOT RUN.
    const tree = plantTree({ "README.md": "fixture\n" });

    const { code, lines } = await runGateCli({
      id: "mutation-testing",
      tree,
      env: { ...github.env, GITHUB_EVENT_PATH: eventPath },
    });

    expect({ code, lastTwoLines: lines.slice(-2) }).toEqual({
      code: 0,
      lastTwoLines: [
        expect.stringMatching(/^The Release changes no file the gate mutates/),
        "Mutation testing gate PASSED",
      ],
    });
  },
  60_000,
);

const linkRepositoryNodeModules = (tree: string) =>
  symlinkSync(atRepositoryRoot("node_modules"), join(tree, "node_modules"), "dir");

test(
  "pnpm gate mutation-testing fails a Release whose mutation score is below 80, annotating each surviving or uncovered mutant at its file and line and naming the score against the floor",
  async () => {
    const github = await startFakeGitHub({
      "GET /repos/o/trading-city/pulls/7": { changed_files: 2 },
      "GET /repos/o/trading-city/pulls/7/files": [
        { filename: "src/price.ts", status: "modified" },
        { filename: "src/price.test.ts", status: "modified" },
      ],
    });
    const eventPath = plantEventPayload({
      repository: { full_name: "o/trading-city" },
      pull_request: { number: 7 },
    });
    const tree = plantTree({
      "package.json": JSON.stringify({ type: "module", private: true }),
      "stryker.config.json": JSON.stringify({
        testRunner: "vitest",
        plugins: ["@stryker-mutator/vitest-runner"],
        coverageAnalysis: "perTest",
      }),
      "src/price.ts": [
        "export function discount(price: number, rate: number): number {",
        "  if (rate > 0.5) return price;",
        "  return price - price * rate;",
        "}",
        "",
        "export function label(price: number): string {",
        '  return price > 100 ? "expensive" : "cheap";',
        "}",
        "",
      ].join("\n"),
      "src/price.test.ts": [
        'import { expect, test } from "vitest";',
        'import { discount } from "./price";',
        "",
        'test("a zero rate keeps the price", () => {',
        "  expect(discount(100, 0)).toBe(100);",
        "});",
        "",
      ].join("\n"),
    });
    linkRepositoryNodeModules(tree);

    const { code, lines } = await runGateCli({
      id: "mutation-testing",
      tree,
      env: { ...github.env, GITHUB_EVENT_PATH: eventPath },
    });

    const annotations = lines.filter((line) => line.startsWith("::error "));
    expect({
      code,
      hasMutantAnnotation: annotations.length > 0,
      annotationsOutsideTheSource: annotations.filter(
        (line) => !/^::error file=src\/price\.ts,line=[1-9]\d*[,:]/.test(line),
      ),
      scoreLine: lines.find((line) => line.includes("is below the floor of 80")),
      lastLine: lines.at(-1),
    }).toEqual({
      code: 1,
      hasMutantAnnotation: true,
      annotationsOutsideTheSource: [],
      scoreLine: expect.stringMatching(/Mutation score \d+\.\d{2} is below the floor of 80/),
      lastLine: expect.stringMatching(/^Mutation testing gate FAILED/),
    });
  },
  180_000,
);
