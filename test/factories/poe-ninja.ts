export type Realm = "poe1" | "poe2";

export type IndexStateLeague = {
  name: string;
  url: string;
  displayName: string;
  isPrivate: boolean;
  hardcore?: boolean;
  indexed?: boolean;
};

export type IndexState = {
  economyLeagues: IndexStateLeague[];
  oldEconomyLeagues: IndexStateLeague[];
  buildLeagues: IndexStateLeague[];
};

export type ExchangeItem = {
  id: string;
  name: string;
  image: string;
  category: string;
  detailsId: string;
};

export type ExchangeCore = {
  items: ExchangeItem[];
  rates: Record<string, number>;
  primary: string;
  secondary: string;
};

export type ExchangeLine = {
  id: string;
  primaryValue: number;
  volumePrimaryValue: number;
  maxVolumeCurrency: string;
  maxVolumeRate: number;
  sparkline: { totalChange: number; data: number[] };
};

export type ExchangeOverview = {
  core: ExchangeCore;
  lines: ExchangeLine[];
  items: ExchangeItem[];
};

export type HistoryPoint = {
  timestamp: string;
  rate: number;
  volumePrimaryValue: number;
};

export type ExchangeDetails = {
  item: ExchangeItem;
  pairs: { id: string; rate: number; volumePrimaryValue: number; history: HistoryPoint[] }[];
  core: ExchangeCore;
};

/** One exchange `type` of one league: its overview and the details of every item, keyed by `detailsId`. */
export type TypeEconomy = {
  overview: ExchangeOverview;
  details: Record<string, ExchangeDetails>;
};

/** What poe.ninja serves for one realm: its index-state and the economy of each league, keyed by league name then type. */
export type RealmScenario = {
  indexState: IndexState;
  economies: Record<string, Record<string, TypeEconomy>>;
};

export type PoeNinjaScenario = Partial<Record<Realm, RealmScenario>>;

/** An index-state entry as poe.ninja lists it; PoE 2 entries also carry `hardcore` and `indexed`. */
export function indexStateLeague(
  realm: Realm,
  name: string,
  options: { isPrivate?: boolean; hardcore?: boolean } = {},
): IndexStateLeague {
  const entry: IndexStateLeague = {
    name,
    url: name.toLowerCase().replace(/[^a-z0-9]/g, ""),
    displayName: name,
    isPrivate: options.isPrivate ?? false,
  };
  if (realm === "poe2") {
    entry.hardcore = options.hardcore ?? /^(HC |Hardcore)/.test(name);
    entry.indexed = true;
  }
  return entry;
}

function exchangeItem(id: string, name: string, detailsId: string): ExchangeItem {
  return {
    id,
    name,
    image: `/gen/image/${detailsId}.png`,
    category: "Currency",
    detailsId,
  };
}

const coreItemsByRealm: Record<Realm, ExchangeItem[]> = {
  poe1: [exchangeItem("chaos", "Chaos Orb", "chaos-orb"), exchangeItem("divine", "Divine Orb", "divine-orb")],
  poe2: [
    exchangeItem("divine", "Divine Orb", "divine-orb"),
    exchangeItem("chaos", "Chaos Orb", "chaos-orb"),
    exchangeItem("exalted", "Exalted Orb", "exalted-orb"),
  ],
};

function exchangeCore(realm: Realm): ExchangeCore {
  return realm === "poe1"
    ? { items: coreItemsByRealm.poe1, rates: { divine: 0.005354 }, primary: "chaos", secondary: "divine" }
    : { items: coreItemsByRealm.poe2, rates: { chaos: 32.5, exalted: 410 }, primary: "divine", secondary: "chaos" };
}

function dailyHistory(firstDay: string, days: number, rate: number): HistoryPoint[] {
  const start = Date.parse(`${firstDay}T00:00:00Z`);
  return Array.from({ length: days }, (_, index) => ({
    timestamp: new Date(start + index * 86_400_000).toISOString().replace(".000Z", "Z"),
    rate: rate * (1 + index / 100),
    volumePrimaryValue: 1 + index / 10,
  })).reverse();
}

/**
 * A league's `Currency` economy as poe.ninja serves it: the realm's core items plus Orb of Alchemy,
 * each with details whose history runs daily from `firstDay` for `days` days, newest first.
 * `firstDayByItem` moves the history start of the items it names (by item id), e.g. a late item.
 */
export function currencyEconomy(
  realm: Realm,
  options: { firstDay?: string; days?: number; firstDayByItem?: Record<string, string> } = {},
): Record<string, TypeEconomy> {
  const firstDay = options.firstDay ?? "2026-11-20";
  const days = options.days ?? 3;
  const core = exchangeCore(realm);
  const alch = exchangeItem("alch", "Orb of Alchemy", "orb-of-alchemy");
  const allItems = [...core.items, alch];
  const details: Record<string, ExchangeDetails> = {};
  for (const item of allItems) {
    details[item.detailsId] = {
      item,
      pairs: [core.primary, core.secondary]
        .filter((pairId) => pairId !== item.id)
        .map((pairId) => {
          const history = dailyHistory(options.firstDayByItem?.[item.id] ?? firstDay, days, 0.0009211);
          return { id: pairId, rate: history[0].rate, volumePrimaryValue: history[0].volumePrimaryValue, history };
        }),
      core,
    };
  }
  return {
    Currency: {
      overview: {
        core,
        lines: [
          {
            id: "alch",
            primaryValue: 0.0009,
            volumePrimaryValue: 1.17,
            maxVolumeCurrency: core.secondary,
            maxVolumeRate: 1086,
            sparkline: { totalChange: -8.2, data: [0, -1.5, -3, -4.1, -6, -7.3, -8.2] },
          },
        ],
        items: [alch],
      },
      details,
    },
  };
}
