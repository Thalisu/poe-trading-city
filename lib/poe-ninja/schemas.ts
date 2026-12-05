import { z } from "zod";
import type { LeagueName } from "@/lib/economy/types";

const indexStateLeagueSchema = z.object({
  name: z.string().transform((name) => name as LeagueName),
  isPrivate: z.boolean(),
});

export const indexStateSchema = z.object({
  economyLeagues: z.array(indexStateLeagueSchema),
  oldEconomyLeagues: z.array(indexStateLeagueSchema),
});

export type IndexState = z.infer<typeof indexStateSchema>;
