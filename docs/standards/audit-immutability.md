---
type: Standard
title: Audit & Immutability
description: "The single append-only provenance table: append-only DB constraints, hash-chain + ed25519 signing, typed event shape, and export verification."
tags: [standards, audit, provenance, immutability, security]
timestamp: 2026-06-30T00:00:00Z
resource: docs/standards/audit-immutability.md
---

# Audit & Immutability Standards

The system has **one** immutable audit/provenance table in Postgres, modelled with PROV-O
semantics. Every part of the app **writes to it**; nothing runs its own parallel audit store.

These rules gate generated code: any module that creates its own parallel,
mutable audit table, or that lets an audit row be updated or deleted, is a defect.

## Single table, PROV-O modelled

**ADVISORY** — the one `provenance` table exists (migration 0003), but no command asserts that no feature grows a parallel audit store.

- There is exactly one audit/provenance table. Do not create a per-feature audit table.
- The app writes an entry for every **consequential event**: data
  writes, version publishes, RBAC denials (HTTP 403), connector failures, budget
  rejections, settings changes.
- The semantic-web layer's PROV-O graph (`weave:graph/prov`, see
  [`semantic-web.md`](semantic-web.md)) and this relational audit table share the same
  canonical principal IRI for an actor, so a `prov:Activity`/`prov:Entity` pair and its
  corresponding audit row can always be cross-referenced.
- Any dashboard or "activity log" view in the UI renders **as a view** over this one table
  — it does not persist its own copy.

## Typed audit event shape

**ADVISORY** — and stale: the implemented `provenance` table (migration 0003, `src/lib/store/provenance.ts`) has seq/prev_hash/hash/actor_id/activity/target/payload and **no signature column**. Downgraded from an implied gate because the shape below was never built as written.

Every entry has this shape. Generated code populating an entry must supply all fields; the
chain fields are set by the write path, not the caller.

```ts
interface AuditEntry {
  seq: number; // monotonic sequence, DB-assigned
  ts: string; // UTC ISO-8601, DB-assigned at append
  actorPrincipalIri: string; // canonical principal IRI for the actor
  eventType: string; // open taxonomy, e.g. "rbac.denied", "version.published"
  targetIri: string; // the resource the event is about
  diffSummary: string; // human-readable summary of the change
  prevHash: string; // hash of the previous entry (write-path-set)
  hash: string; // hash over canonicalised entry + prevHash (write-path-set)
  signature: string; // ed25519 over the canonicalised entry + prevHash
}
```

**Rules:**

- `eventType` is an **open, registerable taxonomy** — not a fixed enum. Use dotted
  lower-case names.
- `actorPrincipalIri` is mandatory and is the canonical principal IRI for both human
  and any automated/system actor. Never write a bare username or `"user"` string.
- Never log PII into `diffSummary`.

## Append-only DB-constraint mechanism

**MACHINE-ENFORCED** (`pnpm schema:test`) — asserts UPDATE and DELETE on `provenance` raise, against a live migrated database.

Immutability is enforced at the **database-constraint level**, not by application
convention.

- The audit table grants `INSERT` only. `UPDATE` and `DELETE` are revoked from the
  application role; attempts are **rejected at the DB-constraint level** and the
  attempt **itself is logged**.
- Enforce with both: revoke `UPDATE`/`DELETE` privileges from the app role, **and** add
  a row-level rule/trigger that raises on `UPDATE`/`DELETE` so the constraint holds even
  for a mis-scoped grant.
- `seq` is monotonic and gap-free per partition; `prevHash` of entry *n* equals `hash`
  of entry *n-1*.

```sql
-- Application role can append only.
REVOKE UPDATE, DELETE ON audit_log FROM app_user;
GRANT INSERT, SELECT ON audit_log TO app_user;

-- Defence in depth: reject mutation even if a grant is mis-scoped.
CREATE RULE audit_no_update AS ON UPDATE TO audit_log DO INSTEAD NOTHING;
CREATE RULE audit_no_delete AS ON DELETE TO audit_log DO INSTEAD NOTHING;
```

