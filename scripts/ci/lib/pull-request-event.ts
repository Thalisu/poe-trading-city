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

export type PullRequestIdentity = {
  readonly repository: string;
  readonly number: number;
};

async function readEventPayload(
  ctx: Pick<GateContext, "env">,
): Promise<{ readonly path: string; readonly payload: unknown }> {
  const path = ctx.env.GITHUB_EVENT_PATH;
  if (path === undefined || path === "")
    throw new Error("GITHUB_EVENT_PATH is not set");

  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (thrown) {
    const cause = thrown instanceof Error ? thrown.message : String(thrown);
    throw new Error(`cannot read the event payload at ${path}: ${cause}`);
  }
  try {
    return { path, payload: JSON.parse(text) };
  } catch {
    throw new Error(`the event payload at ${path} is not JSON`);
  }
}

/** Reads the pull request identity from the event payload at `GITHUB_EVENT_PATH`; throws an Error with the cause on failure. */
export async function readPullRequestIdentity(
  ctx: Pick<GateContext, "env">,
): Promise<PullRequestIdentity> {
  const { path, payload } = await readEventPayload(ctx);
  const repository =
    isRecord(payload) && isRecord(payload.repository)
      ? payload.repository.full_name
      : undefined;
  const number =
    isRecord(payload) && isRecord(payload.pull_request)
      ? payload.pull_request.number
      : undefined;
  if (typeof repository !== "string" || repository === "") {
    throw new Error(`the event payload at ${path} has no repository.full_name`);
  }
  if (typeof number !== "number" || !Number.isInteger(number)) {
    throw new Error(`the event payload at ${path} has no pull_request.number`);
  }
  return { repository, number };
}

export type PullRequestOrigin =
  | { readonly kind: "repository" }
  | { readonly kind: "fork" }
  | { readonly kind: "dependabot" };

/** Tells whether the pull request's head lives in a fork, or in the base repository and was opened by Dependabot or by anyone else, from the event payload at `GITHUB_EVENT_PATH`; a fork is decided first, whoever opened it; throws an Error naming what is missing. */
export async function readPullRequestOrigin(
  ctx: Pick<GateContext, "env">,
): Promise<PullRequestOrigin> {
  const { path, payload } = await readEventPayload(ctx);
  const pullRequest =
    isRecord(payload) && isRecord(payload.pull_request)
      ? payload.pull_request
      : undefined;
  const baseRepo = isRecord(pullRequest?.base)
    ? pullRequest.base.repo
    : undefined;
  const baseName = isRecord(baseRepo) ? baseRepo.full_name : undefined;
  if (typeof baseName !== "string" || baseName === "") {
    throw new Error(
      `the event payload at ${path} has no pull_request.base.repo.full_name`,
    );
  }
  const headRepo = isRecord(pullRequest?.head)
    ? pullRequest.head.repo
    : undefined;
  if (headRepo === null) return { kind: "fork" };
  if (!isRecord(headRepo)) {
    throw new Error(
      `the event payload at ${path} has no pull_request.head.repo`,
    );
  }
  if (headRepo.full_name !== baseName) return { kind: "fork" };
  const user = isRecord(pullRequest?.user) ? pullRequest.user : undefined;
  const login = user?.login;
  if (typeof login !== "string") {
    throw new Error(
      `the event payload at ${path} has no pull_request.user.login`,
    );
  }
  return login === "dependabot[bot]"
    ? { kind: "dependabot" }
    : { kind: "repository" };
}

export type PullRequestCommits = {
  readonly number: number;
  readonly base: string;
  readonly head: string;
};

/** Reads the pull request number and its base and head commits from the event payload at `GITHUB_EVENT_PATH`; throws an Error naming what is missing. */
export async function readPullRequestCommits(
  ctx: Pick<GateContext, "env">,
): Promise<PullRequestCommits> {
  const { path, payload } = await readEventPayload(ctx);
  const pullRequest =
    isRecord(payload) && isRecord(payload.pull_request)
      ? payload.pull_request
      : undefined;
  const number = pullRequest?.number;
  const base = isRecord(pullRequest?.base) ? pullRequest.base.sha : undefined;
  const head = isRecord(pullRequest?.head) ? pullRequest.head.sha : undefined;
  if (typeof number !== "number" || !Number.isInteger(number)) {
    throw new Error(`the event payload at ${path} has no pull_request.number`);
  }
  if (typeof base !== "string" || base === "") {
    throw new Error(
      `the event payload at ${path} has no pull_request.base.sha`,
    );
  }
  if (typeof head !== "string" || head === "") {
    throw new Error(
      `the event payload at ${path} has no pull_request.head.sha`,
    );
  }
  return { number, base, head };
}
