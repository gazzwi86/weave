-- Role-based access control (.SPEC.md §2 "RBAC", decided 2026-07-28).
--
-- NO DDL. The matrix needs no schema: Better Auth's `member.role` (0002) is already
-- TEXT and the organization plugin already reads it as a comma-separated list, so
-- `owner` / `steward` / `contributor` / `reader` — and the founder's `owner,steward` —
-- are values in a column that exists. The matrix itself lives in src/lib/auth/access.ts,
-- where it can be read as a table and tested; a CHECK constraint here would be a second
-- copy of the role vocabulary that drifts the first time a role is added.
--
-- What this file IS: the backfill. From now on `databaseHooks.user.create.after`
-- (src/lib/auth/index.ts) gives every new account a membership, and the first one gets
-- Owner + Steward. Accounts that already existed when this migration lands were created
-- before that hook, have no `member` row, and would be able to read but never write —
-- and worse, a deployment could sit with no Owner at all, which .SPEC.md §2 forbids.
--
-- The oldest user becomes Owner + Steward, everyone else Reader, matching the bootstrap
-- rule exactly ("first to sign up"), and an Owner can promote from there. On a fresh
-- database this is a no-op: there are no users yet, the first sign-up or `pnpm seed`
-- does the work instead.
--
-- ponytail: gen_random_uuid() for the ids, which is pgcrypto-in-core since PG13 and is
-- what the app's own bootstrap uses (randomUUID). Better Auth generates its ids in
-- application code, so nothing reads them for structure. Ceiling: none worth naming.

-- The one organization per deployment (§7 "Tenancy" — one tenant per install), created
-- only if there are users to put in it and none already exists.
INSERT INTO organization (id, name, slug, "createdAt")
SELECT gen_random_uuid()::text, 'Workspace', 'workspace', now()
WHERE EXISTS (SELECT 1 FROM "user")
  AND NOT EXISTS (SELECT 1 FROM organization);

-- Everyone without a membership gets one. `founder` is the oldest account; ties broken
-- on id so the result is deterministic on a database seeded in one transaction, where
-- every "createdAt" is the same mock timestamp.
WITH org AS (SELECT id FROM organization ORDER BY "createdAt", id LIMIT 1),
     founder AS (SELECT id FROM "user" ORDER BY "createdAt", id LIMIT 1),
     owned AS (SELECT 1 FROM member WHERE 'owner' = ANY (string_to_array(role, ',')))
INSERT INTO member (id, "organizationId", "userId", role, "createdAt")
SELECT gen_random_uuid()::text,
       (SELECT id FROM org),
       u.id,
       CASE
         WHEN u.id = (SELECT id FROM founder) AND NOT EXISTS (SELECT 1 FROM owned)
           THEN 'owner,steward'
         ELSE 'reader'
       END,
       now()
FROM "user" u
WHERE EXISTS (SELECT 1 FROM org)
  AND NOT EXISTS (SELECT 1 FROM member m WHERE m."userId" = u.id);