## Signature / hash-chain scheme

**ADVISORY** — the hash chain is real and unit-tested (`canonical`/`chainHash` in `src/lib/store/provenance.ts`, covered by `pnpm test:unit`); the ed25519 signature described below is **not implemented** and was previously claimed as a gate (spec F3). Do not cite signing as a control until it exists.

Tamper-evidence requires a **chain**, not merely a per-entry signature.

For each new entry:

1. Build the **canonical form** of the entry (deterministic field order, UTF-8, no
   insignificant whitespace) over the typed fields **excluding** `hash` and `signature`.
2. `hash = SHA-256(canonical_entry || prevHash)`.
3. `signature = ed25519_sign(signingKey, canonical_entry || prevHash)`.
4. Append with `prevHash` = the prior entry's `hash`.

```ts
function seal(entry: AuditEntry, prevHash: string, signingKey: SigningKey): AuditEntry {
  const canonical = canonicalise(entry); // deterministic, excludes hash/signature
  const payload = Buffer.concat([canonical, Buffer.from(prevHash)]);
  entry.prevHash = prevHash;
  entry.hash = sha256(payload).toString("hex");
  entry.signature = signingKey.sign(payload).toString("hex");
  return entry;
}
```

- The signing key lives in a **managed secret store only** — never in source, env files,
  or logs (see `rules/security.md`).
- The genesis entry uses a fixed, documented `prevHash` sentinel (e.g. 64 zeros).

## Query and export-verification format

**ADVISORY** — the "tamper test (mandatory release gate)" below does not exist as a command; only the UPDATE/DELETE rejection is machine-checked (`pnpm schema:test`).

- Audit is **queryable** by date / actor / event-type / resource, **paginated**
  (default ≤ 500 rows/page, tunable).
- **Export** is **JSON or NDJSON**, each line one full entry including `prevHash`,
  `hash`, and `signature`.
- The export ships with a **chain-verification procedure** that a third party can run:

  1. For each entry, recompute `hash` over the canonicalised entry + `prevHash`;
     assert it equals the stored `hash`.
  2. Verify the ed25519 `signature` over the same payload with the published public key.
  3. Assert each entry's `prevHash` equals the previous entry's `hash` and `seq` is
     contiguous.

- **Tamper test (mandatory release gate):** alter or delete any historical entry, then
  run verification — it **must fail at the named row**.

```ts
function verifyChain(entries: AuditEntry[], publicKey: VerifyKey): void {
  let prev = GENESIS_PREV_HASH;
  for (const e of entries) {
    const payload = Buffer.concat([canonicalise(e), Buffer.from(prev)]);
    if (e.hash !== sha256(payload).toString("hex")) {
      throw new Error(`hash mismatch at seq ${e.seq}`);
    }
    publicKey.verify(payload, Buffer.from(e.signature, "hex")); // throws on tamper
    if (e.prevHash !== prev) throw new Error(`chain break at seq ${e.seq}`);
    prev = e.hash;
  }
}
```

## Checklist (generated code must satisfy)

**ADVISORY** — except the append-only items, which `pnpm schema:test` covers.

- [ ] No feature has its own mutable audit table; all writes go to the one audit table.
- [ ] Every consequential event (writes, 403s, publishes, connector/budget failures,
      settings changes) writes a typed entry.
- [ ] `actorPrincipalIri` is a canonical principal IRI, never a bare username.
- [ ] Audit table is append-only at the DB-constraint level (revoke + rule/trigger);
      UPDATE/DELETE attempts are logged.
- [ ] Each entry hash-chains to the previous and carries an ed25519 signature over the
      canonicalised entry + prevHash; signing key in a managed secret store.
- [ ] Export is JSON/NDJSON with a runnable chain-verification procedure.
- [ ] A tamper test fails verification at the altered row.
- [ ] Any "activity log" UI is a read-only view over the one audit table.
