/**
 * Assert the schema guarantees that .SPEC.md §7 leans on but SQL alone does not
 * make obvious. Run against a migrated database:
 *
 *   DATABASE_URL=postgres://weave:weave@localhost:5432/weave pnpm schema:test
 *
 * These five are here because each one is a place the schema could silently stop
 * doing its job while every query still succeeded — a dictionary that stops
 * deduplicating, or an "append-only" ledger the app can quietly rewrite.
 * Everything runs in a transaction that is always rolled back.
 */
import pg from "pg";

const checks = [
  {
    name: "dictionary dedupes NULL datatype/lang (NULLS NOT DISTINCT)",
    sql: "INSERT INTO term (kind, lexical) VALUES (2, '__selftest'), (2, '__selftest')",
    expect: /term_unique/,
  },
  {
    name: "only literals carry datatype/lang",
    sql: "INSERT INTO term (kind, lexical, lang) VALUES (0, '__selftest:iri', 'en')",
    expect: /term_literal_only/,
  },
  {
    name: "a term is never both language-tagged and datatyped",
    sql: "INSERT INTO term (kind, lexical, datatype_id, lang) VALUES (2, '__selftest', 1, 'en')",
    expect: /term_lang_xor_datatype/,
  },
  {
    name: "provenance rejects UPDATE",
    sql: `INSERT INTO provenance (hash, actor_id, activity) VALUES ('\\x00', '__selftest', 'Create');
          UPDATE provenance SET actor_id = 'tampered' WHERE actor_id = '__selftest'`,
    expect: /append-only/,
  },
  {
    name: "provenance rejects DELETE",
    sql: `INSERT INTO provenance (hash, actor_id, activity) VALUES ('\\x00', '__selftest', 'Create');
          DELETE FROM provenance WHERE actor_id = '__selftest'`,
    expect: /append-only/,
  },
];

const run = async () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  let failed = 0;
  for (const { name, sql, expect } of checks) {
    await client.query("BEGIN");
    let message = null;
    try {
      await client.query(sql);
    } catch (err) {
      message = err.message;
    }
    await client.query("ROLLBACK");

    const ok = message !== null && expect.test(message);
    if (!ok) failed += 1;
    const status = ok ? "ok  " : "FAIL";
    const detail = ok ? "" : ` — got: ${message ?? "no error"}`;
    console.log(`${status} ${name}${detail}`);
  }
  await client.end();
  if (failed) {
    console.error(`${failed} schema check(s) failed`);
    process.exit(1);
  }
};

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
