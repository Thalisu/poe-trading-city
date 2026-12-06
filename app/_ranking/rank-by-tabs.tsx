"use client";

import Link, { useLinkStatus } from "next/link";
import { useId, type KeyboardEvent } from "react";
import type { LeagueName } from "@/lib/economy/types";
import type { LeagueReach } from "@/lib/ranking/contract";
import { selectionHref, type RankingSelection } from "@/lib/ranking/selection";
import { ageLabel, progressLabel } from "./format";
import { reachLabel } from "./rank-chip";
import { useLeagueStatus } from "./sync-status";

const STEPS: Readonly<
  Record<string, (index: number, count: number) => number>
> = {
  ArrowRight: (index, count) => (index + 1) % count,
  ArrowLeft: (index, count) => (index - 1 + count) % count,
  Home: () => 0,
  End: (_index, count) => count - 1,
};

/** Arrow keys, Home and End move focus across the tabs; Enter or a click ranks the focused League. */
function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const step = STEPS[event.key];
  if (step === undefined) return;
  const tabs = [
    ...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'),
  ];
  const index = tabs.findIndex((tab) => tab === document.activeElement);
  if (index === -1 || tabs.length === 0) return;
  event.preventDefault();
  tabs[step(index, tabs.length)]?.focus();
}

/** Marks the clicked tab while its League's ranking loads, so the tables under it can read as stale. */
function TabPending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="tab-pending" aria-hidden="true" /> : null;
}

/**
 * The League's sync, live from the poll: "42/107 items synced" while it fills; once it is synced, the current League reads how
 * old its data is instead, the age itself signalling a worker that stopped.
 */
function useSyncLabel(league: LeagueName): string | null {
  const status = useLeagueStatus(league);
  if (status === undefined) return null;
  return progressLabel(status.items) ?? (status.standing === "current" ? ageLabel(status.age) : null);
}

/** A League's tab; its sync label describes the tab without joining its name, which stays the League and its reach. */
function RankByTab(props: { selection: RankingSelection; league: LeagueName; capped: string | null; active: boolean }) {
  const { selection, league, capped, active } = props;
  const sync = useSyncLabel(league);
  const syncId = useId();
  return (
    <Link
      id={active ? "rank-by-active" : undefined}
      role="tab"
      aria-selected={active}
      aria-controls="ranking-tables"
      aria-describedby={sync === null ? undefined : syncId}
      tabIndex={active ? 0 : -1}
      className="tab"
      href={selectionHref({ selection, change: { kind: "rank-by", league } })}
      scroll={false}
    >
      <span>{league}</span>
      {capped === null ? null : <span className="tab-reach">{capped}</span>}
      {sync === null ? null : (
        <span className="tab-sync num" id={syncId} aria-hidden="true">
          {sync}
        </span>
      )}
      <TabPending />
    </Link>
  );
}

/** One tab per selected League, in the order the controls list them; a League ranked short of the Window reads "day {last} of {N}". */
export function RankByTabs(props: {
  selection: RankingSelection;
  leagues: readonly LeagueName[];
  reaches: readonly LeagueReach[];
  rankBy: LeagueName;
}) {
  const { selection, leagues, reaches, rankBy } = props;
  return (
    <div className="tabs-row">
      <span className="tabs-label" id="rank-by-label">
        Rank by
      </span>
      <div
        className="tabs"
        role="tablist"
        aria-labelledby="rank-by-label"
        onKeyDown={moveFocus}
      >
        {leagues.map((league) => {
          const capped = reachLabel(
            reaches.find((entry) => entry.league === league)?.reach,
          );
          const active = league === rankBy;
          return (
            <Link
              key={league}
              id={active ? "rank-by-active" : undefined}
              role="tab"
              aria-selected={active}
              aria-controls="ranking-tables"
              tabIndex={active ? 0 : -1}
              className="tab"
              href={selectionHref({
                selection,
                change: { kind: "rank-by", league },
              })}
              scroll={false}
            >
              <span>{league}</span>
              {capped === null ? null : (
                <span className="tab-reach">{capped}</span>
              )}
              <TabPending />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
