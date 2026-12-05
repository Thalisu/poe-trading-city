import postgres from "postgres";

/** The local Supabase CLI database started with `pnpm db:start`. */
export const localSupabaseDatabaseUrl = "postgresql://postgres:postgres@127.0.0.1:54422/postgres";

let connection: postgres.Sql | undefined;

/** A connection to the local database for reading back what a store wrote. */
export function localDatabase(): postgres.Sql {
  connection ??= postgres(localSupabaseDatabaseUrl, { max: 1, onnotice: () => {} });
  return connection;
}

/** Empties `item_history`, `items` and `leagues`; a database that is not running fails as infrastructure. */
export async function emptyLeagueTables(): Promise<void> {
  try {
    await localDatabase()`truncate item_history, items, leagues cascade`;
  } catch (error) {
    throw new Error(
      `Local Supabase database unreachable at ${localSupabaseDatabaseUrl} (start it with \`pnpm db:start\`): ${String(error)}`,
    );
  }
}

export async function closeLocalDatabase(): Promise<void> {
  await connection?.end();
  connection = undefined;
}
