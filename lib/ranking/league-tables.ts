import { type IsoDay, type LeagueDay, leagueDay } from "@/lib/economy/types";

const MS_PER_DAY = 86_400_000;

export function leagueDayOf(dayZero: IsoDay, day: IsoDay): LeagueDay {
  return leagueDay(Math.round((Date.parse(day) - Date.parse(dayZero)) / MS_PER_DAY));
}
