"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { BaseCurrency } from "@/lib/economy/conversion";
import { REALM_TYPES, type EconomyType } from "@/lib/economy/realms";
import { type LeagueName, type LeagueStanding, leagueDay, type Realm } from "@/lib/economy/types";
import { MAX_UP_TO, rankingHref, type RankingSearch } from "@/lib/ranking/search";
import { BASE_LABELS, REALM_LABELS, typeLabel } from "./format";

type ListedLeague = { readonly name: LeagueName; readonly standing: LeagueStanding };

export function ControlsBar(props: {
  search: RankingSearch;
  leagues: readonly ListedLeague[];
  selected: readonly LeagueName[];
}) {
  const { search, leagues, selected } = props;
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const go = (next: RankingSearch) => {
    startTransition(() => router.push(rankingHref(next), { scroll: false }));
  };

  const toggleLeague = (name: LeagueName, checked: boolean) => {
    const chosen = new Set(selected);
    if (checked) chosen.add(name);
    else chosen.delete(name);
    const ordered = leagues.map((league) => league.name).filter((league) => chosen.has(league));
    go({ ...search, leagues: ordered, rankBy: search.rankBy !== null && chosen.has(search.rankBy) ? search.rankBy : null });
  };

  return (
    <div className="controls" role="group" aria-label="Ranking controls" aria-busy={pending}>
      <Segmented
        legend="Realm"
        name="realm"
        options={(["poe1", "poe2"] as const).map((realm) => ({ value: realm, label: REALM_LABELS[realm] }))}
        value={search.realm}
        onChange={(realm: Realm) =>
          go({ ...search, realm, type: "Currency", leagues: "default", rankBy: null })
        }
      />
      <Segmented
        legend="Base currency"
        name="base"
        options={(["divine", "chaos", "exalted"] as const).map((base) => ({ value: base, label: BASE_LABELS[base] }))}
        value={search.base}
        onChange={(base: BaseCurrency) => go({ ...search, base })}
      />
      <label className="control">
        <span className="control-label">Type</span>
        <select
          className="select"
          value={search.type}
          onChange={(event) => go({ ...search, type: event.target.value as EconomyType })}
        >
          {REALM_TYPES[search.realm].map((type) => (
            <option key={type} value={type}>
              {typeLabel(type)}
            </option>
          ))}
        </select>
      </label>
      <LeaguePicker leagues={leagues} selected={selected} onToggle={toggleLeague} />
      <UpToDay value={search.upTo} onCommit={(upTo) => go({ ...search, upTo: leagueDay(upTo) })} />
      <label className="control switch">
        <input
          type="checkbox"
          role="switch"
          checked={search.lowVolume === "shown"}
          onChange={(event) => go({ ...search, lowVolume: event.target.checked ? "shown" : "hidden" })}
        />
        <span className="switch-track" aria-hidden="true" />
        <span>Show low volume</span>
      </label>
    </div>
  );
}

function Segmented<V extends string>(props: {
  legend: string;
  name: string;
  options: readonly { value: V; label: string }[];
  value: V;
  onChange: (value: V) => void;
}) {
  return (
    <fieldset className="control">
      <legend className="control-label">{props.legend}</legend>
      <div className="segmented">
        {props.options.map((option) => (
          <label key={option.value} className="segment">
            <input
              type="radio"
              name={props.name}
              value={option.value}
              checked={props.value === option.value}
              onChange={() => props.onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function LeaguePicker(props: {
  leagues: readonly ListedLeague[];
  selected: readonly LeagueName[];
  onToggle: (name: LeagueName, checked: boolean) => void;
}) {
  const { leagues, selected, onToggle } = props;
  const summary =
    selected.length === 0 ? "None selected" : selected.length <= 2 ? selected.join(", ") : `${selected.length} selected`;
  return (
    <div className="control">
      <span className="control-label" id="leagues-label">
        Leagues
      </span>
      <button type="button" className="select picker-button" popoverTarget="league-picker" aria-describedby="leagues-label">
        {summary}
      </button>
      <fieldset id="league-picker" className="picker" popover="auto" aria-labelledby="leagues-label">
        {leagues.length === 0 ? (
          <p className="picker-empty">No leagues synced for this realm yet.</p>
        ) : (
          (["current", "ended"] as const).map((standing) => {
            const group = leagues.filter((league) => league.standing === standing);
            if (group.length === 0) return null;
            return (
              <div key={standing} className="picker-group">
                <p className="picker-heading">{standing === "current" ? "Current" : "Ended"}</p>
                {group.map((league) => (
                  <label key={league.name} className="check">
                    <input
                      type="checkbox"
                      checked={selected.includes(league.name)}
                      onChange={(event) => onToggle(league.name, event.target.checked)}
                    />
                    <span>{league.name}</span>
                  </label>
                ))}
              </div>
            );
          })
        )}
      </fieldset>
    </div>
  );
}

function UpToDay(props: { value: number; onCommit: (value: number) => void }) {
  const { value, onCommit } = props;
  const [draft, setDraft] = useState(String(value));
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(String(value));
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  const commit = (text: string) => {
    const day = Number(text);
    if (Number.isInteger(day) && day >= 1 && day <= MAX_UP_TO && day !== value) onCommit(day);
  };

  return (
    <label className="control up-to">
      <span className="control-label">Window</span>
      <span className="up-to-field">
        <span>Up to day</span>
        <input
          className="number"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_UP_TO}
          value={draft}
          onChange={(event) => {
            const text = event.target.value;
            setDraft(text);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => commit(text), 450);
          }}
          onBlur={() => {
            clearTimeout(timer.current);
            commit(draft);
          }}
        />
      </span>
    </label>
  );
}
