/**
 * THE ROLE MATRIX (.SPEC.md §2 "RBAC", decided 2026-07-28 — reverses the former
 * "no bespoke RBAC role matrix" non-goal).
 *
 * | capability                                      | Owner | Steward | Contributor | Reader |
 * | ----------------------------------------------- | ----- | ------- | ----------- | ------ |
 * | read graph, wiki, governance, audit, activity    |  yes  |   yes   |     yes     |  yes   |
 * | stage changes, edit wiki, interviews, glossary   |  yes  |   yes   |     yes     |  no    |
 * | merge proposals, publish versions, edit shapes   |  yes  |   yes   |     no      |  no    |
 * | manage members and roles, model keys, integrations| yes  |   no    |     no      |  no    |
 *
 * NO NEW DEPENDENCY. `createAccessControl` is Better Auth's own (it ships the same
 * primitive the admin and organization plugins use), and `defaultStatements` below is
 * the organization plugin's own statement set, spread in rather than replaced — so
 * `member:update`, `invitation:create` and friends keep meaning what the plugin's own
 * endpoints mean, and only the Weave-specific resources are added.
 *
 * HOW BETTER AUTH'S `role` COLUMN ACCOMMODATES FOUR CUSTOM ROLES. `member.role`
 * (migrations/0002_auth.sql) is a plain TEXT column — owner/admin/member are defaults,
 * not a constraint — and the plugin reads it as a COMMA-SEPARATED LIST
 * (`hasPermissionFn` does `input.role.split(",")`). So the bootstrap rule "the first
 * user is Owner AND Steward" is literally the string `"owner,steward"` in one column,
 * with no schema change and no second table; `can()` below splits it exactly the way
 * the plugin does. Passing `{ ac, roles }` to `organization()` in ./index.ts makes the
 * plugin's OWN member endpoints agree with this file, so there is one matrix and not two.
 *
 * ponytail: today this matrix is a strict hierarchy — Owner ⊇ Steward ⊇ Contributor ⊇
 * Reader — so a single integer rank per role would decide every row. It is written as
 * an access-control matrix anyway because that is what a role is expected to be able to
 * stop being: the first non-nested capability (an auditor who may read the ledger and
 * nothing else, a bot that may only stage) turns a rank into a rewrite. Ceiling: roles
 * are fixed at build time. Upgrade path: the organization plugin's `dynamicAccessControl`,
 * which stores per-organization roles in a table and merges them over these.
 */
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/organization/access";

/** Resources and the actions each one has. `as const` or the types below collapse to string. */
export const statement = {
  ...defaultStatements,
  graph: ["read", "stage", "merge", "publish"],
  wiki: ["read", "edit"],
  glossary: ["read", "create"],
  interview: ["read", "run"],
  governance: ["read", "shape"],
  audit: ["read"],
  settings: ["read", "manage"],
} as const;

export const ac = createAccessControl(statement);

/** `"graph:merge"`, `"member:update"`, … — every legal (resource, action) pair. */
export type Permission = {
  [R in keyof typeof statement]: `${R & string}:${(typeof statement)[R][number]}`;
}[keyof typeof statement];

/* -- the four roles, as the table above reads left to right ------------------ */

const reader = ac.newRole({
  graph: ["read"],
  wiki: ["read"],
  glossary: ["read"],
  interview: ["read"],
  governance: ["read"],
  audit: ["read"],
  settings: ["read"],
});

const contributor = ac.newRole({
  graph: ["read", "stage"],
  wiki: ["read", "edit"],
  glossary: ["read", "create"],
  interview: ["read", "run"],
  governance: ["read"],
  audit: ["read"],
  settings: ["read"],
});

const steward = ac.newRole({
  graph: ["read", "stage", "merge", "publish"],
  wiki: ["read", "edit"],
  glossary: ["read", "create"],
  interview: ["read", "run"],
  governance: ["read", "shape"],
  audit: ["read"],
  settings: ["read"],
});

