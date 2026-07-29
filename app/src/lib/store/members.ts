/**
 * Members slice — the `principal` side table (0003), people and agent principals in
 * one list, with the REAL permission role joined in from Better Auth's `member` table.
 *
 * ONE VOCABULARY (0009). `principal.role` is gone; `role` in the response is
 * `member.role` — owner / steward / contributor / reader, the values `can()` reads —
 * so the Members screen shows and edits the thing that actually grants access. The
 * link is email, and the reasoning for that (rather than `principal.user_id`) is in
 * migrations/0009_one_role_vocabulary.sql.
 *
 * `you` is per-request: the principal whose email matches the caller's, falling back to
 * `is_persona` when there is no session. That fallback is 0003's original meaning ("who
 * this deployment demos as") and only applies to an anonymous read — which /api/v1 does
 * not have, so in practice `you` is now the CALLER. That is what makes the caller's own
 * role readable in the browser: the entry with `you: true` carries it.
 */
import { getPool, type Executor } from "../db/pool";
import type { Member } from "../schemas/members";

/**
 * The permission role for a principal. An agent has no membership and holds no
 * workspace role; the literal is the label the fixture has always shown. A person whose
 * email matches no account shows 'none' — `can(null)` refuses everything, and 'reader'
 * would claim read access the row does not have.
 */
const ROLE = `CASE WHEN p.type = 'agent' THEN 'agent · scoped' ELSE COALESCE(m.role, 'none') END`;

const MEMBER_JSON = `jsonb_strip_nulls(jsonb_build_object(
    'id', p.id, 'name', p.name, 'title', p.title, 'initials', p.initials,
    'role', ${ROLE}, 'type', p.type, 'status', p.status, 'lastActive', p.last_active,
    'you', CASE WHEN CASE WHEN $1::text IS NULL THEN p.is_persona
                          ELSE lower(p.email) = lower($1::text) END THEN true END
  )) || jsonb_build_object('email', p.email)`;

/**
 * One membership per user, chosen the same way src/lib/auth/index.ts's `sessionRole`
 * chooses it — oldest first — so the role this list shows is the role the request will
 * be judged against. LATERAL and not a plain join so a second membership could never
 * duplicate a row.
 */
const FROM = `FROM principal p
  LEFT JOIN "user" u ON lower(u.email) = lower(p.email)
  LEFT JOIN LATERAL (
    SELECT role FROM member WHERE "userId" = u.id ORDER BY "createdAt", id LIMIT 1
  ) m ON true`;

const MEMBERS_SQL = `SELECT ${MEMBER_JSON} AS member ${FROM} ORDER BY p.is_persona DESC, p.name`;

const MEMBER_SQL = `SELECT p.type, ${MEMBER_JSON} AS member ${FROM} WHERE p.id = $2`;

/** The `member` row a principal id resolves to, or no rows. */
const MEMBER_OF_SQL = `
  SELECT m.id, m.role FROM principal p
  JOIN "user" u ON lower(u.email) = lower(p.email)
  JOIN LATERAL (
    SELECT id, role FROM member WHERE "userId" = u.id ORDER BY "createdAt", id LIMIT 1
  ) m ON true
  WHERE p.id = $1`;

/**
 * THE LAST-OWNER GUARD, in the WHERE clause and not in a preceding SELECT.
 *
 * The rule: a role change may never remove the deployment's last `owner` grant. .SPEC.md
 * §2 forbids an ownerless deployment, and an Owner demoting themselves — or the only
 * other Owner — is the one way an authorised request can produce one; there is no
 * recovery from it short of SQL.
 *
 * Written as a condition on the UPDATE because a read-then-write is not atomic: two
 * concurrent demotions of the last two Owners would both see a second Owner and both
 * apply. `rowCount = 0` on a row that exists means the guard fired.
 */
const UPDATE_ROLE_SQL = `
  UPDATE member SET role = $2
  WHERE id = $1
    AND ('owner' = ANY (string_to_array($2, ','))
      OR 'owner' <> ALL (string_to_array(role, ','))
      OR EXISTS (
        SELECT 1 FROM member other
        WHERE other.id <> member.id
          AND 'owner' = ANY (string_to_array(other.role, ','))))`;

export async function listMembers(
  callerEmail: string | null = null,
  x: Executor = getPool(),
): Promise<Member[]> {
  const { rows } = await x.query<{ member: Member }>(MEMBERS_SQL, [callerEmail]);
  return rows.map((r) => r.member);
}

/**
 * `null` when there is no such principal — the route turns that into a 404.
 * `callerEmail` for the same reason `listMembers` takes it: `you` means "the caller",
 * and it would be a lie for a PATCH response to mark the persona instead.
 */
export async function findMember(
  id: string,
  callerEmail: string | null = null,
  x: Executor = getPool(),
): Promise<Member | null> {
  const { rows } = await x.query<{ member: Member }>(MEMBER_SQL, [callerEmail, id]);
  return rows[0]?.member ?? null;
}

/**
 * Why the write failed, when it did. `no-member` is a principal with no account behind
 * it (an invited person who has never signed up); `last-owner` is the guard above.
 */
export type SetRoleResult =
  | { ok: true; member: Member }
  | { ok: false; reason: "no-member" | "last-owner" };

/**
 * Role change — writes `member.role`, the permission. The caller has already refused
 * agents and validated the role against `PatchMemberSchema`.
 *
 * ponytail: three round trips on the happy path — resolve, update, re-read — because
 * the row updated is in `member` and the row returned is a join over `principal`, so
 * `RETURNING` cannot produce it. Ceiling: two extra queries on a rare mutation. Upgrade
 * path: a CTE that re-joins around the RETURNING, which is longer and harder to read
 * than the guard it would be wrapping.
 */
export async function setMemberRole(
  id: string,
  role: string,
  callerEmail: string | null = null,
  x: Executor = getPool(),
): Promise<SetRoleResult> {
  const target = await x.query<{ id: string }>(MEMBER_OF_SQL, [id]);
  if (target.rowCount === 0) return { ok: false, reason: "no-member" };

  const updated = await x.query(UPDATE_ROLE_SQL, [target.rows[0].id, role]);
  if (updated.rowCount === 0) return { ok: false, reason: "last-owner" };

  const member = await findMember(id, callerEmail, x);
  return member === null ? { ok: false, reason: "no-member" } : { ok: true, member };
}
