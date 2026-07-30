/**
 * Apply the SQL files in app/migrations, in filename order, exactly once each.
 *
 *   pnpm migrate          apply pending migrations
 *   pnpm migrate --reset  drop and recreate the schema, then apply everything
 *
 * No migration framework: the whole contract is "run these files in order, record
 * which ones ran and what they said". Each file runs inside its own transaction, so a
 * failure leaves the database on the last good migration rather than half-applied.
 *
 * Two things beyond that contract, both explained where they are implemented below:
 * `ADOPTED`, which stops a collapsed baseline re-applying to a database that already
 * has its schema, and the sha256 in `_migration.checksum`, which warns when an
 * applied file has been edited since.
 *
 * ponytail: there are no down-migrations. Rolling a migration back means editing
 * forward with a new file, or --reset in local dev. Ceiling: that is fine while the
 * only deployment is local compose; the first production database is when a real
 * down path (or expand/contract discipline) has to exist.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../migrations");
const RESET = process.argv.includes("--reset");

// Serialises concurrent migrators (compose starts the app the moment this exits).
const LOCK_KEY = 8_675_309;

/*
 * Baselines, and the databases that already contain them.
 *
 * 0003_baseline.sql is the collapse of ten files (see its header). It is NOT
 * idempotent and must not be made so — `CREATE TABLE IF NOT EXISTS` on a baseline
 * would half-converge a database that is one column behind and call it success. So
 * the skip is decided here instead: a database whose `_migration` already names the
 * value below has the whole pre-collapse schema, so the baseline is RECORDED as
 * applied without being run.
 *
 * The marker is the LAST of the collapsed files, deliberately. Keying on the first
 * ("has 0001") would adopt a database that started the old sequence and stopped
 * halfway, marking work done that was never done; keyed on the last, such a database
 * instead runs the baseline and fails loudly on `CREATE TABLE term`, which is the
 * right outcome for a schema nobody can describe. A virgin database has no
 * `_migration` table at all, matches nothing, and applies the baseline normally.
 *
 * The superseded rows are LEFT in `_migration`. They are the record of how this
 * database got here, their files are gone so nothing re-runs them, and the checksum
 * check below skips rows with no file on disk.
 */
const ADOPTED = { "0003_baseline.sql": "0010_dead_constraints.sql" };

const checksum = (sql) => createHash("sha256").update(sql).digest("hex");

// Records a baseline as applied, without running it, on a database that already has
// its schema. `applied` is updated in place so the caller's pending list agrees.
const adopt = async (client, applied, sql) => {
  for (const [baseline, marker] of Object.entries(ADOPTED)) {
    if (!applied.has(marker) || applied.has(baseline) || !sql.has(baseline)) continue;
    console.log(
      `adopting ${baseline}: ${marker} is applied, so its schema is already here`,
    );
    const hash = checksum(sql.get(baseline));
    await client.query("INSERT INTO _migration (name, checksum) VALUES ($1, $2)", [
      baseline,
      hash,
    ]);
    applied.set(baseline, hash);
  }
};

/*
 * An applied file that has since changed is a WARNING, never a failure. Editing the
 * comments in a migration is legitimate and this project has done it twice; refusing
 * to start over a reworded paragraph would be the checksum making decisions it is not
 * qualified to make. What it is for is the other case — a statement edited after it
 * ran, where the database no longer matches the file that claims to describe it, and
 * nothing else in the system would ever say so.
 *
 * Rows with a NULL checksum predate the column; rows whose file is gone were
 * superseded by a baseline. Neither is comparable, so neither warns.
 */
const warnOnEdits = (applied, sql) => {
  for (const [name, recorded] of applied) {
    if (!recorded || !sql.has(name)) continue;
    const now = checksum(sql.get(name));
    if (now === recorded) continue;
    console.warn(
      `WARNING: ${name} has changed since it was applied ` +
        `(recorded ${recorded.slice(0, 12)}, now ${now.slice(0, 12)}). ` +
        `The database was built from the earlier version. If the edit was more ` +
        `than comments, this database is not what the file describes.`,
    );
  }
};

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

    // `_migration` is this script's own bookkeeping, not a migrated table, so it
    // catches up in place rather than in a migration file.
    await client.query(`
      CREATE TABLE IF NOT EXISTS _migration (
        name       TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      ALTER TABLE _migration ADD COLUMN IF NOT EXISTS checksum TEXT
    `);
    const { rows } = await client.query("SELECT name, checksum FROM _migration");
    const applied = new Map(rows.map((r) => [r.name, r.checksum]));

    const files = readdirSync(DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    const sql = new Map(files.map((f) => [f, readFileSync(path.join(DIR, f), "utf8")]));

    await adopt(client, applied, sql);
    warnOnEdits(applied, sql);

    const pending = files.filter((f) => !applied.has(f));

    for (const name of pending) {
      console.log(`applying ${name}`);
      await client.query("BEGIN");
      try {
        await client.query(sql.get(name));
        await client.query("INSERT INTO _migration (name, checksum) VALUES ($1, $2)", [
          name,
          checksum(sql.get(name)),
        ]);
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
