/**
 * Members slice — the `principal` side table (0003), people and agent principals in
 * one list. `you` is per-request and stays derived: it is the persona flag until
 * sign-in links a principal to a Better Auth user (see 0003's comment on the column).
 */
import { getPool, type Executor } from "../db/pool";
import type { Member } from "../schemas/members";

const MEMBER_JSON = `jsonb_strip_nulls(jsonb_build_object(
    'id', id, 'name', name, 'title', title, 'initials', initials,
    'role', role, 'type', type, 'status', status, 'lastActive', last_active,
    'you', CASE WHEN is_persona THEN true END
  )) || jsonb_build_object('email', email)`;

const MEMBERS_SQL = `SELECT ${MEMBER_JSON} AS member FROM principal ORDER BY is_persona DESC, name`;

const MEMBER_SQL = `SELECT type, ${MEMBER_JSON} AS member FROM principal WHERE id = $1`;

const UPDATE_ROLE_SQL = `
  UPDATE principal SET role = $2 WHERE id = $1
  RETURNING ${MEMBER_JSON} AS member`;

export async function listMembers(x: Executor = getPool()): Promise<Member[]> {
  const { rows } = await x.query<{ member: Member }>(MEMBERS_SQL);
  return rows.map((r) => r.member);
}

/** `null` when there is no such principal — the route turns that into a 404. */
export async function findMember(
  id: string,
  x: Executor = getPool(),
): Promise<Member | null> {
  const { rows } = await x.query<{ member: Member }>(MEMBER_SQL, [id]);
  return rows[0]?.member ?? null;
}

/** Role change. The caller has already refused agents and validated the role. */
export async function setMemberRole(
  id: string,
  role: string,
  x: Executor = getPool(),
): Promise<Member | null> {
  const { rows } = await x.query<{ member: Member }>(UPDATE_ROLE_SQL, [id, role]);
  return rows[0]?.member ?? null;
}
