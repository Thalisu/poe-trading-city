import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";

/**
 * Writes `payload` as the JSON event payload a workflow run hands its steps, removed when the current test finishes.
 * Returns its absolute path, to pass to a gate as `GITHUB_EVENT_PATH`.
 */
export const plantEventPayload = (payload: unknown): string => {
  const dir = mkdtempSync(join(tmpdir(), "gate-event-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "event.json");
  writeFileSync(path, JSON.stringify(payload));
  return path;
};

/**
 * Plants a pull request event payload into `o/trading-exile`, opened by `login` (a non-Dependabot user by default),
 * whose head lives in `headRepo`: the same repository by default, another repository's `{ full_name }` for a fork, or
 * `null` for a fork deleted after the pull request was opened. Returns its path, as `plantEventPayload` does.
 */
export const pullRequestEvent = ({
  headRepo = { full_name: "o/trading-exile" },
  login = "an-outside-contributor",
}: { headRepo?: { full_name: string } | null; login?: string } = {}) =>
  plantEventPayload({
    pull_request: {
      number: 7,
      user: { login },
      base: {
        sha: "1111111111111111111111111111111111111111",
        repo: { full_name: "o/trading-exile" },
      },
      head: {
        sha: "2222222222222222222222222222222222222222",
        repo: headRepo,
      },
    },
  });
