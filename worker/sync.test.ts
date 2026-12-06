// @vitest-environment node
import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";

import { atRepositoryRoot } from "@/test/helpers/repository-root";

test("pnpm sync without DATABASE_URL exits non-zero naming DATABASE_URL instead of failing to load the worker", () => {
  const run = spawnSync("pnpm", ["sync"], {
    cwd: atRepositoryRoot(""),
    encoding: "utf8",
    env: {
      ...process.env,
      DATABASE_URL: undefined,
      FORCE_COLOR: "0",
      NO_COLOR: "1",
    },
  });

  expect(run.status, run.stderr).not.toBe(0);
  expect(run.stderr).not.toMatch(/Transform failed|Top-level await/);
  expect(run.stderr).toContain("DATABASE_URL");
}, 60_000);
