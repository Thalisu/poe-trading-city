"use client";

import { useState } from "react";
import type { BaseCurrency } from "@/lib/economy/conversion";
import type { ComparisonAnswer, LeagueComparison, Verdict } from "@/lib/ranking/contract";
import { formatChange } from "./format";
import { ItemIcon } from "./item-icon";
import { OverlayChart, type ChartScale } from "./overlay-chart";

export type Compared = Extract<ComparisonAnswer, { kind: "compared" }>;

/** "Rose in 3 of 4 leagues" when other Leagues are compared; "Only {league} selected" when there is nothing to compare with. */
function verdictText(verdict: Verdict): string {
  switch (verdict.kind) {
    case "only":
      return `Only ${verdict.league} selected`;
    case "agreement":
      return `${verdict.direction === "rose" ? "Rose" : "Fell"} in ${verdict.agreeing} of ${verdict.of} leagues`;
  }
}

const SCALES: readonly { readonly value: ChartScale; readonly label: string }[] = [
  { value: "index", label: "Index" },
  { value: "rate", label: "Rate" },
];

/** The comparison of one ranked item across every selected League: verdict, overlay chart with coverage lanes, and facts table. */
export function OverviewPanel(props: { comparison: Compared; upTo: number; base: BaseCurrency; busy: boolean; onClose: () => void }) {
  const { comparison, upTo, base, busy, onClose } = props;
  const [scale, setScale] = useState<ChartScale>("index");
  const { item, verdict, leagues } = comparison;
  return (
    <aside className="overview" aria-labelledby="overview-title" aria-busy={busy}>
      <header className="overview-head">
        <div className="overview-heading">
          <ItemIcon name={item.name} />
          <h2 id="overview-title" className="overview-title">
            {item.name}
          </h2>
          <button type="button" className="overview-close" aria-label="Close the overview" title="Close (Esc)" onClick={onClose}>
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
              <path d="M2 2l8 8M10 2l-8 8" />
            </svg>
          </button>
        </div>
        <div className="overview-sub">
          <p className={`verdict verdict-${verdict.kind === "agreement" ? verdict.direction : "only"}`}>{verdictText(verdict)}</p>
          <fieldset className="segmented overview-scale">
            <legend className="sr-only">Chart scale</legend>
            {SCALES.map((option) => (
              <label key={option.value} className="segment">
                <input
                  type="radio"
                  name="overview-scale"
                  value={option.value}
                  checked={scale === option.value}
                  onChange={() => setScale(option.value)}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </fieldset>
        </div>
      </header>
      <OverlayChart leagues={leagues} upTo={upTo} scale={scale} base={base} />
      <FactsTable leagues={leagues} />
    </aside>
  );
}

function FactsTable(props: { leagues: readonly LeagueComparison[] }) {
  return (
    <div className="facts-scroll">
      <table className="facts" aria-label="Facts by League">
        <thead>
          <tr>
            <th scope="col">League</th>
            <th scope="col" className="facts-num">
              Change
            </th>
            <th scope="col" className="facts-num">
              Rank
            </th>
          </tr>
        </thead>
        <tbody>
          {props.leagues.map((league) => (
            <tr key={league.league}>
              <th scope="row">{league.league}</th>
              {league.kind === "traded" ? (
                <>
                  <td className="facts-num num">{formatChange(league.facts.change)}</td>
                  <td className="facts-num num">
                    {league.facts.standing.kind === "ranked"
                      ? `${league.facts.standing.table === "risers" ? "▲" : "▼"}${league.facts.standing.rank}`
                      : "–"}
                  </td>
                </>
              ) : (
                <td className="facts-none" colSpan={2}>
                  –
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
