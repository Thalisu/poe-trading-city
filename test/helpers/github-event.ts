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
