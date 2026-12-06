import postgres from "postgres";

/** The local Supabase CLI database started with `pnpm db:start`; the unit tests empty its tables before each test. */
export const localSupabaseDatabaseUrl =
  "postgresql://postgres:postgres@127.0.0.1:54422/postgres";

/**
 * A database of its own on the same local server for the E2E flows and the `next dev` they drive, built from the same
 * migrations by the Playwright global setup, so a unit run truncating `localSupabaseDatabaseUrl` never wipes a flow's seeds.
 */
export const localE2eDatabaseUrl =
  "postgresql://postgres:postgres@127.0.0.1:54422/trading_exile_e2e";

const connections = new Map<string, postgres.Sql>();

/** A connection to a local database, the unit tests' one by default, for seeding it or reading back what a store wrote. */
export function localDatabase(
  url: string = localSupabaseDatabaseUrl,
): postgres.Sql {
  let connection = connections.get(url);
  if (connection === undefined) {
    connection = postgres(url, {
      max: 1,
      // postgres.js swaps a connection out after 30–60 min by default, which silently drops the session advisory locks
      // the E2E flows hold on it through `shareRealm`.
      max_lifetime: null,
      onnotice: () => {},
      // The local database runs with extra_float_digits = 0, which cuts float8 to 15 significant digits on read.
      connection: { extra_float_digits: 3 },
    });
    connections.set(url, connection);
  }
  return connection;
}

/** Empties `item_history`, `items`, `leagues` and `realm_listings`; a database that is not running fails as infrastructure. */
export async function emptyLeagueTables(): Promise<void> {
  try {
    await localDatabase()`truncate item_history, items, leagues, realm_listings cascade`;
  } catch (error) {
    throw new Error(
      `Local Supabase database unreachable at ${localSupabaseDatabaseUrl} (start it with \`pnpm db:start\`): ${String(error)}`,
    );
  }
}

export async function closeLocalDatabase(): Promise<void> {
  const open = [...connections.values()];
  connections.clear();
  await Promise.all(open.map((connection) => connection.end()));
}
