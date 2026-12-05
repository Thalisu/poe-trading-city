import { z } from "zod";
import type {
  CorePair,
  DetailsId,
  HistoryPoint,
  IsoDay,
  ItemId,
  LeagueName,
  OverviewItem,
  PairHistory,
  Rate,
  Volume,
} from "@/lib/economy/types";

const indexStateLeagueSchema = z.object({
  name: z.string().transform((name) => name as LeagueName),
  isPrivate: z.boolean(),
});

export const indexStateSchema = z.object({
  economyLeagues: z.array(indexStateLeagueSchema),
  oldEconomyLeagues: z.array(indexStateLeagueSchema),
});

export type IndexState = z.infer<typeof indexStateSchema>;

const itemIdSchema = z.string().transform((id) => id as ItemId);

export type Overview = { readonly corePair: CorePair; readonly coreItems: readonly OverviewItem[] };

export const overviewSchema = z
  .object({
    core: z.object({
      primary: itemIdSchema,
      secondary: itemIdSchema,
      items: z.array(
        z.object({
          id: itemIdSchema,
          name: z.string(),
          detailsId: z.string().transform((id) => id as DetailsId),
        }),
      ),
    }),
  })
  .transform(
    ({ core }): Overview => ({
      corePair: { primary: core.primary, secondary: core.secondary },
      coreItems: core.items.map(({ id, name, detailsId }) => ({ itemId: id, detailsId, name })),
    }),
  );

const isoDaySchema = z.string().transform((timestamp, ctx): IsoDay => {
  const time = Date.parse(timestamp);
  if (Number.isNaN(time)) {
    ctx.addIssue({ code: "custom", message: "not a valid timestamp" });
    return z.NEVER;
  }
  return new Date(time).toISOString().slice(0, 10) as IsoDay;
});

const historyPointSchema = z
  .object({
    timestamp: isoDaySchema,
    rate: z.number().finite().positive(),
    volumePrimaryValue: z.number().finite().nonnegative(),
  })
  .transform(
    ({ timestamp, rate, volumePrimaryValue }): HistoryPoint => ({
      day: timestamp,
      rate: rate as Rate,
      volume: volumePrimaryValue as Volume,
    }),
  );

export type ItemDetails = { readonly pairs: readonly PairHistory[] };

export const detailsSchema = z
  .object({
    pairs: z.array(z.object({ id: itemIdSchema, history: z.array(historyPointSchema) })),
  })
  .transform(
    ({ pairs }): ItemDetails => ({ pairs: pairs.map(({ id, history }) => ({ pair: id, points: history })) }),
  );
