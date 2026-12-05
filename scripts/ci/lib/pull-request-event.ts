import { readFile } from "node:fs/promises";

import type { GateContext } from "../gates/types.ts";
import { isRecord } from "./json.ts";

export type PullRequestEvent = { readonly title: string };

/** Reads the pull request title from the event payload at `GITHUB_EVENT_PATH`; throws with the cause when it cannot. */
export async function readPullRequestEvent(ctx: GateContext): Promise<PullRequestEvent> {
  const path = ctx.env.GITHUB_EVENT_PATH;
  if (path === undefined || path === "") throw new Error("GITHUB_EVENT_PATH is not set");
  const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
  if (!isRecord(parsed) || !isRecord(parsed.pull_request)) {
    throw new Error(`${path} has no pull_request object`);
  }
  const title = parsed.pull_request.title;
  if (typeof title !== "string") throw new Error(`${path} has no string pull_request.title`);
  return { title };
}
