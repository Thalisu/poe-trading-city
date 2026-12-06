import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import {
  localE2eDatabaseUrl,
  localSupabaseDatabaseUrl,
} from "@/test/helpers/local-database";

const migrationsDirectory = path.join(
  __dirname,
  "..",
  "supabase",
  "migrations",
);
const e2eDatabaseName = new URL(localE2eDatabaseUrl).pathname.slice(1);

async function createE2eDatabase(): Promise<void> {
  const server = postgres(localSupabaseDatabaseUrl, {
    max: 1,
    onnotice: () => {},
  });
  try {
    await server.unsafe(`create database ${e2eDatabaseName}`);
  } catch (error) {
    // 42P04 duplicate_database; 23505 when another checkout's setup creates it in the same instant.
    const code = (error as { code?: string }).code;
    if (code !== "42P04" && code !== "23505") {
      throw new Error(
        `Could not create ${e2eDatabaseName} on the local Supabase database at ${localSupabaseDatabaseUrl} (is it running? \`pnpm db:start\`): ${String(error)}`,
      );
    }
  } finally {
    await server.end();
  }
}

async function applyMigrations(): Promise<void> {
  const database = postgres(localE2eDatabaseUrl, {
    max: 1,
    onnotice: () => {},
  });
  try {
    // Several checkouts may start a run on this one database at once; the lock lets one of them migrate it.
    await database`select pg_advisory_lock(hashtext('e2e migrations'))`;
    await database`create table if not exists e2e_applied_migrations (name text primary key, checksum text not null)`;
    const files = (await readdir(migrationsDirectory))
      .filter((file) => file.endsWith(".sql"))
      .sort();
    for (const name of files) {
      const sql = await readFile(path.join(migrationsDirectory, name), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const [applied] = await database<
        { checksum: string }[]
      >`select checksum from e2e_applied_migrations where name = ${name}`;
      if (applied !== undefined) {
        if (applied.checksum !== checksum) {
          throw new Error(
            `Migration ${name} changed after it was applied to ${e2eDatabaseName}; drop it (\`drop database ${e2eDatabaseName}\`) and rerun`,
          );
        }
        continue;
      }
      await database.begin(async (tx) => {
        await tx.unsafe(sql);
        await tx`insert into e2e_applied_migrations (name, checksum) values (${name}, ${checksum})`;
      });
    }
  } finally {
    await database.end();
  }
}

/** Creates the E2E database on the local server when it is missing and applies every migration it has not had yet. */
export default async function globalSetup(): Promise<void> {
  await createE2eDatabase();
  await applyMigrations();
}
