/**
 * Members slice — the `principal` side table (0003), people and agent principals in
 * one list, with the REAL permission role joined in from Better Auth's `member` table.
 *
 * ONE VOCABULARY (the 0003 baseline). `principal.role` is gone; `role` in the response is
 * `member.role` — owner / steward / contributor / reader, the values `can()` reads —
 * so the Members screen shows and edits the thing that actually grants access. The
 * link is email, and the reasoning for that (rather than `principal.user_id`) is in
 * migrations/0003_baseline.sql.
 *
 * `you` is per-request: the principal whose email matches the caller's, falling back to
 * `is_persona` when there is no session. That fallback is 0003's original meaning ("who
 * this deployment demos as") and only applies to an anonymous read — which /api/v1 does
 * not have, so in practice `you` is now the CALLER. That is what makes the caller's own
 * role readable in the browser: the entry with `you: true` carries it.
 */
import { getPool, withTransaction, type Executor } from "../db/pool";
import type { Member } from "../schemas/members";
import { projectWrite } from "../sparql/sync";

import { recordActivity } from "./provenance";
import { slug } from "./triples";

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

/**
 * PENDING INVITATIONS, AS SYNTHETIC MEMBER ROWS. `invitation.id` doubles as the row's
 * `id` — the cancel route (POST /api/v1/members/invitations/\{id\}) takes it straight
 * back to `auth.api.cancelInvitation`, so there is no second id to keep in step. Not
 * expired (`"expiresAt" > now()`) and `status = 'pending'`: an accepted invitation is
 * a real `member` row already (MEMBERS_SQL above finds it), and a canceled or expired
 * one is meant to disappear, not linger as a dead row the Owner has to notice and clear.
 *
 * `name` is the email — there is no principal, and so no display name, until the
 * invited person actually signs up.
 */
const PENDING_INVITES_SQL = `
  SELECT jsonb_build_object(
    'id', id, 'name', email, 'title', 'Invited', 'email', email,
    'initials', upper(left(email, 2)), 'role', role,
    'type', 'person', 'status', 'invited', 'lastActive', '—'
  ) AS member
  FROM invitation
  WHERE status = 'pending' AND "expiresAt" > now()
  ORDER BY "createdAt" DESC`;

/**
 * The `member` row a principal id resolves to, or no rows. `role` is the OLD role, read
 * before the UPDATE because the ledger records what changed and not merely what it is
 * now — no extra round trip, this query already had to run.
 */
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
  const [{ rows }, { rows: invited }] = await Promise.all([
    x.query<{ member: Member }>(MEMBERS_SQL, [callerEmail]),
    x.query<{ member: Member }>(PENDING_INVITES_SQL),
  ]);
  return [...rows.map((r) => r.member), ...invited.map((r) => r.member)];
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
  { ok: true; member: Member } | { ok: false; reason: "no-member" | "last-owner" };

/**
 * The role change itself, in the caller's transaction. The caller has already refused
 * agents and validated the role against `PatchMemberSchema`.
 *
 * IT RECORDS A PROVENANCE ACTIVITY (item 15, 2026-07-30). Staging, merging and glossary
 * terms all did; a role change — the one act a compliance reviewer asks about, because
 * it is how merge rights were granted and by whom — wrote nothing at all. §4 makes
 * provenance a core principle and §5 sells the ledger as compliance evidence, so the
 * gap was a defect and not a scope decision. The choices, all three of which the
 * decision left open:
 *
 *   activity — `member`, which `ActivityTypeSchema` already has and the seeded
 *              `act-012` ("Member role changed: Liam Chapman → Reviewer") already uses.
 *              A new enum member would have changed openapi.json for nothing.
 *   label    — `act-012`'s format verbatim, with today's role vocabulary, so the
 *              Activity feed renders a live row and a seeded row identically.
 *   target   — `urn:weave:principal:{id}`, the person CHANGED. Deliberately not
 *              `urn:weave:agent:{slug(name)}`: `provTriples` types and labels an agent
 *              IRI only when that agent has acted, so pointing at the agent namespace
 *              would mint a bare `prov:used` IRI that looks like a `prov:Agent` and
 *              carries neither rdf:type nor rdfs:label — the exact defect the
 *              `onBehalfOf` block in provenance.ts exists to avoid.
 *
 * `used` / `generated` carry the before and after as literals, which is what makes "who
 * granted merge rights, and when" answerable from the ledger row alone.
 *
 * NO `onBehalfOf`: granting a role is a person's own act, never delegated — the same
 * reason `mergeProposal` omits it.
 *
 * ponytail: four round trips on the happy path — resolve, update, re-read, record —
 * because the row updated is in `member` and the row returned is a join over
 * `principal`, so `RETURNING` cannot produce it. Ceiling: three extra queries on a rare
 * mutation. Upgrade path: a CTE that re-joins around the RETURNING, which is longer and
 * harder to read than the guard it would be wrapping.
 */
