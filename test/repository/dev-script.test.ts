// @vitest-environment node
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

import { atRepositoryRoot } from "@/test/helpers/repository-root";
import { scratchDir } from "@/test/helpers/scratch-dir";

// Next.js keeps the inherited NODE_ENV in `next dev`; under NODE_ENV=test it rewrites tsconfig.json mid-suite.
test("pnpm dev starts next dev under NODE_ENV=development whatever NODE_ENV the caller's shell has", () => {
  const tree = scratchDir("dev-script-");
  copyFileSync(atRepositoryRoot("package.json"), join(tree, "package.json"));
  const bin = join(tree, "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "next"), '#!/bin/sh\nprintf "%s" "$NODE_ENV"\n', {
    mode: 0o755,
  });

  const run = spawnSync("pnpm", ["run", "--silent", "dev"], {
    cwd: tree,
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: "test", FORCE_COLOR: "0", NO_COLOR: "1" },
  });

  expect(run.stdout, `exit ${run.status}\n${run.stderr}`).toBe("development");
}, 60_000);
