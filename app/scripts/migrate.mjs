/**
 * Apply the SQL files in app/migrations, in filename order, exactly once each.
 *
 *   pnpm migrate          apply pending migrations
 *   pnpm migrate --reset  drop and recreate the schema, then apply everything
 *
 * No migration framework: the whole contract is "run these files in order, record
 * which ones ran". Each file runs inside its own transaction, so a failure leaves
 * the database on the last good migration rather than half-applied.
 *
 * ponytail: there are no down-migrations. Rolling a migration back means editing
 * forward with a new file, or --reset in local dev. Ceiling: that is fine while the
 * only deployment is local compose; the first production database is when a real
 * down path (or expand/contract discipline) has to exist.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../migrations");
const RESET = process.argv.includes("--reset");

// Serialises concurrent migrators (compose starts the app the moment this exits).
const LOCK_KEY = 8_675_309;

const run = async () => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  if (RESET && process.env.NODE_ENV === "production") {
    throw new Error("--reset refuses to run with NODE_ENV=production");
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);

    if (RESET) {
      console.log("reset: dropping schema public");
      await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS _migration (
        name       TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    const { rows } = await client.query("SELECT name FROM _migration");
    const applied = new Set(rows.map((r) => r.name));

    const pending = readdirSync(DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .filter((f) => !applied.has(f));

    for (const name of pending) {
      console.log(`applying ${name}`);
      await client.query("BEGIN");
      try {
        await client.query(readFileSync(path.join(DIR, name), "utf8"));
        await client.query("INSERT INTO _migration (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`migration ${name} failed: ${err.message}`, { cause: err });
      }
    }
    console.log(pending.length ? `applied ${pending.length} migration(s)` : "up to date");
  } finally {
    await client.end();
  }
};

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
