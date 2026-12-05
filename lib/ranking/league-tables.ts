import { type IsoDay, type LeagueDay, leagueDay } from "@/lib/economy/types";
import type { Reach } from "@/lib/ranking/contract";
import type { RankingInputs } from "@/lib/store/league-store";

const MS_PER_DAY = 86_400_000;

export function leagueDayOf(dayZero: IsoDay, day: IsoDay): LeagueDay {
  return leagueDay(Math.round((Date.parse(day) - Date.parse(dayZero)) / MS_PER_DAY));
}

export function reachOfInputs(inputs: RankingInputs, of: LeagueDay): Reach {
  return inputs.kind === "unstarted" ? { kind: "unstarted" } : reachOf(leagueDayOf(inputs.dayZero, inputs.lastDay), of);
}

export function reachOf(last: LeagueDay, of: LeagueDay): Exclude<Reach, { readonly kind: "unstarted" }> {
  return last < of ? { kind: "capped", last, of } : { kind: "full" };
}
