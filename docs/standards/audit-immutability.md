---
type: Standard
title: Audit & Immutability
description: "One append-only provenance table: what the database enforces, what the app must write, and what is not built."
tags: [standards, audit, provenance, immutability, security]
timestamp: 2026-07-30T00:00:00Z
resource: docs/standards/audit-immutability.md
---

# Audit & Immutability Standards

There is **one** append-only provenance table in Postgres, modelled on PROV-O. Every part
of the app writes to it; nothing keeps a parallel audit store. A module that creates its
own mutable audit table, or that lets a provenance row be updated, is a defect.

Provenance has a relational write path and a graph read path: the table is the system of
record because high-volume inserts belong in a table, and it is **projected into
`urn:weave:graph:prov`** so SPARQL sees provenance inside the graph, which is what
`.SPEC.md` §4 requires. The two never disagree, because one is derived from the other.

## MACHINE-ENFORCED

- **Append-only in the database, not by convention.** A trigger raises on UPDATE and on
  DELETE. Both halves matter: an UPDATE forges history, a DELETE erases it. A hash chain
  the app can quietly rewrite evidences nothing.
- **`pnpm schema:test`** checks the trigger for each of UPDATE and DELETE against a live
  migrated database. It is the only thing that proves the constraint still exists.
- **Hash chain.** Each row carries `prev_hash` and `hash`; the genesis row's `prev_hash`
  is null. A gap or a mismatch is detectable without trusting the app.

## What the app must write

Every consequential event appends a row: a merge, a version publish, a wiki revision, a
role change, an AI-derived claim. A role change appends its activity **in the same
transaction as the update**, so a change that lands is a change that is recorded.

- The actor is the ledger's own actor key. Never write `"user"` or a bare id where a name
  belongs, and never invent an actor for an unknown one — the ledger must be able to record
  an actor it knows nothing else about.
- The activity is a PROV-O activity type, an open taxonomy, dotted lower case.
- Never put personal data in the payload.
- The Activity UI is a **read-only view** over this one table. It does not keep a copy.

## Not built — do not cite as controls

- **Denials are not audited.** A 403 writes no row. A refused role change writes nothing:
  the guard fires before the ledger insert.
- **No signatures.** Rows are hash-chained, not signed. There is no signing key and no
  key store, so any claim that a third party can verify authorship is false today.
- **No export verification procedure.** The export tarball carries graph and wiki content;
  it does not ship a runnable chain-verification tool.
- **No tamper test in any gate.** Deleting a row is blocked by the trigger, and
  `pnpm schema:test` proves the trigger exists — but nothing verifies a chain end to end.

Each of these is a reasonable next control. None of them is in place, and a compliance
claim that assumes one is citing nothing.

## Checklist

- [ ] No feature has its own audit table; all writes go to `provenance`.
- [ ] Append-only is enforced by the trigger, and `pnpm schema:test` still passes.
- [ ] Each row chains to the previous one.
- [ ] Every consequential event writes a row, in the same transaction as the change.
- [ ] The relational row and the projected `urn:weave:graph:prov` triples agree, because
      the graph is projected from the table.
- [ ] Any activity view is read-only over the one table.
