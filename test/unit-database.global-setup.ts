import {
  localSupabaseDatabaseUrl,
  prepareLocalDatabase,
} from "@/test/helpers/local-database";

/**
 * Under Stryker, builds this test runner process's own unit-test database from the migrations once, before its first
 * run; outside Stryker the tests use the database the Supabase CLI already migrated.
 */
export default async function setup(): Promise<void> {
  if (process.env.STRYKER_MUTATOR_WORKER === undefined) return;
  await prepareLocalDatabase(localSupabaseDatabaseUrl);
}
