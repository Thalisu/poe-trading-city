"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useEffectEvent,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import type { ItemId } from "@/lib/economy/types";
import { selectionHref } from "@/lib/ranking/address";
import type {
  LeagueReach,
  RankedRow,
  RankingSelection,
} from "@/lib/ranking/contract";
import { OverviewPanel, type Compared } from "./overview-panel";
import { RankingTable } from "./ranking-table";
import "./overview-panel.css";
import "./ranking-workspace.css";

function rowItem(target: EventTarget | null): ItemId | undefined {
  if (!(target instanceof Element)) return undefined;
  const row = target.closest<HTMLElement>("tr[data-item]");
  return (row?.dataset.item as ItemId | undefined) ?? undefined;
}

/**
 * Risers and Fallers, and the overview panel of the clicked row beside them. The open item lives in the address, so the
 * panel survives a refresh; the tables stack into a narrower column at once while the comparison loads.
 */
export function RankingWorkspace(props: {
  selection: RankingSelection;
  risers: readonly RankedRow[];
  fallers: readonly RankedRow[];
  reaches: readonly LeagueReach[];
  comparison: Compared | null;
}) {
  const { selection, risers, fallers, reaches, comparison } = props;
  const { query } = selection;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useOptimistic<ItemId | undefined>(
    comparison?.item.itemId,
  );
  const [last, setLast] = useState<ItemId | undefined>(open);
  const tables = useRef<HTMLDivElement>(null);
  const others = query.leagues.kind === "some" ? query.leagues.others : [];
  const tabStop =
    open ?? last ?? risers[0]?.item.itemId ?? fallers[0]?.item.itemId;

  const select = (item: ItemId | undefined) => {
    if (item !== undefined) setLast(item);
    startTransition(() => {
      setOpen(item);
      router.push(
        selectionHref({
          selection,
          change:
            item === undefined ? { kind: "close" } : { kind: "open", item },
        }),
        { scroll: false },
      );
    });
  };

  /** Closes the panel and hands focus back to the row it compared, so the arrow keys carry on from there. */
  const close = () => {
    if (open === undefined) return;
    tables.current
      ?.querySelector<HTMLElement>(`tr[data-item="${CSS.escape(open)}"]`)
      ?.focus();
    select(undefined);
  };

  const onEscape = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (document.querySelector(":popover-open") !== null) return;
    close();
  });

  useEffect(() => {
    if (open === undefined) return;
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [open]);

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const item = rowItem(event.target);
    if (item === undefined || item === open) return;
    select(item);
  };

  /** Up and Down walk the visible rows in reading order, Risers then Fallers, and stop at either end; Enter or Space opens the focused row. */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const item = rowItem(event.target);
    if (item === undefined) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (item !== open) select(item);
      return;
    }
    const step =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const rows = [
      ...event.currentTarget.querySelectorAll<HTMLElement>("tr[data-item]"),
    ];
    const next =
      rows[rows.findIndex((row) => row.dataset.item === item) + step];
    if (next === undefined) return;
    next.focus();
    select(next.dataset.item as ItemId);
  };

  const table = (name: "risers" | "fallers", rows: readonly RankedRow[]) => (
    <RankingTable
      table={name}
      rows={rows}
      upTo={query.upTo}
      others={others}
      reaches={reaches}
      base={query.base}
      selected={open}
      tabStop={tabStop}
    />
  );

  return (
    <div
      className={open === undefined ? "workspace" : "workspace workspace-open"}
    >
      <div
        ref={tables}
        className="tables"
        id="ranking-tables"
        role="tabpanel"
        aria-labelledby="rank-by-active"
        onClick={onClick}
        onKeyDown={onKeyDown}
      >
        {table("risers", risers)}
        {table("fallers", fallers)}
      </div>
      {open === undefined ? null : comparison === null ? (
        <aside
          className="overview overview-loading"
          aria-busy="true"
          aria-label="Loading the overview"
        />
      ) : (
        <OverviewPanel
          comparison={comparison}
          upTo={query.upTo}
          base={query.base}
          busy={pending && open !== comparison.item.itemId}
          onClose={close}
        />
      )}
    </div>
  );
}
