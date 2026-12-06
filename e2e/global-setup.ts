import {
  localE2eDatabaseUrl,
  prepareLocalDatabase,
} from "@/test/helpers/local-database";

/** Creates the E2E database on the local server when it is missing and applies every migration it has not had yet. */
export default async function globalSetup(): Promise<void> {
  await prepareLocalDatabase(localE2eDatabaseUrl);
}
