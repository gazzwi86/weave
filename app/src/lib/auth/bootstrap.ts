/**
 * Membership bootstrap — "a deployment must never be ownerless" (.SPEC.md §2 "RBAC").
 *
 * THE RULE: the first user to sign up becomes `owner`, and nothing else. Everyone after
 * them lands `reader`, the least-privileged row of the matrix; an Owner promotes them.
 *
 * WHY NOT `"owner,steward"`, which this granted until 2026-07-30. The matrix is a RANK
 * (./access.ts), so `max(owner, steward) = owner` — the pair granted not one capability
 * more than `owner` alone, and ./access.ts already called it vestigial. What it DID do
 * is put a value in `member.role` that `MemberRoleSchema` does not accept: editing the
 * founder through /settings/members offers the four assignable roles, so any change
 * dropped the steward half and no request could ever put it back. A grant the product's
 * own API cannot express is not a grant, it is a trap. Owner keeps `graph:merge`
 * regardless, so nothing about the review queue changes.
 *
 * The comma split in `can()` and in the SQL below STAYS: `member.role` is Better Auth's
 * column and the plugin reads it as a list, so the parsing must keep working whatever
 * this function writes.
 *
 * Written in SQL against Better Auth's own tables rather than through `auth.api`
 * because both callers are places where there is no session to act as: a
 * `databaseHooks.user.create.after` hook (no headers, no cookie) and `scripts/seed.mjs`
 * (no HTTP at all, and it already writes `user` and `account` the same way).
 *
 * Every caller must be inside a transaction: the advisory lock is transaction-scoped and
 * is what stops two simultaneous first sign-ups from both deciding they are the founder,
 * or from racing on `organization.slug`'s unique constraint (`organization_slug_key`;
 * the duplicate `organization_slug_uidx` index was dropped in 0004).
 */
import { randomUUID } from "node:crypto";

import type { Executor } from "../db/pool";

/** The bootstrap grant — the top of the rank, and a value the role select round-trips. */
export const FOUNDER_ROLE = "owner";
/** Everyone who signs up after the founder. */
export const DEFAULT_ROLE = "reader";

/*
 * One organization per deployment. §7 "Tenancy" is one tenant per install, so this is
 * the workspace, not a tenant, and its name is deliberately generic — the deployment's
 * own data names the company, this row only has to exist so `member` has a parent.
 */
const ORG_NAME = "Workspace";
const ORG_SLUG = "workspace";

// Any stable 64-bit key works; this one is namespaced so it cannot collide with a lock
// some other part of the system takes.
const LOCK_KEY = "weave:auth:bootstrap";

/**
 * The deployment's organization id, or `null` on a database with no organization row
 * yet. Read-only — unlike `ensureOrganization` below, this never creates one, because
 * every caller (the invite routes) is Owner-gated, and an Owner can only exist once
 * `ensureMembership` has already created the organization for them.
 */
export async function organizationId(x: Executor): Promise<string | null> {
  const { rows } = await x.query<{ id: string }>(
    `SELECT id FROM organization ORDER BY "createdAt", id LIMIT 1`,
  );
  return rows[0]?.id ?? null;
}

/** The deployment's organization id, creating the row the first time it is needed. */
async function ensureOrganization(x: Executor): Promise<string> {
  await x.query("SELECT pg_advisory_xact_lock(hashtext($1))", [LOCK_KEY]);
  await x.query(
    `INSERT INTO organization (id, name, slug, "createdAt")
     SELECT $1, $2, $3, now() WHERE NOT EXISTS (SELECT 1 FROM organization)`,
    [randomUUID(), ORG_NAME, ORG_SLUG],
  );
  const { rows } = await x.query<{ id: string }>(
    `SELECT id FROM organization ORDER BY "createdAt", id LIMIT 1`,
  );
  return rows[0].id;
}

/**
 * Give `userId` a member row, and answer with the role it holds.
 *
 * `role` given — the seeded personas, who have assigned roles — is authoritative: an
 * existing membership is corrected to it. That matters because the 0003 baselines
 * a database that already had accounts and cannot know which persona is which; the seed
 * runs after it and says. It is also what NORMALISES a database bootstrapped before
 * 2026-07-30 — `seed/data/members.json` now says `owner` for the founder, so the next
 * `pnpm seed` corrects a stored `"owner,steward"` with no migration.
 *
 * `role` omitted — the sign-up hook, which has no opinion — never touches an existing
 * membership, so a hook that fires twice cannot demote anyone. A new row then gets
 * FOUNDER_ROLE when no member anywhere holds `owner`, and DEFAULT_ROLE otherwise.
 *
 * Either way this is idempotent: run it twice and the second run changes nothing.
 */
export async function ensureMembership(
  x: Executor,
  userId: string,
  role?: string,
): Promise<string> {
  const existing = await x.query<{ id: string; role: string }>(
    `SELECT id, role FROM member WHERE "userId" = $1 ORDER BY "createdAt", id LIMIT 1`,
    [userId],
  );
  if (existing.rows.length > 0) {
    const current = existing.rows[0];
    if (role === undefined || role === current.role) return current.role;
    await x.query(`UPDATE member SET role = $2 WHERE id = $1`, [current.id, role]);
    return role;
  }

  const organizationId = await ensureOrganization(x);
  const owners = await x.query(
    // The column is a comma-separated list (Better Auth's own reading of it), so "is
    // there an owner" is a membership test on the split and not `role = 'owner'`: a
    // database bootstrapped before 2026-07-30 still holds "owner,steward".
    `SELECT 1 FROM member WHERE $1 = ANY (string_to_array(role, ',')) LIMIT 1`,
    ["owner"],
  );
  const granted = role ?? (owners.rowCount === 0 ? FOUNDER_ROLE : DEFAULT_ROLE);
  await x.query(
    `INSERT INTO member (id, "organizationId", "userId", role, "createdAt")
     VALUES ($1, $2, $3, $4, now())`,
    [randomUUID(), organizationId, userId, granted],
  );
  return granted;
}
