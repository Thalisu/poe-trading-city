"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  use,
  useEffect,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import type { LeagueName, Realm } from "@/lib/economy/types";
import {
  syncStatusAnswerSchema,
  syncStatusPath,
  type DataVersion,
  type LeagueStatus,
  type Leagues,
  type NewerData,
} from "@/lib/sync-status/contract";
import "./sync-status.css";

/** How often the page asks the store how far each League got; the worker writes about one item a second while it runs. */
const POLL_MS = 10_000;

type Polled = { readonly leagues: Leagues; readonly newerData: NewerData };

const SyncStatusContext = createContext<Polled>({
  leagues: { kind: "none" },
  newerData: { kind: "none" },
});

/**
 * Polls the sync status of the Realm the page shows and hands it to the tabs, the Leagues select and the notices. The poll
 * never touches the tables: it only learns that newer data exists, and the tables re-rank when the actor asks for it.
 */
export function SyncStatusProvider(props: {
  realm: Realm;
  shown: DataVersion;
  leagues: Leagues;
  children: ReactNode;
}) {
  const { realm, shown, leagues, children } = props;
  const [polled, setPolled] = useState<Polled>({
    leagues,
    newerData: { kind: "none" },
  });
  const [rendered, setRendered] = useState({ realm, shown, leagues });
  if (
    rendered.realm !== realm ||
    rendered.shown !== shown ||
    rendered.leagues !== leagues
  ) {
    setRendered({ realm, shown, leagues });
    setPolled({ leagues, newerData: { kind: "none" } });
  }

  useEffect(() => {
    let controller: AbortController | undefined;
    const poll = async () => {
      if (document.visibilityState === "hidden") return;
      controller?.abort();
      controller = new AbortController();
      try {
        const response = await fetch(syncStatusPath({ realm, shown }), {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) return;
        const answer = syncStatusAnswerSchema.safeParse(await response.json());
        if (answer.success) setPolled(answer.data);
      } catch {
        // A poll that fails or is cut off leaves the last answer on screen; the next tick asks again.
      }
    };
    const timer = setInterval(poll, POLL_MS);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
      controller?.abort();
    };
  }, [realm, shown]);

  return <SyncStatusContext value={polled}>{children}</SyncStatusContext>;
}

/** The latest polled status of `league`, or undefined when the store does not list it. */
export function useLeagueStatus(league: LeagueName): LeagueStatus | undefined {
  const { leagues } = use(SyncStatusContext);
  return leagues.kind === "some"
    ? leagues.leagues.find((entry) => entry.league === league)
    : undefined;
}

/**
 * Offers the newer data the poll found, above the tables; the tables keep the ranking they were drawn with until it is pressed.
 * Pressing re-renders the page at the same address, so the open item and its panel stay while the item is still a visible row,
 * and the notice leaves once the page shows the store's current version.
 */
export function NewDataNotice() {
  const { newerData } = use(SyncStatusContext);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  if (newerData.kind !== "available") return null;
  return (
    <div className="fresh" role="status" aria-busy={pending}>
      <span className="fresh-text">
        Newer data has synced since this ranking loaded.
      </span>
      <button
        type="button"
        className="fresh-action"
        disabled={pending}
        onClick={() => startTransition(() => router.refresh())}
      >
        Show new data
      </button>
    </div>
  );
}
