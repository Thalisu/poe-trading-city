// @vitest-environment node
import { afterAll, beforeEach, expect, test } from "vitest";
import { REALM_TYPES } from "@/lib/economy/realms";
import { PoeNinjaError } from "@/lib/poe-ninja/client";
import { REFRESH_INTERVAL_MS, syncRealms } from "@/lib/sync/sync-realms";
import type { LeagueProgress } from "@/lib/store/contract";
import { connectStore } from "@/lib/store/league-store";
import {
  indexStateLeague,
  leagueEconomy,
  type PoeNinjaScenario,
  type Realm,
} from "@/test/factories/poe-ninja";
import { servedHistory } from "@/test/factories/served-history";
import { fakeClock } from "@/test/mocks/clock";
import {
  cutDetailsRequest,
  detailsItemId,
  detailsUrls,
  etagFor,
  fakePoeNinjaFetch,
} from "@/test/mocks/poe-ninja";
import {
  closeLocalDatabase,
  emptyLeagueTables,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";

beforeEach(async () => {
  await emptyLeagueTables();
});

afterAll(async () => {
  await closeLocalDatabase();
});

test("answers per league how many listed items have their history stored out of the items found and when that history last changed: at the last item a cut run stored, every item once resumed, and unchanged through a refresh answered 304", async () => {
  const realm: Realm = "poe1";
  const types = REALM_TYPES[realm];
  const economy = leagueEconomy(realm, types);
  const scenario: PoeNinjaScenario = {
    [realm]: {
      indexState: {
        economyLeagues: [indexStateLeague(realm, "Covens")],
        oldEconomyLeagues: [],
        buildLeagues: [],
      },
      economies: { Covens: economy },
    },
  };
  const cutType = types[2];
  const cutDetailsId = economy[cutType].overview.items[1].detailsId;
  const cut = cutDetailsRequest({
    league: "Covens",
    type: cutType,
    detailsId: cutDetailsId,
  });
  const listedIn = (requests: readonly { url: string }[]) =>
    new Set(
      requests
        .map(({ url }) => new URL(url))
        .filter(({ pathname }) => pathname.endsWith("/overview"))
        .flatMap(({ searchParams }) => {
          const { overview } = economy[searchParams.get("type") ?? ""];
          return [...overview.items, ...overview.core.items].map(
            ({ id }) => id,
          );
        }),
    );
  const lastUpdatedAt = (progress: readonly LeagueProgress[]) => {
    const [{ lastUpdated }] = progress;
    return lastUpdated.kind === "at" ? lastUpdated.at.getTime() : Number.NaN;
  };
  const covens = { realm, name: "Covens" };

  const clock = fakeClock();
  const poeNinja = fakePoeNinjaFetch({
    scenario,
    clock,
    interruptions: [cut],
    etags: true,
  });
  const run = async (fetch: typeof poeNinja.fetch) => {
    const store = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
    try {
      await syncRealms({ realms: [realm], fetch, clock, store });
    } finally {
      await store.close();
    }
  };
  const reader = connectStore({ databaseUrl: localSupabaseDatabaseUrl });
  try {
    const firstRunStart = clock.now();
    await expect(run(poeNinja.fetch)).rejects.toThrow(PoeNinjaError);
    const firstRun = [...poeNinja.requests];
    const cutRequest = firstRun.find(({ url }) => cut.matches(new URL(url)));
    const storedBeforeCut = new Set(
      detailsUrls(firstRun.filter((request) => request !== cutRequest)).map(
        (url) => detailsItemId(economy, url),
      ),
    );
    const listedBeforeCut = listedIn(firstRun);
    expect(storedBeforeCut.size).toBeGreaterThan(0);
    expect(storedBeforeCut.size).toBeLessThan(listedBeforeCut.size);

    const afterCut = await reader.leagueProgress({ realm });
    expect(afterCut).toEqual([
      {
        league: covens,
        standing: "current",
        items: { synced: storedBeforeCut.size, found: listedBeforeCut.size },
        lastUpdated: { kind: "at", at: expect.any(Date) },
      },
    ]);
    expect(lastUpdatedAt(afterCut)).toBeGreaterThanOrEqual(firstRunStart);
    expect(lastUpdatedAt(afterCut)).toBeLessThanOrEqual(
      cutRequest?.startedAt ?? Number.NaN,
    );

    await run(poeNinja.fetch);
    const servedItemIds = new Set(
      servedHistory(economy, types).map(({ itemId }) => itemId),
    );
    const resumed = await reader.leagueProgress({ realm });
    expect(resumed).toEqual([
      {
        league: covens,
        standing: "current",
        items: { synced: servedItemIds.size, found: servedItemIds.size },
        lastUpdated: { kind: "at", at: expect.any(Date) },
      },
    ]);
    expect(lastUpdatedAt(resumed)).toBeGreaterThan(lastUpdatedAt(afterCut));
    expect(lastUpdatedAt(resumed)).toBeLessThanOrEqual(clock.now());

    const refreshStart = poeNinja.requests.length;
    let duringRefresh: readonly LeagueProgress[] | undefined;
    const observingFetch: typeof poeNinja.fetch = async (input, init) => {
      const url = new URL(input.toString());
      if (
        duringRefresh === undefined &&
        url.pathname.endsWith("/overview") &&
        url.searchParams.get("type") === types[1]
      ) {
        duringRefresh = await reader.leagueProgress({ realm });
      }
      return poeNinja.fetch(input, init);
    };
    await clock.sleep(REFRESH_INTERVAL_MS);
    await run(observingFetch);
    const refreshRequests = poeNinja.requests.slice(refreshStart);
    expect(refreshRequests.length).toBeGreaterThan(0);
    expect(
      refreshRequests.map(({ url, ifNoneMatch }) => ({ url, ifNoneMatch })),
    ).toEqual(
      refreshRequests.map(({ url }) => ({ url, ifNoneMatch: etagFor(url) })),
    );
    expect(clock.now()).toBeGreaterThan(lastUpdatedAt(resumed));

    expect(duringRefresh).toEqual(resumed);
    expect(await reader.leagueProgress({ realm })).toEqual(resumed);
  } finally {
    await reader.close();
  }
});