const owner = ac.newRole({
  graph: ["read", "stage", "merge", "publish"],
  wiki: ["read", "edit"],
  glossary: ["read", "create"],
  interview: ["read", "run"],
  governance: ["read", "shape"],
  audit: ["read"],
  settings: ["read", "manage"],
  // The organization plugin's own statements: administering the workspace is the
  // Owner row of the table, so it is granted here and nowhere else.
  organization: ["update", "delete"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  team: ["create", "update", "delete"],
  ac: ["create", "read", "update", "delete"],
});

/** Structural view of `Role` — keeps `ROLES` a plain lookup instead of a union of four generics. */
interface Authorizer {
  authorize: (request: Record<string, string[]>) => { success: boolean };
}

/**
 * The role names as they are stored in `member.role`. Lower-case because the plugin
 * compares the column verbatim, and `owner` matches its `creatorRole` default. This is
 * the object handed to `organization({ ac, roles })` in ./index.ts.
 */
export const roles = { owner, steward, contributor, reader };

const ROLES: Record<string, Authorizer | undefined> = roles;

/** Every role name, for the table-driven test and for validating a stored value. */
export const ROLE_NAMES = Object.keys(ROLES);

/**
 * Does `role` — one name, or the comma-separated list `member.role` really holds —
 * carry `permission`? Any one of the listed roles granting it is enough, which is how
 * `"owner,steward"` is both.
 */
export function can(role: string | null, permission: Permission): boolean {
  if (role === null) return false;
  const [resource, action] = permission.split(":");
  return role
    .split(",")
    .some((name) => ROLES[name.trim()]?.authorize({ [resource]: [action] }).success);
}

/* -- route → permission ------------------------------------------------------ */

/**
 * WHAT EACH MUTATION COSTS. `requirePermission` (src/lib/api/handler.ts) reads this
 * table on every request, from inside `withChaos` — the one wrapper every /api/v1 route
 * passes through — so a permission is never a line a route handler can forget to write.
 *
 * FAIL-CLOSED. A mutating method with no row here is DENIED, not allowed: adding a route
 * and forgetting this table costs a 403 in development, which is loud, rather than an
 * open endpoint in production, which is silent. `access.test.ts` walks src/app/api/v1
 * and fails if any exported non-GET handler is unmapped, so the loud version is a test
 * failure and not a bug report.
 *
 * Reads are ungated on purpose: every role in the table reads everything, so a check on
 * GET would be a database round trip that can only ever say yes.
 */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const ROUTE_PERMISSIONS: { method: string; path: RegExp; permission: Permission }[] = [
  { method: "POST", path: /^\/api\/v1\/glossary\/terms$/, permission: "glossary:create" },
  {
    method: "POST",
    path: /^\/api\/v1\/proposals\/[^/]+\/changes$/,
    permission: "graph:stage",
  },
  {
    method: "POST",
    path: /^\/api\/v1\/proposals\/[^/]+\/merge$/,
    permission: "graph:merge",
  },
  // A SPARQL query is a POST because it carries a body, not because it writes: the route
  // rejects every update form before the store sees it (§7 read-only SPARQL path).
  { method: "POST", path: /^\/api\/v1\/query$/, permission: "graph:read" },
  // Ask generates a query and runs it on the same read-only path — a read with a body.
  { method: "POST", path: /^\/api\/v1\/ask$/, permission: "graph:read" },
  // Model keys are workspace administration — the Owner row of the matrix.
  {
    method: "POST",
    path: /^\/api\/v1\/models-config\/key$/,
    permission: "settings:manage",
  },
  // The organization plugin's own `member:update`, deliberately — changing who someone
  // is in this workspace is the same act whether it arrives here or at
  // /api/auth/organization/update-member-role.
  { method: "PATCH", path: /^\/api\/v1\/members\/[^/]+$/, permission: "member:update" },
];

/**
 * `null` → nothing to check (a safe method). `"unmapped"` → a mutation this table does
 * not describe, which is denied.
 */
export function routePermission(
  method: string,
  pathname: string,
): Permission | "unmapped" | null {
  if (SAFE_METHODS.has(method.toUpperCase())) return null;
  const match = ROUTE_PERMISSIONS.find(
    (r) => r.method === method.toUpperCase() && r.path.test(pathname),
  );
  return match?.permission ?? "unmapped";
}
