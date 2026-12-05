import { readFile } from "node:fs/promises";

import type { GateContext } from "../gates/types.ts";
import { isRecord } from "./json.ts";

export type PullRequestEvent = { readonly title: string };

/** Reads the pull request title from the event payload at `GITHUB_EVENT_PATH`; throws with the cause when it cannot. */
export async function readPullRequestEvent(
  ctx: GateContext,
): Promise<PullRequestEvent> {
  const path = ctx.env.GITHUB_EVENT_PATH;
  if (path === undefined || path === "")
    throw new Error("GITHUB_EVENT_PATH is not set");
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    throw new Error(`cannot read ${path}: ${errorMessage(error)}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`${path} is not JSON: ${errorMessage(error)}`);
  }
  const title =
    isRecord(parsed) && isRecord(parsed.pull_request)
      ? parsed.pull_request.title
      : undefined;
  if (typeof title !== "string")
    throw new Error(`${path} carries no pull_request.title`);
  return { title };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