async function runSetRole(
  x: Executor,
  id: string,
  role: string,
  actor: string,
  callerEmail: string | null,
): Promise<SetRoleResult> {
  /*
   * Serialise role changes for the whole deployment before reading anything.
   *
   * The guard below is a WHERE clause, which makes it atomic with respect to the
   * row it updates and NOT with respect to the sibling row its `EXISTS` reads.
   * Two concurrent demotions of the last two Owners each lock their own row, each
   * see the other Owner still in place under READ COMMITTED, and both commit,
   * leaving a deployment with no Owner and no recovery short of SQL. That is the
   * exact outcome §2 forbids.
   *
   * An advisory lock rather than `FOR UPDATE` on the sibling: two crossing
   * demotions would take the two row locks in opposite orders and deadlock, and
   * no constraint can express "at least one row matching a predicate" without a
   * trigger. Role changes are rare, so one lock for all of them costs nothing.
   * `pg_advisory_xact_lock` releases on commit or rollback, so no leak path.
   */
  await x.query(`SELECT pg_advisory_xact_lock(hashtext('weave:member_role'))`);

  const target = await x.query<{ id: string; role: string }>(MEMBER_OF_SQL, [id]);
  if (target.rowCount === 0) return { ok: false, reason: "no-member" };
  const previous = target.rows[0].role;

  const updated = await x.query(UPDATE_ROLE_SQL, [target.rows[0].id, role]);
  if (updated.rowCount === 0) return { ok: false, reason: "last-owner" };

  const member = await findMember(id, callerEmail, x);
  if (member === null) return { ok: false, reason: "no-member" };

  await recordActivity(x, {
    actorId: actor,
    activity: "member",
    // slug() so a principal id can never mint a syntactically invalid IRI, which the
    // oxigraph projection would throw on. Seeded ids are already slugs, so this is the
    // identity function today.
    target: `urn:weave:principal:${slug(id)}`,
    label: `Member role changed: ${member.name} → ${role}`,
    used: [`member: ${member.name} (${previous})`],
    generated: [`member: ${member.name} (${role})`],
  });
  return { ok: true, member };
}

/**
 * Role change — writes `member.role`, the permission, and appends the activity.
 *
 * `actor` is the Owner DOING the change, not the member being changed, and is required
 * for the same reason `mergeProposal`'s is: no caller may fall back to a plausible
 * default and quietly attribute the grant to someone else.
 *
 * Given an `x` this runs in the caller's transaction and neither commits nor projects;
 * without one it opens its own, then refreshes the SPARQL read cache so the new activity
 * is queryable in `urn:weave:graph:prov` immediately. The ledger row and its PROV-O
 * projection share the transaction with the UPDATE — a granted role with no audit
 * record, or an audit record for a grant that rolled back, are both worse than no
 * feature.
 */
export async function setMemberRole(
  id: string,
  role: string,
  actor: string,
  callerEmail: string | null = null,
  x?: Executor,
): Promise<SetRoleResult> {
  if (x !== undefined) return runSetRole(x, id, role, actor, callerEmail);
  const result = await withTransaction((tx) =>
    runSetRole(tx, id, role, actor, callerEmail),
  );
  if (result.ok) await projectWrite();
  return result;
}
